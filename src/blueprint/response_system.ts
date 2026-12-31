import type { BlueprintFile } from '../engine/types';

export const RESPONSE_SYSTEM_FILES: BlueprintFile[] = [
  {
    id: 'p2-response-engine',
    path: 'lib/response/jarvis_response_engine.dart',
    phase: 2,
    language: 'dart',
    title: 'JarvisResponseEngine',
    summary:
      'Persona formatter (concise, calm, confident), fast natural sentence chunker, multi-step summarizer, error/permission/confirmation templates, optional subtle haptics, and SQLite episodic/audit logging with route & latency.',
    content: `import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';

import '../brain/jarvis_brain_engine.dart';

enum JarvisStatusCue {
  waitingForWake,
  listening,
  transcribing,
  runningLocally,
  researchingOnline,
  speaking,
  awaitingConfirmation,
}

enum JarvisPermissionType {
  microphone,
  camera,
  accessibility,
  notifications,
}

enum JarvisResponseOutcome {
  executed,
  summarized,
  answered,
  queuedOffline,
  confirmationRequired,
  permissionDenied,
  missingModels,
  emptyTranscript,
  error,
  cancelled,
  skipped,
}

class JarvisResponsePayload {
  final String spokenText;
  final List<String> chunks;
  final String statusLabel;
  final String route;
  final JarvisResponseOutcome outcome;
  final bool triggerHaptic;
  final bool isDestructiveConfirm;
  final int latencyMs;

  const JarvisResponsePayload({
    required this.spokenText,
    required this.chunks,
    required this.statusLabel,
    required this.route,
    required this.outcome,
    this.triggerHaptic = false,
    this.isDestructiveConfirm = false,
    this.latencyMs = 0,
  });
}

class JarvisResponseEngine {
  final JarvisBrainEngine brain;
  final bool enableHaptics;

  const JarvisResponseEngine({
    required this.brain,
    this.enableHaptics = true,
  });

  static String statusText(JarvisStatusCue cue) {
    return switch (cue) {
      JarvisStatusCue.waitingForWake => 'Waiting for "Jarvis"...',
      JarvisStatusCue.listening => 'Listening...',
      JarvisStatusCue.transcribing => 'Transcribing...',
      JarvisStatusCue.runningLocally => 'Running locally...',
      JarvisStatusCue.researchingOnline => 'Researching online...',
      JarvisStatusCue.speaking => 'Speaking...',
      JarvisStatusCue.awaitingConfirmation => 'Awaiting confirmation...',
    };
  }

  /// Soft optional haptic cues — never emits Android SpeechRecognizer chimes/beeps.
  Future<void> triggerCueHaptic({bool isConfirmation = false}) async {
    if (!enableHaptics) return;
    try {
      if (isConfirmation) {
        await HapticFeedback.mediumImpact();
      } else {
        await HapticFeedback.lightImpact();
      }
    } catch (_) {
      // Safe no-op on devices without a vibrator motor.
    }
  }

  /// Splits text into short natural sentences so Piper TTS starts playing chunk 1 immediately.
  List<String> chunkForFastTts(String rawText, {int maxChunkChars = 110}) {
    final cleaned = rawText
        .replaceAll(RegExp(r'\\s+'), ' ')
        .replaceAll(RegExp(r'[*_#\`]+'), '')
        .trim();
    if (cleaned.isEmpty) return const <String>[];

    final sentenceSplit = cleaned
        .split(RegExp(r'(?<=[.!?])\\s+'))
        .map((s) => s.trim())
        .where((s) => s.isNotEmpty)
        .toList();

    final chunks = <String>[];
    for (final sentence in sentenceSplit) {
      if (sentence.length <= maxChunkChars) {
        chunks.add(sentence);
        continue;
      }
      // Split overly long sentences on clauses so first audio starts quickly.
      final clauses = sentence
          .split(RegExp(r'(?<=[,;:])\\s+'))
          .map((c) => c.trim())
          .where((c) => c.isNotEmpty)
          .toList();
      final buffer = StringBuffer();
      for (final clause in clauses) {
        final candidate = buffer.isEmpty ? clause : '\${buffer.toString()} \$clause';
        if (candidate.length > maxChunkChars && buffer.isNotEmpty) {
          chunks.add(buffer.toString());
          buffer
            ..clear()
            ..write(clause);
        } else {
          buffer
            ..clear()
            ..write(candidate);
        }
      }
      if (buffer.isNotEmpty) {
        chunks.add(buffer.toString());
      }
    }
    return chunks;
  }

  /// Formats instant single local actions in concise JARVIS tone.
  String formatLocalAction(String action, {Object? value}) {
    switch (action) {
      case 'torch_on':
        return 'Flashlight on.';
      case 'torch_off':
        return 'Flashlight off.';
      case 'volume_set':
        final pct = value is num ? value.round().clamp(0, 100) : null;
        return pct != null ? 'Volume at \$pct%.' : 'Volume updated.';
      case 'volume_muted':
        return 'Volume muted.';
      case 'battery':
        final pct = value is num ? value.round().clamp(0, 100) : null;
        return pct != null ? 'Battery at \$pct%.' : 'Battery checked.';
      case 'open_app':
        final label = (value?.toString() ?? '').trim();
        return label.isNotEmpty ? 'Opening \$label.' : 'Opening app.';
      case 'go_home':
        return 'Home.';
      case 'go_back':
        return 'Back.';
      case 'screenshot':
        return 'Screenshot saved.';
      case 'lock_screen':
        return 'Screen locked.';
      case 'scroll_up':
        return 'Scrolling up.';
      case 'scroll_down':
        return 'Scrolling down.';
      case 'message_drafted':
        return 'Message drafted.';
      case 'message_sent':
        return 'Message sent.';
      case 'call_placed':
        final target = (value?.toString() ?? '').trim();
        return target.isNotEmpty ? 'Calling \$target.' : 'Placing call.';
      case 'deleted':
        return 'Deleted.';
      case 'cancelled_all':
        return 'All queued actions cancelled.';
      default:
        return value?.toString().trim().isNotEmpty == true
            ? _ensureSentence(value.toString())
            : 'Done.';
    }
  }

  /// Summarizes multi-command execution cleanly ("Done: flashlight on, volume muted, Instagram opened.").
  String summarizeMultiSteps(List<String> completedPhrases) {
    final normalized = completedPhrases
        .map((raw) => raw.trim().replaceAll(RegExp(r'[.!?]+$'), ''))
        .where((s) => s.isNotEmpty)
        .map(_lowerFirstChar)
        .toList();

    if (normalized.isEmpty) return 'Done.';
    if (normalized.length == 1) {
      return _ensureSentence(_upperFirstChar(normalized.first));
    }
    return 'Done: \${normalized.join(", ")}.';
  }

  JarvisResponsePayload confirmationPrompt({
    required String actionLabel,
    int latencyMs = 0,
  }) {
    final text = 'Confirm: \${actionLabel.trim()}. Say yes or no.';
    return JarvisResponsePayload(
      spokenText: text,
      chunks: chunkForFastTts(text),
      statusLabel: statusText(JarvisStatusCue.awaitingConfirmation),
      route: 'gate',
      outcome: JarvisResponseOutcome.confirmationRequired,
      triggerHaptic: true,
      isDestructiveConfirm: true,
      latencyMs: latencyMs,
    );
  }

  JarvisResponsePayload missingModels(List<String> missingFiles) {
    final exactList = missingFiles.join(', ');
    debugPrint('MISSING_MODELS: \$exactList');
    final text = missingFiles.length == 1
        ? 'Missing offline model: \${missingFiles.first}.'
        : 'Missing offline models: \$exactList.';
    return JarvisResponsePayload(
      spokenText: text,
      chunks: chunkForFastTts(text),
      statusLabel: 'Missing models: \${missingFiles.first}',
      route: 'system',
      outcome: JarvisResponseOutcome.missingModels,
    );
  }

  JarvisResponsePayload permissionDenied(JarvisPermissionType permission) {
    final label = switch (permission) {
      JarvisPermissionType.microphone => 'Microphone',
      JarvisPermissionType.camera => 'Camera',
      JarvisPermissionType.accessibility => 'Accessibility',
      JarvisPermissionType.notifications => 'Notifications',
    };
    final text = '\$label permission is required. Please enable it in Android settings.';
    return JarvisResponsePayload(
      spokenText: text,
      chunks: chunkForFastTts(text),
      statusLabel: '\$label permission required',
      route: 'system',
      outcome: JarvisResponseOutcome.permissionDenied,
      triggerHaptic: true,
    );
  }

  JarvisResponsePayload emptyTranscript({bool silent = true}) {
    final text = silent ? '' : "I didn't catch that.";
    return JarvisResponsePayload(
      spokenText: text,
      chunks: text.isEmpty ? const <String>[] : <String>[text],
      statusLabel: statusText(JarvisStatusCue.waitingForWake),
      route: 'voice',
      outcome: JarvisResponseOutcome.emptyTranscript,
    );
  }

  JarvisResponsePayload offlineFallback({
    required String query,
    String? relatedMemoryHint,
    int latencyMs = 0,
  }) {
    final buffer = StringBuffer("I'm offline and don't have that yet.");
    if (relatedMemoryHint != null && relatedMemoryHint.trim().isNotEmpty) {
      buffer.write(' Related local note: \${_ensureSentence(relatedMemoryHint)}');
    }
    buffer.write(' Queued "\${query.trim()}" for learning when online.');
    final text = buffer.toString();
    return JarvisResponsePayload(
      spokenText: text,
      chunks: chunkForFastTts(text),
      statusLabel: statusText(JarvisStatusCue.speaking),
      route: 'tier3_offline',
      outcome: JarvisResponseOutcome.queuedOffline,
      latencyMs: latencyMs,
    );
  }

  JarvisResponsePayload buildReply({
    required String text,
    required String route,
    required JarvisResponseOutcome outcome,
    int latencyMs = 0,
    bool triggerHaptic = false,
    bool isDestructiveConfirm = false,
    JarvisStatusCue cue = JarvisStatusCue.speaking,
  }) {
    final clean = text.trim();
    return JarvisResponsePayload(
      spokenText: clean,
      chunks: chunkForFastTts(clean),
      statusLabel: statusText(cue),
      route: route,
      outcome: outcome,
      triggerHaptic: triggerHaptic,
      isDestructiveConfirm: isDestructiveConfirm,
      latencyMs: latencyMs,
    );
  }

  /// Logs every spoken/shown response to SQLite episodic_memory + action_audit with route & latency.
  Future<void> recordResponse({
    required String transcript,
    required JarvisResponsePayload payload,
  }) async {
    debugPrint(
      'RESPONSE_SENT: route=\${payload.route} outcome=\${payload.outcome.name} '
      'latencyMs=\${payload.latencyMs} chunks=\${payload.chunks.length} '
      'text="\${payload.spokenText}"',
    );
    await brain.logEpisode(
      transcript: transcript,
      response: payload.spokenText,
      routeTier: payload.route,
    );
    await brain.logAudit(
      actionName: 'response_dispatch',
      routeTier: payload.route,
      outcome: payload.outcome.name,
      detail: 'latency=\${payload.latencyMs}ms chunks=\${payload.chunks.length} "\${payload.spokenText}"',
    );
  }

  String _ensureSentence(String text) {
    final trimmed = text.trim();
    if (trimmed.isEmpty) return '';
    return RegExp(r'[.!?]$').hasMatch(trimmed) ? trimmed : '\$trimmed.';
  }

  String _lowerFirstChar(String s) {
    if (s.length <= 1) return s.toLowerCase();
    // Preserve proper app names and clock/launch phrases inside multi-step summaries.
    if (RegExp(
      r'^(Opening |Instagram|Facebook|Messenger|WhatsApp|YouTube|TikTok|Discord|X |Spotify|Gmail|Chrome|Google Maps|Calendar|Calculator|Clock|Telegram|Snapchat|Reddit|LinkedIn|Netflix|Zoom|Slack|Drive|Photos|Files|Notes|Settings|Camera|Play Store|Phone|Contacts|Messages|Weather|It is |Today is )',
    ).hasMatch(s)) {
      return s;
    }
    return s[0].toLowerCase() + s.substring(1);
  }

  String _upperFirstChar(String s) {
    if (s.isEmpty) return s;
    return s[0].toUpperCase() + s.substring(1);
  }
}`,
  },
  {
    id: 'p2-tts-queue',
    path: 'lib/response/tts_playback_queue.dart',
    phase: 2,
    language: 'dart',
    title: 'TtsPlaybackQueue',
    summary:
      'Sequential WAV playback queue using audioplayers with SPEAKING_LOCKED lock/unlock hooks, TTS_QUEUE_START/TTS_CHUNK_PLAY/TTS_DONE logs, temp WAV cleanup, and safe disposal.',
    content: `import 'dart:async';
import 'dart:io';

import 'package:audioplayers/audioplayers.dart';
import 'package:flutter/foundation.dart';

typedef WavSynthesizer = Future<String?> Function(String sentence, String chunkId);
typedef PlaybackLockHook = Future<void> Function();

class TtsPlaybackQueue {
  final WavSynthesizer synthesizeChunk;
  final PlaybackLockHook onLockMic;
  final PlaybackLockHook onUnlockMic;
  final Duration synthTimeout;
  final Duration playTimeout;

  final AudioPlayer _player = AudioPlayer();
  final List<String> _queue = <String>[];
  StreamSubscription<void>? _completeSub;
  Completer<void>? _activePlayCompleter;

  bool _isPlaying = false;
  bool _disposed = false;
  int _generation = 0;

  TtsPlaybackQueue({
    required this.synthesizeChunk,
    required this.onLockMic,
    required this.onUnlockMic,
    this.synthTimeout = const Duration(seconds: 12),
    this.playTimeout = const Duration(seconds: 25),
  }) {
    _completeSub = _player.onPlayerComplete.listen((_) {
      final completer = _activePlayCompleter;
      if (completer != null && !completer.isCompleted) {
        completer.complete();
      }
      _activePlayCompleter = null;
    });
  }

  bool get isPlaying => _isPlaying;
  int get pendingCount => _queue.length;

  /// Enqueues short natural sentences and starts locked sequential WAV playback immediately.
  Future<void> enqueueAndSpeak(List<String> sentences) async {
    if (_disposed) return;
    final cleanSentences =
        sentences.map((s) => s.trim()).where((s) => s.isNotEmpty).toList();
    if (cleanSentences.isEmpty) return;

    _queue.addAll(cleanSentences);
    if (_isPlaying) return;

    final runGen = ++_generation;
    _isPlaying = true;
    debugPrint('TTS_QUEUE_START: chunks=\${_queue.length}');
    await onLockMic();

    var playedChunks = 0;
    try {
      while (_queue.isNotEmpty && !_disposed && runGen == _generation) {
        final sentence = _queue.removeAt(0);
        final chunkId = '\${DateTime.now().microsecondsSinceEpoch}_\$playedChunks';
        debugPrint('TTS_CHUNK_PLAY: index=\$playedChunks text="\$sentence"');

        String? wavPath;
        try {
          wavPath = await synthesizeChunk(sentence, chunkId)
              .timeout(synthTimeout, onTimeout: () => null);
        } catch (err) {
          debugPrint('TTS_CHUNK_PLAY: synth_error=\$err');
          wavPath = null;
        }

        if (_disposed || runGen != _generation) {
          _deleteTempFile(wavPath);
          break;
        }

        if (wavPath != null && File(wavPath).existsSync()) {
          final playCompleter = Completer<void>();
          _activePlayCompleter = playCompleter;
          try {
            await _player.play(DeviceFileSource(wavPath));
            await playCompleter.future.timeout(playTimeout, onTimeout: () {});
            playedChunks++;
          } finally {
            _activePlayCompleter = null;
            _deleteTempFile(wavPath);
          }
        }
      }
    } finally {
      _isPlaying = false;
      debugPrint('TTS_DONE: played=\$playedChunks remaining=\${_queue.length}');
      if (!_disposed) {
        await onUnlockMic();
      }
    }
  }

  /// Stops current playback and clears pending chunks safely.
  Future<void> flush() async {
    _generation++;
    _queue.clear();
    final completer = _activePlayCompleter;
    if (completer != null && !completer.isCompleted) {
      completer.complete();
    }
    _activePlayCompleter = null;
    try {
      await _player.stop();
    } catch (_) {}
  }

  void _deleteTempFile(String? path) {
    if (path == null) return;
    try {
      final file = File(path);
      if (file.existsSync()) {
        file.deleteSync();
      }
    } catch (_) {}
  }

  Future<void> dispose() async {
    if (_disposed) return;
    _disposed = true;
    await flush();
    await _completeSub?.cancel();
    await _player.dispose();
  }
}`,
  },
];
