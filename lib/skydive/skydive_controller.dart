import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';

import '../brain/gemini_live_bridge.dart';
import '../brain/self_healer.dart';
import '../phone/phone_brain.dart';

class SkydiveOverlayPalette {
  final String key;
  final String label;

  const SkydiveOverlayPalette({
    required this.key,
    required this.label,
  });
}

class SkydiveController extends ChangeNotifier {
  static const MethodChannel _channel = MethodChannel('com.jarvis.app/skydive');

  static const List<SkydiveOverlayPalette> palettes = <SkydiveOverlayPalette>[
    SkydiveOverlayPalette(key: 'obsidian', label: 'Dark Obsidian'),
    SkydiveOverlayPalette(key: 'midnight', label: 'Midnight Blue'),
    SkydiveOverlayPalette(key: 'amber', label: 'High-Contrast Amber'),
    SkydiveOverlayPalette(key: 'emerald', label: 'Emerald Dark'),
    SkydiveOverlayPalette(key: 'light', label: 'Light Frost'),
  ];

  final PhoneBrain phoneBrain;
  final SelfHealer? selfHealer;
  final Future<bool> Function() ensureLiveSession;
  final Future<void> Function(String base64Jpeg) onForwardScreenFrame;
  final VoidCallback? onInstantStop;
  final Future<void> Function(String message)? onSpeakStatus;

  bool _active = false;
  bool _starting = false;
  String _statusCaption = 'Skydive ready';
  String _overlayColorKey = 'obsidian';
  int _framesStreamed = 0;

  SkydiveController({
    required this.phoneBrain,
    required this.ensureLiveSession,
    required this.onForwardScreenFrame,
    this.selfHealer,
    this.onInstantStop,
    this.onSpeakStatus,
  }) {
    _channel.setMethodCallHandler(_handleNativeCall);
  }

  bool get isActive => _active;
  bool get isStarting => _starting;
  String get statusCaption => _statusCaption;
  String get overlayColorKey => _overlayColorKey;
  int get framesStreamed => _framesStreamed;

  Future<dynamic> _handleNativeCall(MethodCall call) async {
    switch (call.method) {
      case 'onScreenFrame':
        final base64Jpeg = call.arguments as String?;
        if (_active && base64Jpeg != null && base64Jpeg.isNotEmpty) {
          _framesStreamed++;
          await onForwardScreenFrame(base64Jpeg);
        }
        return null;

      case 'onSkydiveStopPressed':
        debugPrint('SKYDIVE_STOP_HUD: floating_stop_pressed');
        await stopSkydive(haltLiveTurn: true);
        onInstantStop?.call();
        return null;

      case 'onSkydiveColorCycled':
        final nextKey = (call.arguments as String? ?? '').trim();
        if (nextKey.isNotEmpty) {
          _overlayColorKey = nextKey;
          notifyListeners();
        }
        return null;

      case 'onProjectionDenied':
        _starting = false;
        _active = false;
        _statusCaption = 'Screen capture permission declined';
        debugPrint('SKYDIVE_ERR: media_projection_denied');
        notifyListeners();
        unawaited(onSpeakStatus?.call('Screen capture permission was cancelled.'));
        return null;

      default:
        return null;
    }
  }

  Future<bool> toggleSkydive() async {
    if (_active) {
      await stopSkydive(haltLiveTurn: true);
      return false;
    }
    return startSkydive();
  }

  /// Starts Gemini Live + Android MediaProjection foreground screen streaming + floating overlay.
  Future<bool> startSkydive() async {
    if (_active || _starting) return _active;
    _starting = true;
    _statusCaption = 'Starting Skydive...';
    notifyListeners();

    try {
      final special = await phoneBrain.getSpecialPermissionStatus();
      if (special['overlay'] != true) {
        _statusCaption = 'Enable Display Over Other Apps for HUD';
        notifyListeners();
        await phoneBrain.openOverlaySettings();
        _starting = false;
        notifyListeners();
        unawaited(
          onSpeakStatus?.call(
            'Please turn on Display over other apps so JARVIS can show the floating Skydive overlay.',
          ),
        );
        return false;
      }

      final liveReady = await ensureLiveSession();
      if (!liveReady) {
        _starting = false;
        _statusCaption = 'Skydive needs Gemini Live online';
        notifyListeners();
        unawaited(
          onSpeakStatus?.call(
            'Skydive requires an active internet connection and Gemini API key.',
          ),
        );
        return false;
      }

      _framesStreamed = 0;
      final started = await _channel.invokeMethod<bool>(
            'startSkydive',
            <String, dynamic>{
              'colorKey': _overlayColorKey,
              'caption': 'Watching screen...',
            },
          ) ??
          false;

      if (!started) {
        _starting = false;
        _active = false;
        _statusCaption = 'Could not start screen capture';
        notifyListeners();
        return false;
      }

      _starting = false;
      _active = true;
      _statusCaption = 'Watching screen...';
      debugPrint('SKYDIVE_STARTED: color=$_overlayColorKey');
      notifyListeners();
      return true;
    } catch (err) {
      _starting = false;
      _active = false;
      _statusCaption = 'Skydive failed to start';
      debugPrint('SKYDIVE_ERR: $err');
      notifyListeners();
      return false;
    }
  }

  /// Immediately clears pending actions, stops MediaProjection, removes overlay, and halts Gemini audio.
  Future<void> stopSkydive({bool haltLiveTurn = true}) async {
    _starting = false;
    final wasActive = _active;
    _active = false;
    _statusCaption = 'Skydive stopped';
    selfHealer?.requestAbort();
    phoneBrain.requestAbortToggle();
    unawaited(phoneBrain.cancelGesturesAndHideCursor());
    if (haltLiveTurn) {
      onInstantStop?.call();
    }
    try {
      await _channel.invokeMethod<bool>('stopSkydive');
    } catch (err) {
      debugPrint('SKYDIVE_ERR: stop_failed=$err');
    }
    if (wasActive) {
      debugPrint('SKYDIVE_STOPPED: frames=$_framesStreamed');
    }
    notifyListeners();
  }

  Future<bool> drawHighlight({
    required double xNorm,
    required double yNorm,
    double radiusNorm = 0.08,
    String label = '',
  }) async {
    if (!_active) return false;
    final x = xNorm.clamp(0.0, 1.0);
    final y = yNorm.clamp(0.0, 1.0);
    final r = radiusNorm.clamp(0.03, 0.28);
    try {
      final ok = await _channel.invokeMethod<bool>(
            'drawHighlight',
            <String, dynamic>{
              'x': x,
              'y': y,
              'radius': r,
              'label': label.trim(),
            },
          ) ??
          false;
      if (label.trim().isNotEmpty) {
        await updateCaption('Look at: ${label.trim()}');
      }
      debugPrint('SKYDIVE_HIGHLIGHT: x=$x y=$y label="$label" ok=$ok');
      return ok;
    } catch (_) {
      return false;
    }
  }

  Future<void> clearHighlights() async {
    try {
      await _channel.invokeMethod<bool>('clearHighlights');
    } catch (_) {}
  }

  Future<void> updateCaption(String caption) async {
    final clean = caption.trim();
    if (clean.isEmpty) return;
    _statusCaption = clean;
    notifyListeners();
    if (!_active) return;
    try {
      await _channel.invokeMethod<bool>(
        'updateCaption',
        <String, dynamic>{'caption': clean},
      );
    } catch (_) {}
  }

  /// Cycles or sets a readable overlay HUD color theme ("Change overlay color").
  Future<String> cycleOverlayColor([String? requestedColor]) async {
    var nextKey = '';
    if (requestedColor != null && requestedColor.trim().isNotEmpty) {
      final norm = requestedColor.toLowerCase().trim();
      for (final p in palettes) {
        if (norm.contains(p.key) || norm.contains(p.label.toLowerCase())) {
          nextKey = p.key;
          break;
        }
      }
    }
    if (nextKey.isEmpty) {
      final idx = palettes.indexWhere((p) => p.key == _overlayColorKey);
      nextKey = palettes[(idx + 1) % palettes.length].key;
    }

    _overlayColorKey = nextKey;
    notifyListeners();
    try {
      await _channel.invokeMethod<String>(
        'setOverlayColor',
        <String, dynamic>{'colorKey': nextKey},
      );
    } catch (_) {}

    final label = palettes.firstWhere((p) => p.key == nextKey).label;
    debugPrint('SKYDIVE_COLOR: $nextKey');
    return label;
  }

  /// Helper invoked by GeminiLiveBridge when streaming live JPEG frames at 1-2 FPS.
  static void forwardFrameToBridge(GeminiLiveBridge bridge, String base64Jpeg) {
    bridge.sendScreenFrameBase64(base64Jpeg);
  }
}