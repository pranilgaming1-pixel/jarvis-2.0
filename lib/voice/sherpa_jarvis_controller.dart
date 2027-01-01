import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:path_provider/path_provider.dart';
import 'package:permission_handler/permission_handler.dart';
import 'package:record/record.dart';

import '../response/jarvis_response_engine.dart';
import '../response/tts_playback_queue.dart';
import 'model_asset_helper.dart';
import 'sherpa_voice_isolate.dart';

enum JarvisVoiceState {
  wakeIdle,
  commandCapture,
  localTranscribe,
  speakingLocked,
}

typedef ResponseTranscriptHandler = Future<JarvisResponsePayload> Function(
  String transcript, {
  void Function(JarvisStatusCue cue)? onCueChanged,
});

class SherpaJarvisController extends ChangeNotifier {
  final ResponseTranscriptHandler onTranscript;
  final JarvisResponseEngine responseEngine;
  final Future<bool> Function()? requestMicPermission;

  SherpaJarvisController({
    required this.onTranscript,
    required this.responseEngine,
    this.requestMicPermission,
  });

  final AudioRecorder _recorder = AudioRecorder();

  SherpaVoiceIsolateHandle? _isolate;
  TtsPlaybackQueue? _ttsQueue;
  StreamSubscription<Uint8List>? _micSub;
  StreamSubscription<VoiceIsolateEvent>? _isolateSub;

  JarvisVoiceState _state = JarvisVoiceState.wakeIdle;
  JarvisVoiceState get state => _state;

  double _rms = 0.0;
  double get rms => _rms;

  String _statusLabel = JarvisResponseEngine.statusText(JarvisStatusCue.waitingForWake);
  String get statusLabel => _statusLabel;

  bool _micMuted = false;
  bool _externalLiveActive = false;
  bool _awaitingConfirmation = false;
  bool _isInitialized = false;
  bool _initializing = false;
  bool get isInitialized => _isInitialized;
  Completer<String?>? _activeSynthCompleter;

  Future<void> initialize() async {
    if (_isInitialized || _initializing) return;
    _initializing = true;
    try {
      final granted = requestMicPermission != null
          ? await requestMicPermission!()
          : (await Permission.microphone.isGranted ||
              (await Permission.microphone.request()).isGranted);
      if (!granted) {
        final denied = responseEngine.permissionDenied(JarvisPermissionType.microphone);
        _statusLabel = denied.statusLabel;
        notifyListeners();
        unawaited(responseEngine.recordResponse(transcript: '[init]', payload: denied));
        return;
      }

      final models = await ModelAssetHelper.prepareModels(
        onProgress: (msg) {
          _statusLabel = msg;
          notifyListeners();
        },
      );

      if (!models.isReady) {
        final missing = responseEngine.missingModels(models.missingFiles);
        _statusLabel = missing.statusLabel;
        notifyListeners();
        unawaited(responseEngine.recordResponse(transcript: '[init]', payload: missing));
        return;
      }

      final tempDir = await getTemporaryDirectory();
      _isolate = await SherpaVoiceIsolateHandle.spawn(
        modelPaths: models,
        tempDirPath: tempDir.path,
      );
      _isolateSub = _isolate!.events.listen(_handleIsolateEvent);

      _ttsQueue = TtsPlaybackQueue(
        synthesizeChunk: _synthesizeViaIsolate,
        onLockMic: _lockMicForSpeaking,
        onUnlockMic: _unlockMicToIdle,
      );

      await _startMicStream();
      _enterWakeIdle();
      _isInitialized = true;
    } finally {
      _initializing = false;
    }
  }

  Future<String?> _synthesizeViaIsolate(String sentence, String chunkId) async {
    final isolate = _isolate;
    if (isolate == null) return null;
    final completer = Completer<String?>();
    _activeSynthCompleter = completer;
    isolate.synthesizeSentence(text: sentence, id: chunkId);
    final result = await completer.future.timeout(
      const Duration(seconds: 12),
      onTimeout: () => null,
    );
    if (identical(_activeSynthCompleter, completer)) {
      _activeSynthCompleter = null;
    }
    return result;
  }

  Future<void> _startMicStream() async {
    final hasPerm = await _recorder.hasPermission();
    if (!hasPerm) {
      final denied = responseEngine.permissionDenied(JarvisPermissionType.microphone);
      _statusLabel = denied.statusLabel;
      notifyListeners();
      return;
    }
    final stream = await _recorder.startStream(
      const RecordConfig(
        encoder: AudioEncoder.pcm16bits,
        sampleRate: 16000,
        numChannels: 1,
        autoGain: true,
        echoCancel: true,
        noiseSuppress: true,
        androidConfig: AndroidRecordConfig(
          audioSource: AndroidAudioSource.voiceRecognition,
        ),
      ),
    );
    _micSub = stream.listen((Uint8List chunk) {
      if (_micMuted || _state == JarvisVoiceState.speakingLocked) {
        return;
      }
      _isolate?.pushPcm16(chunk);
    });
  }

  void _setCue(JarvisStatusCue cue) {
    _statusLabel = JarvisResponseEngine.statusText(cue);
    notifyListeners();
  }

  void _enterWakeIdle() {
    _state = JarvisVoiceState.wakeIdle;
    _micMuted = false;
    _setCue(
      _awaitingConfirmation
          ? JarvisStatusCue.awaitingConfirmation
          : JarvisStatusCue.waitingForWake,
    );
    _isolate?.setMode(
      _awaitingConfirmation ? VoiceIsolateMode.commandCapture : VoiceIsolateMode.wakeIdle,
    );
  }

  void _enterCommandCapture() {
    _state = JarvisVoiceState.commandCapture;
    _micMuted = false;
    _setCue(JarvisStatusCue.listening);
    _isolate?.setMode(VoiceIsolateMode.commandCapture);
    unawaited(responseEngine.triggerCueHaptic());
  }

  Future<void> _lockMicForSpeaking() async {
    _state = JarvisVoiceState.speakingLocked;
    _micMuted = true;
    _setCue(JarvisStatusCue.speaking);
    _isolate?.setMode(VoiceIsolateMode.muted);
    try {
      await _recorder.pause();
    } catch (_) {}
  }

  Future<void> _unlockMicToIdle() async {
    if (_externalLiveActive) {
      _micMuted = true;
      _isolate?.setMode(VoiceIsolateMode.muted);
      return;
    }
    try {
      await _recorder.resume();
    } catch (_) {}
    // Return deterministically to WAKE_IDLE (or confirmation capture if a destructive gate is active).
    _enterWakeIdle();
  }

  /// Releases the microphone stream while Gemini Live owns audio capture.
  Future<void> pauseForExternalLive() async {
    _externalLiveActive = true;
    _micMuted = true;
    _isolate?.setMode(VoiceIsolateMode.muted);
    try {
      await _recorder.pause();
    } catch (_) {}
  }

  /// Speaks a short local confirmation via sherpa_onnx TTS without resuming the offline mic.
  Future<void> speakExternalConfirmation(String text) async {
    final trimmed = text.trim();
    if (trimmed.isEmpty) return;
    final queue = _ttsQueue;
    if (queue == null) return;
    await queue.enqueueAndSpeak(responseEngine.chunkForFastTts(trimmed));
  }

  /// Speaks a proactive JarvisMind thought only when idle (never interrupts active speech capture).
  Future<void> speakProactive(String text) async {
    final trimmed = text.trim();
    if (trimmed.isEmpty) return;
    if (_externalLiveActive) return;
    if (_state != JarvisVoiceState.wakeIdle) return;
    final queue = _ttsQueue;
    if (queue == null) return;
    await queue.enqueueAndSpeak(responseEngine.chunkForFastTts(trimmed));
  }

  /// Immediately halts active TTS synthesis and playback for the kill switch.
  void stopSpeaking() {
    if (_activeSynthCompleter != null && !_activeSynthCompleter!.isCompleted) {
      _activeSynthCompleter!.complete(null);
      _activeSynthCompleter = null;
    }
    unawaited(_ttsQueue?.flush());
    if (!_externalLiveActive && _state == JarvisVoiceState.speakingLocked) {
      unawaited(_unlockMicToIdle());
    }
  }

  /// Restores offline wake-word listening after Gemini Live stops or falls back offline.
  Future<void> resumeFromExternalLive() async {
    _externalLiveActive = false;
    _micMuted = false;
    try {
      await _recorder.resume();
    } catch (_) {
      await initialize();
      return;
    }
    _enterWakeIdle();
  }

  void _handleIsolateEvent(VoiceIsolateEvent event) {
    switch (event.type) {
      case 'rms':
        _rms = (event.rms ?? 0.0).clamp(0.0, 1.0);
        debugPrint('MIC_RMS: ${_rms.toStringAsFixed(4)}');
        notifyListeners();
        break;
      case 'wake_hit':
        debugPrint('WAKE_HIT: ${event.text ?? "jarvis"}');
        if (_state == JarvisVoiceState.wakeIdle) {
          _enterCommandCapture();
        }
        break;
      case 'vad_start':
        debugPrint('VAD_START');
        if (_state == JarvisVoiceState.commandCapture) {
          _setCue(JarvisStatusCue.listening);
        }
        break;
      case 'vad_end':
        debugPrint('VAD_END');
        if (_state == JarvisVoiceState.commandCapture) {
          _setCue(JarvisStatusCue.transcribing);
        }
        break;
      case 'transcript':
        final text = (event.text ?? '').trim();
        if (_state != JarvisVoiceState.commandCapture) return;
        if (text.isEmpty) {
          final empty = responseEngine.emptyTranscript(silent: true);
          unawaited(responseEngine.recordResponse(transcript: '', payload: empty));
          _enterWakeIdle();
          return;
        }
        debugPrint('LOCAL_TRANSCRIPT: $text');
        unawaited(_handleTranscript(text));
        break;
      case 'tts_ready':
        _activeSynthCompleter?.complete(event.wavPath);
        break;
      case 'tts_empty':
      case 'tts_error':
        _activeSynthCompleter?.complete(null);
        break;
    }
  }

  Future<void> _handleTranscript(String text) async {
    _state = JarvisVoiceState.localTranscribe;
    _setCue(JarvisStatusCue.runningLocally);
    _isolate?.setMode(VoiceIsolateMode.localTranscribe);

    final startedMs = DateTime.now().millisecondsSinceEpoch;
    final payload = await onTranscript(
      text,
      onCueChanged: _setCue,
    );
    final elapsedMs = DateTime.now().millisecondsSinceEpoch - startedMs;

    final finalPayload = JarvisResponsePayload(
      spokenText: payload.spokenText,
      chunks: payload.chunks,
      statusLabel: payload.statusLabel,
      route: payload.route,
      outcome: payload.outcome,
      triggerHaptic: payload.triggerHaptic,
      isDestructiveConfirm: payload.isDestructiveConfirm,
      latencyMs: payload.latencyMs > 0 ? payload.latencyMs : elapsedMs,
    );

    _awaitingConfirmation = finalPayload.isDestructiveConfirm;
    if (finalPayload.triggerHaptic) {
      unawaited(
        responseEngine.triggerCueHaptic(
          isConfirmation: finalPayload.isDestructiveConfirm,
        ),
      );
    }

    await responseEngine.recordResponse(
      transcript: text,
      payload: finalPayload,
    );

    if (finalPayload.chunks.isEmpty) {
      _enterWakeIdle();
      return;
    }

    await speakPayload(finalPayload);
  }

  Future<void> speakPayload(JarvisResponsePayload payload) async {
    final queue = _ttsQueue;
    if (queue == null) {
      _enterWakeIdle();
      return;
    }
    await queue.enqueueAndSpeak(payload.chunks);
  }

  @override
  void dispose() {
    _micSub?.cancel();
    _isolateSub?.cancel();
    unawaited(_ttsQueue?.dispose());
    _recorder.dispose();
    _isolate?.dispose();
    super.dispose();
  }
}