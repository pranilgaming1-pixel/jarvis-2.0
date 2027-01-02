import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:permission_handler/permission_handler.dart';

import '../response/jarvis_response_engine.dart';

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

/// Lightweight voice state and microphone-permission adapter for the
/// 100% Gemini Live WebSocket voice pipeline (no local ONNX models).
class SherpaJarvisController extends ChangeNotifier {
  final ResponseTranscriptHandler onTranscript;
  final JarvisResponseEngine responseEngine;
  final Future<bool> Function()? requestMicPermission;

  SherpaJarvisController({
    required this.onTranscript,
    required this.responseEngine,
    this.requestMicPermission,
  });

  JarvisVoiceState _state = JarvisVoiceState.wakeIdle;
  JarvisVoiceState get state => _state;

  double _rms = 0.0;
  double get rms => _rms;

  String _statusLabel = 'Ready for Gemini Live';
  String get statusLabel => _statusLabel;

  bool _isInitialized = false;
  bool _initializing = false;
  bool get isInitialized => _isInitialized;

  Future<bool> initialize() async {
    if (_isInitialized) return true;
    if (_initializing) return false;
    _initializing = true;
    try {
      final granted = requestMicPermission != null
          ? await requestMicPermission!()
          : (await Permission.microphone.isGranted ||
              (await Permission.microphone.request()).isGranted);
      if (!granted) {
        final denied = responseEngine.permissionDenied(JarvisPermissionType.microphone);
        _statusLabel = denied.statusLabel;
        _isInitialized = false;
        notifyListeners();
        unawaited(responseEngine.recordResponse(transcript: '[init]', payload: denied));
        return false;
      }

      _isInitialized = true;
      _state = JarvisVoiceState.wakeIdle;
      _statusLabel = 'Ready for Gemini Live';
      notifyListeners();
      return true;
    } finally {
      _initializing = false;
    }
  }

  /// Mirrors live Gemini session state into the orb UI without local models.
  void syncFromLive({
    required JarvisVoiceState state,
    required String statusLabel,
    double? rms,
  }) {
    var changed = false;
    if (_state != state) {
      _state = state;
      changed = true;
    }
    if (_statusLabel != statusLabel) {
      _statusLabel = statusLabel;
      changed = true;
    }
    if (rms != null) {
      final clamped = rms.clamp(0.0, 1.0);
      if ((_rms - clamped).abs() > 0.005) {
        _rms = clamped;
        changed = true;
      }
    }
    if (changed) {
      notifyListeners();
    }
  }

  void setLiveRms(double value) {
    final clamped = value.clamp(0.0, 1.0);
    if ((_rms - clamped).abs() > 0.005) {
      _rms = clamped;
      notifyListeners();
    }
  }

  void setStatusLabel(String label) {
    if (_statusLabel != label) {
      _statusLabel = label;
      notifyListeners();
    }
  }

  Future<void> pauseForExternalLive() async {
    _state = JarvisVoiceState.commandCapture;
    notifyListeners();
  }

  Future<void> resumeFromExternalLive() async {
    _rms = 0.0;
    _state = JarvisVoiceState.wakeIdle;
    _statusLabel = 'Tap mic to start Live Voice';
    notifyListeners();
  }

  Future<void> speakExternalConfirmation(String text) async {
    final trimmed = text.trim();
    if (trimmed.isEmpty) return;
    _statusLabel = trimmed;
    notifyListeners();
  }

  Future<void> speakProactive(String text) async {
    final trimmed = text.trim();
    if (trimmed.isEmpty) return;
    _statusLabel = trimmed;
    notifyListeners();
  }

  void stopSpeaking() {
    _rms = 0.0;
    if (_state == JarvisVoiceState.speakingLocked) {
      _state = JarvisVoiceState.wakeIdle;
      notifyListeners();
    }
  }
}