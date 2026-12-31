import 'dart:async';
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
    debugPrint('TTS_QUEUE_START: chunks=${_queue.length}');
    await onLockMic();

    var playedChunks = 0;
    try {
      while (_queue.isNotEmpty && !_disposed && runGen == _generation) {
        final sentence = _queue.removeAt(0);
        final chunkId = '${DateTime.now().microsecondsSinceEpoch}_$playedChunks';
        debugPrint('TTS_CHUNK_PLAY: index=$playedChunks text="$sentence"');

        String? wavPath;
        try {
          wavPath = await synthesizeChunk(sentence, chunkId)
              .timeout(synthTimeout, onTimeout: () => null);
        } catch (err) {
          debugPrint('TTS_CHUNK_PLAY: synth_error=$err');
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
      debugPrint('TTS_DONE: played=$playedChunks remaining=${_queue.length}');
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
}