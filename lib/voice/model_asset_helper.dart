import 'dart:convert';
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
      debugPrint('MISSING_MODELS: ${missing.join(", ")}');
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
}