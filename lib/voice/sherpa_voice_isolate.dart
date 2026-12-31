import 'dart:async';
import 'dart:io';
import 'dart:isolate';
import 'dart:math' as math;
import 'dart:typed_data';

import 'package:flutter/foundation.dart';
import 'package:path/path.dart' as p;
import 'package:sherpa_onnx/sherpa_onnx.dart' as sherpa_onnx;

import 'model_asset_helper.dart';

enum VoiceIsolateMode {
  wakeIdle,
  commandCapture,
  localTranscribe,
  muted,
}

class VoiceIsolateEvent {
  final String type;
  final double? rms;
  final String? text;
  final String? wavPath;
  final String? error;

  const VoiceIsolateEvent({
    required this.type,
    this.rms,
    this.text,
    this.wavPath,
    this.error,
  });
}

class SherpaVoiceIsolateHandle {
  final Isolate _isolate;
  final SendPort _commandPort;
  final ReceivePort _eventPort;
  final Stream<VoiceIsolateEvent> events;

  SherpaVoiceIsolateHandle._(
    this._isolate,
    this._commandPort,
    this._eventPort,
    this.events,
  );

  static Future<SherpaVoiceIsolateHandle> spawn({
    required ModelPaths modelPaths,
    required String tempDirPath,
  }) async {
    final eventPort = ReceivePort();
    final readyCompleter = Completer<SendPort>();

    final controller = StreamController<VoiceIsolateEvent>.broadcast();
    eventPort.listen((dynamic message) {
      if (message is SendPort && !readyCompleter.isCompleted) {
        readyCompleter.complete(message);
        return;
      }
      if (message is Map<String, dynamic>) {
        controller.add(
          VoiceIsolateEvent(
            type: message['type'] as String? ?? 'unknown',
            rms: (message['rms'] as num?)?.toDouble(),
            text: message['text'] as String?,
            wavPath: message['wavPath'] as String?,
            error: message['error'] as String?,
          ),
        );
      }
    });

    final isolate = await Isolate.spawn(
      _voiceIsolateEntry,
      <String, dynamic>{
        'replyPort': eventPort.sendPort,
        'tempDirPath': tempDirPath,
        'vadModel': modelPaths.vadModel,
        'kwsEncoder': modelPaths.kwsEncoder,
        'kwsDecoder': modelPaths.kwsDecoder,
        'kwsJoiner': modelPaths.kwsJoiner,
        'kwsTokens': modelPaths.kwsTokens,
        'kwsKeywords': modelPaths.kwsKeywords,
        'asrEncoder': modelPaths.asrEncoder,
        'asrDecoder': modelPaths.asrDecoder,
        'asrJoiner': modelPaths.asrJoiner,
        'asrTokens': modelPaths.asrTokens,
        'isWhisperAsr': modelPaths.isWhisperAsr,
        'ttsModel': modelPaths.ttsModel,
        'ttsTokens': modelPaths.ttsTokens,
        'ttsDataDir': modelPaths.ttsDataDir,
      },
      debugName: 'jarvis_sherpa_voice_isolate',
    );

    final commandPort = await readyCompleter.future;
    return SherpaVoiceIsolateHandle._(
      isolate,
      commandPort,
      eventPort,
      controller.stream,
    );
  }

  void pushPcm16(Uint8List pcmBytes) {
    _commandPort.send(<String, dynamic>{
      'cmd': 'pcm',
      'bytes': TransferableTypedData.fromList(<Uint8List>[pcmBytes]),
    });
  }

  void setMode(VoiceIsolateMode mode) {
    _commandPort.send(<String, dynamic>{'cmd': 'mode', 'mode': mode.name});
  }

  void synthesizeSentence({required String text, required String id}) {
    _commandPort.send(<String, dynamic>{
      'cmd': 'tts',
      'text': text,
      'id': id,
    });
  }

  void dispose() {
    _commandPort.send(<String, dynamic>{'cmd': 'dispose'});
    _eventPort.close();
    _isolate.kill(priority: Isolate.immediate);
  }
}

const int _sampleRate = 16000;
const List<String> _fuzzyWakeTokens = <String>[
  'jarvis',
  'jar vis',
  'chavis',
  'service',
  'jarviss',
];

void _voiceIsolateEntry(Map<String, dynamic> initArgs) {
  final replyPort = initArgs['replyPort'] as SendPort;
  final commandPort = ReceivePort();
  replyPort.send(commandPort.sendPort);

  sherpa_onnx.initBindings();

  final tempDirPath = initArgs['tempDirPath'] as String;
  final isWhisperAsr = initArgs['isWhisperAsr'] as bool;

  final kwsConfig = sherpa_onnx.KeywordSpotterConfig(
    feat: const sherpa_onnx.FeatureConfig(sampleRate: _sampleRate, featureDim: 80),
    model: sherpa_onnx.OnlineModelConfig(
      transducer: sherpa_onnx.OnlineTransducerModelConfig(
        encoder: initArgs['kwsEncoder'] as String,
        decoder: initArgs['kwsDecoder'] as String,
        joiner: initArgs['kwsJoiner'] as String,
      ),
      tokens: initArgs['kwsTokens'] as String,
      numThreads: 2,
      provider: 'cpu',
      modelType: 'zipformer2',
    ),
    maxActivePaths: 4,
    numTrailingBlanks: 1,
    keywordsScore: 2.0,
    keywordsThreshold: 0.1,
    keywordsFile: initArgs['kwsKeywords'] as String,
  );
  final keywordSpotter = sherpa_onnx.KeywordSpotter(kwsConfig);
  var kwsStream = keywordSpotter.createStream();

  final vadConfig = sherpa_onnx.VadModelConfig(
    sileroVad: sherpa_onnx.SileroVadModelConfig(
      model: initArgs['vadModel'] as String,
      threshold: 0.5,
      minSilenceDuration: 2.0,
      minSpeechDuration: 0.2,
      maxSpeechDuration: 20.0,
      windowSize: 512,
    ),
    sampleRate: _sampleRate,
    numThreads: 1,
    provider: 'cpu',
  );
  final vad = sherpa_onnx.VoiceActivityDetector(
    config: vadConfig,
    bufferSizeInSeconds: 30,
  );

  final offlineModelConfig = isWhisperAsr
      ? sherpa_onnx.OfflineModelConfig(
          whisper: sherpa_onnx.OfflineWhisperModelConfig(
            encoder: initArgs['asrEncoder'] as String,
            decoder: initArgs['asrDecoder'] as String,
            language: 'auto',
            task: 'transcribe',
          ),
          tokens: initArgs['asrTokens'] as String,
          numThreads: 4,
          provider: 'cpu',
        )
      : sherpa_onnx.OfflineModelConfig(
          transducer: sherpa_onnx.OfflineTransducerModelConfig(
            encoder: initArgs['asrEncoder'] as String,
            decoder: initArgs['asrDecoder'] as String,
            joiner: initArgs['asrJoiner'] as String,
          ),
          tokens: initArgs['asrTokens'] as String,
          numThreads: 4,
          provider: 'cpu',
          modelType: 'nemo_transducer',
        );

  final recognizer = sherpa_onnx.OfflineRecognizer(
    sherpa_onnx.OfflineRecognizerConfig(
      feat: const sherpa_onnx.FeatureConfig(sampleRate: _sampleRate, featureDim: 80),
      model: offlineModelConfig,
    ),
  );

  final tts = sherpa_onnx.OfflineTts(
    sherpa_onnx.OfflineTtsConfig(
      model: sherpa_onnx.OfflineTtsModelConfig(
        vits: sherpa_onnx.OfflineTtsVitsModelConfig(
          model: initArgs['ttsModel'] as String,
          tokens: initArgs['ttsTokens'] as String,
          dataDir: initArgs['ttsDataDir'] as String,
        ),
        numThreads: 2,
        provider: 'cpu',
      ),
    ),
  );

  var mode = VoiceIsolateMode.wakeIdle;
  var vadSpeaking = false;
  var rmsWindowSq = 0.0;
  var rmsWindowCount = 0;
  var lastRmsLogMs = DateTime.now().millisecondsSinceEpoch;
  final residualVadSamples = <double>[];

  void emit(Map<String, dynamic> event) => replyPort.send(event);

  String transcribeSamples(Float32List samples) {
    final stream = recognizer.createStream();
    stream.acceptWaveform(samples: samples, sampleRate: _sampleRate);
    recognizer.decode(stream);
    final result = recognizer.getResult(stream);
    stream.free();
    return result.text.trim();
  }

  bool isFuzzyWakeMatch(String transcript) {
    final lower = transcript.toLowerCase();
    return _fuzzyWakeTokens.any((token) => lower.contains(token));
  }

  void processVadFrames(Float32List samples) {
    for (final s in samples) {
      residualVadSamples.add(s);
    }
    const windowSize = 512;
    while (residualVadSamples.length >= windowSize) {
      final chunk = Float32List(windowSize);
      for (var i = 0; i < windowSize; i++) {
        chunk[i] = residualVadSamples[i];
      }
      residualVadSamples.removeRange(0, windowSize);
      vad.acceptWaveform(chunk);

      if (vad.isDetected() && !vadSpeaking) {
        vadSpeaking = true;
        emit(<String, dynamic>{'type': 'vad_start'});
      }

      while (!vad.isEmpty()) {
        final segment = vad.front();
        vad.pop();
        vadSpeaking = false;
        emit(<String, dynamic>{'type': 'vad_end'});

        final transcript = transcribeSamples(segment.samples);
        if (transcript.isEmpty) continue;

        if (mode == VoiceIsolateMode.wakeIdle) {
          if (isFuzzyWakeMatch(transcript)) {
            emit(<String, dynamic>{
              'type': 'wake_hit',
              'text': transcript,
            });
          }
        } else if (mode == VoiceIsolateMode.commandCapture) {
          emit(<String, dynamic>{
            'type': 'transcript',
            'text': transcript,
          });
        }
      }
    }
  }

  commandPort.listen((dynamic raw) {
    if (raw is! Map<String, dynamic>) return;
    final cmd = raw['cmd'] as String?;

    if (cmd == 'mode') {
      final nextName = raw['mode'] as String?;
      mode = VoiceIsolateMode.values.firstWhere(
        (m) => m.name == nextName,
        orElse: () => VoiceIsolateMode.wakeIdle,
      );
      vad.reset();
      vadSpeaking = false;
      residualVadSamples.clear();
      if (mode == VoiceIsolateMode.wakeIdle) {
        kwsStream.free();
        kwsStream = keywordSpotter.createStream();
      }
      return;
    }

    if (cmd == 'pcm') {
      if (mode == VoiceIsolateMode.muted || mode == VoiceIsolateMode.localTranscribe) {
        return;
      }
      final ttd = raw['bytes'] as TransferableTypedData;
      final pcmBytes = ttd.materialize().asUint8List();
      final bd = ByteData.sublistView(pcmBytes);
      final sampleCount = pcmBytes.length ~/ 2;
      if (sampleCount <= 0) return;

      final floats = Float32List(sampleCount);
      for (var i = 0; i < sampleCount; i++) {
        final v = bd.getInt16(i * 2, Endian.little) / 32768.0;
        floats[i] = v;
        rmsWindowSq += v * v;
        rmsWindowCount++;
      }

      final nowMs = DateTime.now().millisecondsSinceEpoch;
      if (nowMs - lastRmsLogMs >= 1000 && rmsWindowCount > 0) {
        final rms = math.sqrt(rmsWindowSq / rmsWindowCount);
        lastRmsLogMs = nowMs;
        rmsWindowSq = 0.0;
        rmsWindowCount = 0;
        emit(<String, dynamic>{'type': 'rms', 'rms': rms});
      }

      if (mode == VoiceIsolateMode.wakeIdle) {
        kwsStream.acceptWaveform(samples: floats, sampleRate: _sampleRate);
        while (keywordSpotter.isReady(kwsStream)) {
          keywordSpotter.decode(kwsStream);
          final kw = keywordSpotter.getResult(kwsStream);
          if (kw.keyword.isNotEmpty) {
            keywordSpotter.reset(kwsStream);
            emit(<String, dynamic>{
              'type': 'wake_hit',
              'text': kw.keyword,
            });
            return;
          }
        }
        processVadFrames(floats);
      } else if (mode == VoiceIsolateMode.commandCapture) {
        processVadFrames(floats);
      }
      return;
    }

    if (cmd == 'tts') {
      final text = (raw['text'] as String? ?? '').trim();
      final id = raw['id'] as String? ?? '${DateTime.now().microsecondsSinceEpoch}';
      if (text.isEmpty) {
        emit(<String, dynamic>{'type': 'tts_empty', 'text': id});
        return;
      }
      try {
        final audio = tts.generate(text: text, sid: 0, speed: 1.0);
        final outPath = p.join(tempDirPath, 'jarvis_tts_$id.wav');
        sherpa_onnx.writeWave(
          filename: outPath,
          samples: audio.samples,
          sampleRate: audio.sampleRate,
        );
        final file = File(outPath);
        if (file.existsSync() && file.lengthSync() > 44) {
          emit(<String, dynamic>{'type': 'tts_ready', 'wavPath': outPath});
        } else {
          emit(<String, dynamic>{'type': 'tts_error', 'error': 'Empty WAV'});
        }
      } catch (e) {
        emit(<String, dynamic>{'type': 'tts_error', 'error': e.toString()});
      }
      return;
    }

    if (cmd == 'dispose') {
      kwsStream.free();
      keywordSpotter.free();
      vad.free();
      recognizer.free();
      tts.free();
      commandPort.close();
    }
  });
}