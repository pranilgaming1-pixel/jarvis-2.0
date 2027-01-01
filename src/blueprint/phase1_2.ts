import type { BlueprintFile } from '../engine/types';

export const PHASE_1_2_FILES: BlueprintFile[] = [
  {
    id: 'p1-tree',
    path: 'PROJECT_TREE.txt',
    phase: 1,
    language: 'text',
    title: 'Project Folder Tree',
    summary: 'Complete Flutter, native Android Kotlin, offline model assets, and GitHub Actions APK pipeline layout.',
    content: `jarvis_app/
├── .github/
│   └── workflows/
│       └── build-apk.yml
├── android/
│   └── app/
│       └── src/
│           └── main/
│               ├── AndroidManifest.xml
│               ├── kotlin/
│               │   └── com/
│               │       └── jarvis/
│               │           └── app/
│               │               ├── MainActivity.kt
│               │               ├── JarvisAccessibilityService.kt
│               │               ├── JarvisNotificationListener.kt
│               │               ├── SkydiveScreenService.kt
│               │               ├── SkydiveOverlayService.kt
│               │               └── SocialBridgePlugin.kt
│               └── res/
│                   └── xml/
│                       └── accessibility_service_config.xml
├── assets/
│   └── models/
│       ├── README.txt
│       ├── vad/
│       │   └── silero_vad.onnx
│       ├── kws/
│       │   ├── encoder.int8.onnx
│       │   ├── decoder.int8.onnx
│       │   ├── joiner.int8.onnx
│       │   ├── tokens.txt
│       │   └── keywords.txt
│       ├── asr/
│       │   ├── encoder.int8.onnx
│       │   ├── decoder.int8.onnx
│       │   ├── joiner.int8.onnx
│       │   └── tokens.txt
│       └── tts/
│           ├── model.onnx
│           ├── tokens.txt
│           └── espeak-ng-data/
├── lib/
│   ├── main.dart
│   ├── voice/
│   │   ├── model_asset_helper.dart
│   │   ├── sherpa_voice_isolate.dart
│   │   └── sherpa_jarvis_controller.dart
│   ├── response/
│   │   ├── jarvis_response_engine.dart
│   │   └── tts_playback_queue.dart
│   ├── brain/
│   │   ├── jarvis_database.dart
│   │   ├── jarvis_brain_context.dart
│   │   ├── phone_playbook.dart
│   │   ├── jarvis_brain_engine.dart
│   │   ├── jarvis_mind.dart
│   │   ├── self_healer.dart
│   │   ├── brain_memory_store.dart
│   │   ├── tool_registry.dart
│   │   ├── agent_planner.dart
│   │   ├── agent_executor.dart
│   │   ├── jarvis_core_brain.dart
│   │   ├── gemini_web_brain.dart
│   │   ├── gemini_live_bridge.dart
│   │   ├── live_command_interceptor.dart
│   │   ├── answer_extractor.dart
│   │   ├── autonomous_skill_brain.dart
│   │   ├── autonomous_web_learner.dart
│   │   └── brain_scheduler.dart
│   ├── skydive/
│   │   └── skydive_controller.dart
│   ├── social/
│   │   └── universal_app_bridge.dart
│   ├── services/
│   │   ├── confirmation_gate.dart
│   │   └── permissions_service.dart
│   ├── phone/
│   │   └── phone_brain.dart
│   ├── router/
│   │   ├── multi_command_executor.dart
│   │   ├── hybrid_command_router.dart
│   │   └── social_brain_router.dart
│   └── ui/
│       └── jarvis_orb_screen.dart
└── pubspec.yaml`,
  },
  {
    id: 'p1-pubspec',
    path: 'pubspec.yaml',
    phase: 1,
    language: 'yaml',
    title: 'pubspec.yaml',
    summary: 'Single offline voice SDK (sherpa_onnx ^2.0.4), raw PCM recorder, SQLite, HTTP learner, and bundled model asset directories.',
    content: `name: jarvis_app
description: 100% offline-first, zero-button hands-free Android AI assistant powered by sherpa_onnx.
publish_to: "none"
version: 1.0.0+1

environment:
  sdk: ">=3.4.0 <4.0.0"

dependencies:
  flutter:
    sdk: flutter
  sherpa_onnx: ^2.0.4
  record: ^5.2.0
  audioplayers: ^6.1.0
  flutter_pcm_sound: ^3.1.8
  path_provider: ^2.1.4
  path: ^1.9.0
  permission_handler: ^11.3.1
  sqflite: ^2.3.3+1
  http: ^1.2.2
  flutter_secure_storage: ^9.2.4

dev_dependencies:
  flutter_test:
    sdk: flutter
  flutter_lints: ^4.0.0

flutter:
  uses-material-design: true
  assets:
    - assets/models/vad/
    - assets/models/kws/
    - assets/models/asr/
    - assets/models/tts/
    - assets/models/tts/espeak-ng-data/`,
  },
  {
    id: 'p1-models-readme',
    path: 'assets/models/README.txt',
    phase: 1,
    language: 'text',
    title: 'Offline Model Manifest',
    summary: 'Exact filenames required for Silero VAD, KWS wake word, Parakeet/Whisper int8 ASR, and Piper int8 TTS.',
    content: `JARVIS — OFFLINE MODEL ASSETS MANIFEST (ZERO API KEYS / ZERO CLOUD CALLS)
=======================================================================

Place the downloaded ONNX model files into the exact paths below before building
the release APK. ModelAssetHelper copies every file inside AssetManifest under
"assets/models/" to app documents storage on first launch and logs MISSING_MODELS
with exact missing filenames if anything is absent.

1. Silero VAD (Voice Activity Detection)
   assets/models/vad/
     - silero_vad.onnx

2. Keyword Spotting (Wake Word: "jarvis")
   assets/models/kws/
     - encoder.int8.onnx
     - decoder.int8.onnx
     - joiner.int8.onnx
     - tokens.txt
     - keywords.txt
   IMPORTANT:
     Every token inside keywords.txt MUST match exact tokens from kws/tokens.txt.
     Use the BPE/phone sequence printed by sherpa-onnx's text2token utility so the
     graph activates cleanly with keywordsThreshold: 0.1 and keywordsScore: 2.0.
     Example line (replace with exact tokens from your tokens.txt):
       ▁J AR V IS @jarvis
       ▁JARVIS @jarvis

3. Offline ASR (choose ONE architecture; both supported in SherpaVoiceIsolate)
   Option A — NVIDIA Parakeet TDT int8 (fast English, high accuracy):
     assets/models/asr/
       - encoder.int8.onnx
       - decoder.int8.onnx
       - joiner.int8.onnx
       - tokens.txt
   Option B — Multilingual Whisper int8 (English + Nepali + mixed, language: 'auto'):
     assets/models/asr/
       - encoder.int8.onnx
       - decoder.int8.onnx
       - tokens.txt
   (The isolate auto-detects Whisper when joiner.int8.onnx is absent and sets
   language: 'auto' automatically.)

4. Offline TTS (Piper VITS int8)
   assets/models/tts/
     - model.onnx
     - tokens.txt
     - espeak-ng-data/   (full directory tree copied recursively)`,
  },
  {
    id: 'p1-ci',
    path: '.github/workflows/build-apk.yml',
    phase: 1,
    language: 'yaml',
    title: 'GitHub Actions Release APK Workflow',
    summary: 'Automated Java 17 + Flutter 3.27.1 release APK builder with automatic android/ scaffold guard.',
    content: `name: Build JARVIS Release APK

on:
  push:
    branches: [ main, master ]
  pull_request:
    branches: [ main, master ]
  workflow_dispatch:

jobs:
  build-apk:
    runs-on: ubuntu-latest
    timeout-minutes: 45

    steps:
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Setup Java 17 (Temurin)
        uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: "17"

      - name: Setup Flutter 3.27.1
        uses: subosito/flutter-action@v2
        with:
          flutter-version: "3.27.1"
          channel: stable
          cache: true

      - name: Ensure Android project scaffold exists
        run: |
          if [ ! -f android/gradlew ]; then
            flutter create --org com.jarvis --project-name jarvis_app .
          fi
          if [ -f test/widget_test.dart ] && grep -q 'MyApp' test/widget_test.dart; then
            rm -f test/widget_test.dart
          fi
          rm -rf android/app/src/main/kotlin/com/jarvis/jarvis_app
          mkdir -p assets/models/vad assets/models/kws assets/models/asr assets/models/tts/espeak-ng-data
          for f in android/app/build.gradle android/app/build.gradle.kts; do
            if [ -f "$f" ]; then
              sed -i -E 's/com\\.jarvis\\.jarvis_app/com.jarvis.app/g; s/minSdkVersion[[:space:]]+(flutter\\.minSdkVersion|[0-9]+)/minSdkVersion 24/g; s/minSdk[[:space:]]*=[[:space:]]*(flutter\\.minSdkVersion|[0-9]+)/minSdk = 24/g; s/compileSdkVersion[[:space:]]+(flutter\\.compileSdkVersion|[0-9]+)/compileSdkVersion 35/g; s/compileSdk[[:space:]]*=[[:space:]]*(flutter\\.compileSdkVersion|[0-9]+)/compileSdk = 35/g' "$f"
            fi
          done

      - name: Download offline sherpa_onnx ONNX models (if missing)
        run: |
          set -euo pipefail
          python3 -m pip install -q sentencepiece || true
          TMP_DIR="_tmp_models"
          mkdir -p "$TMP_DIR"

          # 1. Silero VAD
          if [ ! -s assets/models/vad/silero_vad.onnx ]; then
            curl -fsSL -o assets/models/vad/silero_vad.onnx "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/silero_vad.onnx"
          fi

          # 2. KWS (Zipformer GigaSpeech 3.3M + @jarvis tokens)
          if [ ! -s assets/models/kws/encoder.int8.onnx ] || [ ! -s assets/models/kws/decoder.int8.onnx ] || [ ! -s assets/models/kws/joiner.int8.onnx ] || [ ! -s assets/models/kws/tokens.txt ]; then
            curl -fsSL -o "$TMP_DIR/kws.tar.bz2" "https://github.com/k2-fsa/sherpa-onnx/releases/download/kws-models/sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01.tar.bz2"
            tar -xjf "$TMP_DIR/kws.tar.bz2" -C "$TMP_DIR"
            KWS_DIR=$(find "$TMP_DIR" -maxdepth 1 -type d -name "*kws-zipformer*" | head -n 1)
            cp "$(find "$KWS_DIR" -maxdepth 1 -name 'encoder-*.int8.onnx' | head -n 1)" assets/models/kws/encoder.int8.onnx
            cp "$(find "$KWS_DIR" -maxdepth 1 -name 'decoder-*.int8.onnx' | head -n 1)" assets/models/kws/decoder.int8.onnx
            cp "$(find "$KWS_DIR" -maxdepth 1 -name 'joiner-*.int8.onnx' | head -n 1)" assets/models/kws/joiner.int8.onnx
            cp "$KWS_DIR/tokens.txt" assets/models/kws/tokens.txt
            if [ ! -s assets/models/kws/keywords.txt ]; then
              BPE_FILE="$KWS_DIR/bpe.model" python3 -c 'import textwrap; exec(textwrap.dedent(r"""
                import os
                valid_tokens = set()
                with open("assets/models/kws/tokens.txt", "r", encoding="utf-8") as fh:
                    for line in fh:
                        parts = line.strip().split()
                        if parts:
                            valid_tokens.add(parts[0])
                lines = []
                bpe_file = os.environ.get("BPE_FILE", "")
                if bpe_file and os.path.exists(bpe_file):
                    try:
                        import sentencepiece as spm
                        sp = spm.SentencePieceProcessor()
                        sp.load(bpe_file)
                        for phrase in ("JARVIS", "HEY JARVIS"):
                            pieces = sp.encode(phrase, out_type=str)
                            if pieces and all(tok in valid_tokens for tok in pieces):
                                lines.append(" ".join(pieces) + " @jarvis")
                    except Exception:
                        pass
                if not lines:
                    fallback = ["▁J", "AR", "V", "IS"]
                    if all(tok in valid_tokens for tok in fallback):
                        lines.append(" ".join(fallback) + " @jarvis")
                if lines:
                    with open("assets/models/kws/keywords.txt", "w", encoding="utf-8") as out:
                        out.write("\\n".join(lines) + "\\n")
                """))'
              if [ ! -s assets/models/kws/keywords.txt ] && [ -f "$KWS_DIR/keywords.txt" ]; then
                cp "$KWS_DIR/keywords.txt" assets/models/kws/keywords.txt
              fi
            fi
          fi

          # 3. Offline ASR (Whisper tiny.en int8; no joiner.int8.onnx triggers Whisper mode)
          if [ ! -s assets/models/asr/encoder.int8.onnx ] || [ ! -s assets/models/asr/decoder.int8.onnx ] || [ ! -s assets/models/asr/tokens.txt ]; then
            curl -fsSL -o "$TMP_DIR/asr.tar.bz2" "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-whisper-tiny.en.tar.bz2"
            tar -xjf "$TMP_DIR/asr.tar.bz2" -C "$TMP_DIR"
            ASR_DIR=$(find "$TMP_DIR" -maxdepth 1 -type d -name "*whisper-tiny*" | head -n 1)
            cp "$(find "$ASR_DIR" -maxdepth 1 -name '*encoder.int8.onnx' | head -n 1)" assets/models/asr/encoder.int8.onnx
            cp "$(find "$ASR_DIR" -maxdepth 1 -name '*decoder.int8.onnx' | head -n 1)" assets/models/asr/decoder.int8.onnx
            cp "$(find "$ASR_DIR" -maxdepth 1 -name '*tokens.txt' | head -n 1)" assets/models/asr/tokens.txt
          fi

          # 4. Offline TTS (Piper VITS en_US lessac-medium + espeak-ng-data)
          if [ ! -s assets/models/tts/model.onnx ] || [ ! -s assets/models/tts/tokens.txt ] || [ -z "$(ls -A assets/models/tts/espeak-ng-data 2>/dev/null)" ]; then
            curl -fsSL -o "$TMP_DIR/tts.tar.bz2" "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-piper-en_US-lessac-medium.tar.bz2"
            tar -xjf "$TMP_DIR/tts.tar.bz2" -C "$TMP_DIR"
            TTS_DIR=$(find "$TMP_DIR" -maxdepth 1 -type d -name "*vits-piper*" | head -n 1)
            cp "$(find "$TTS_DIR" -maxdepth 1 -name '*.onnx' | head -n 1)" assets/models/tts/model.onnx
            cp "$TTS_DIR/tokens.txt" assets/models/tts/tokens.txt
            cp -r "$TTS_DIR/espeak-ng-data/"* assets/models/tts/espeak-ng-data/
          fi

          rm -rf "$TMP_DIR"

      - name: Install Dart dependencies
        run: flutter pub get

      - name: Run Dart static analyzer
        run: flutter analyze lib --no-fatal-infos --no-fatal-warnings

      - name: Build release APK
        env:
          GEMINI_API_KEY: \${{ secrets.GEMINI_API_KEY }}
        run: |
          if [ -z "$GEMINI_API_KEY" ]; then
            echo "::warning::GEMINI_API_KEY secret is empty — APK will fall back to free web search unless a key is entered via the top-right key icon."
            flutter build apk --release
          else
            # Equivalent inline form: flutter build apk --release --dart-define=GEMINI_API_KEY=\${{ secrets.GEMINI_API_KEY }}
            flutter build apk --release --dart-define=GEMINI_API_KEY="$GEMINI_API_KEY"
          fi

      - name: Upload JARVIS release APK artifact
        uses: actions/upload-artifact@v4
        with:
          name: jarvis-full-release-apk
          path: build/app/outputs/flutter-apk/app-release.apk
          retention-days: 30`,
  },
  {
    id: 'p1-asset-helper',
    path: 'lib/voice/model_asset_helper.dart',
    phase: 1,
    language: 'dart',
    title: 'ModelAssetHelper',
    summary: 'First-launch AssetManifest copy to app documents storage with on-disk verification and MISSING_MODELS diagnostics.',
    content: `import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';

class ModelPaths {
  final String rootDir;
  final String vadModel;
  final String kwsEncoder;
  final String kwsDecoder;
  final String kwsJoiner;
  final String kwsTokens;
  final String kwsKeywords;
  final String asrEncoder;
  final String asrDecoder;
  final String asrJoiner;
  final String asrTokens;
  final bool isWhisperAsr;
  final String ttsModel;
  final String ttsTokens;
  final String ttsDataDir;
  final List<String> missingFiles;

  const ModelPaths({
    required this.rootDir,
    required this.vadModel,
    required this.kwsEncoder,
    required this.kwsDecoder,
    required this.kwsJoiner,
    required this.kwsTokens,
    required this.kwsKeywords,
    required this.asrEncoder,
    required this.asrDecoder,
    required this.asrJoiner,
    required this.asrTokens,
    required this.isWhisperAsr,
    required this.ttsModel,
    required this.ttsTokens,
    required this.ttsDataDir,
    required this.missingFiles,
  });

  bool get isReady => missingFiles.isEmpty;
}

class ModelAssetHelper {
  static const String _assetPrefix = 'assets/models/';

  static Future<ModelPaths> prepareModels({
    void Function(String progressLabel)? onProgress,
  }) async {
    final docsDir = await getApplicationDocumentsDirectory();
    final targetRoot = Directory(p.join(docsDir.path, 'jarvis_models'));
    if (!await targetRoot.exists()) {
      await targetRoot.create(recursive: true);
    }

    onProgress?.call('Inspecting bundled models');
    final manifestJson = await rootBundle.loadString('AssetManifest.json');
    final Map<String, dynamic> manifest =
        json.decode(manifestJson) as Map<String, dynamic>;

    final modelAssets = manifest.keys
        .where((key) =>
            key.startsWith(_assetPrefix) && !key.endsWith('README.txt'))
        .toList()
      ..sort();

    for (var i = 0; i < modelAssets.length; i++) {
      final assetKey = modelAssets[i];
      final relative = assetKey.substring(_assetPrefix.length);
      final destPath = p.join(targetRoot.path, relative);
      final destFile = File(destPath);

      final needsCopy = !await destFile.exists() || await destFile.length() == 0;
      if (needsCopy) {
        await destFile.parent.create(recursive: true);
        final byteData = await rootBundle.load(assetKey);
        final bytes = byteData.buffer.asUint8List(
          byteData.offsetInBytes,
          byteData.lengthInBytes,
        );
        await destFile.writeAsBytes(bytes, flush: true);
      }

      if (i % 10 == 0) {
        onProgress?.call('Preparing offline models');
      }
    }

    final root = targetRoot.path;
    final vadModel = p.join(root, 'vad', 'silero_vad.onnx');
    final kwsEncoder = p.join(root, 'kws', 'encoder.int8.onnx');
    final kwsDecoder = p.join(root, 'kws', 'decoder.int8.onnx');
    final kwsJoiner = p.join(root, 'kws', 'joiner.int8.onnx');
    final kwsTokens = p.join(root, 'kws', 'tokens.txt');
    final kwsKeywords = p.join(root, 'kws', 'keywords.txt');

    final asrEncoder = p.join(root, 'asr', 'encoder.int8.onnx');
    final asrDecoder = p.join(root, 'asr', 'decoder.int8.onnx');
    final asrJoiner = p.join(root, 'asr', 'joiner.int8.onnx');
    final asrTokens = p.join(root, 'asr', 'tokens.txt');
    final hasJoiner = await File(asrJoiner).exists();
    final isWhisperAsr = !hasJoiner;

    final ttsModel = p.join(root, 'tts', 'model.onnx');
    final ttsTokens = p.join(root, 'tts', 'tokens.txt');
    final ttsDataDir = p.join(root, 'tts', 'espeak-ng-data');

    final requiredFiles = <String>[
      vadModel,
      kwsEncoder,
      kwsDecoder,
      kwsJoiner,
      kwsTokens,
      kwsKeywords,
      asrEncoder,
      asrDecoder,
      asrTokens,
      ttsModel,
      ttsTokens,
    ];

    final missing = <String>[];
    for (final filePath in requiredFiles) {
      final f = File(filePath);
      if (!await f.exists() || await f.length() == 0) {
        missing.add(p.relative(filePath, from: root));
      }
    }

    final espeakDir = Directory(ttsDataDir);
    if (!await espeakDir.exists() ||
        await espeakDir.list().isEmpty) {
      missing.add('tts/espeak-ng-data/');
    }

    if (missing.isNotEmpty) {
      debugPrint('MISSING_MODELS: \${missing.join(", ")}');
    }

    return ModelPaths(
      rootDir: root,
      vadModel: vadModel,
      kwsEncoder: kwsEncoder,
      kwsDecoder: kwsDecoder,
      kwsJoiner: kwsJoiner,
      kwsTokens: kwsTokens,
      kwsKeywords: kwsKeywords,
      asrEncoder: asrEncoder,
      asrDecoder: asrDecoder,
      asrJoiner: asrJoiner,
      asrTokens: asrTokens,
      isWhisperAsr: isWhisperAsr,
      ttsModel: ttsModel,
      ttsTokens: ttsTokens,
      ttsDataDir: ttsDataDir,
      missingFiles: missing,
    );
  }
}`,
  },
  {
    id: 'p2-isolate',
    path: 'lib/voice/sherpa_voice_isolate.dart',
    phase: 2,
    language: 'dart',
    title: 'SherpaVoiceIsolate',
    summary: 'Dedicated background Dart Isolate running KWS (threshold 0.1), Silero VAD (minSilence 2.0s), Parakeet/Whisper int8 ASR, and chunked Piper TTS.',
    content: `import 'dart:async';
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
      final id = raw['id'] as String? ?? '\${DateTime.now().microsecondsSinceEpoch}';
      if (text.isEmpty) {
        emit(<String, dynamic>{'type': 'tts_empty', 'text': id});
        return;
      }
      try {
        final audio = tts.generate(text: text, sid: 0, speed: 1.0);
        final outPath = p.join(tempDirPath, 'jarvis_tts_\$id.wav');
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
}`,
  },
  {
    id: 'p2-controller',
    path: 'lib/voice/sherpa_jarvis_controller.dart',
    phase: 2,
    language: 'dart',
    title: 'SherpaJarvisController',
    summary: '4-state hands-free voice controller wired to JarvisResponseEngine + TtsPlaybackQueue with SPEAKING_LOCKED mic muting, optional subtle haptics, exact status labels, and SQLite audit logging.',
    content: `import 'dart:async';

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
        debugPrint('MIC_RMS: \${_rms.toStringAsFixed(4)}');
        notifyListeners();
        break;
      case 'wake_hit':
        debugPrint('WAKE_HIT: \${event.text ?? "jarvis"}');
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
        debugPrint('LOCAL_TRANSCRIPT: \$text');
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
}`,
  },
];
