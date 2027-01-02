import 'dart:convert';

import 'package:flutter/services.dart';

class InstalledAppInfo {
  final String label;
  final String packageName;

  const InstalledAppInfo({
    required this.label,
    required this.packageName,
  });
}

class BatteryStatus {
  final int level;
  final bool isCharging;

  const BatteryStatus({
    required this.level,
    required this.isCharging,
  });
}

class ToggleSettingResult {
  final bool success;
  final bool aborted;
  final String message;

  const ToggleSettingResult({
    required this.success,
    required this.message,
    this.aborted = false,
  });
}

class PhoneBrain {
  static const MethodChannel _channel = MethodChannel('com.jarvis.app/system');

  bool _abortRequested = false;

  void requestAbortToggle() {
    _abortRequested = true;
  }

  void clearAbortToggle() {
    _abortRequested = false;
  }

  Future<bool> setTorch(bool enabled) async {
    return await _channel.invokeMethod<bool>(
          'setTorch',
          <String, dynamic>{'enabled': enabled},
        ) ??
        false;
  }

  Future<int> adjustVolume(int deltaSteps, {String stream = 'music'}) async {
    return await _channel.invokeMethod<int>(
          'adjustVolume',
          <String, dynamic>{'delta': deltaSteps, 'stream': stream},
        ) ??
        -1;
  }

  Future<bool> muteVolume({String stream = 'music'}) async {
    final level = await _channel.invokeMethod<int>(
          'adjustVolume',
          <String, dynamic>{'delta': 0, 'mute': true, 'stream': stream},
        ) ??
        -1;
    return level == 0;
  }

  Future<bool> setStreamVolume(String stream, int percent) async {
    final raw = await _channel.invokeMethod<Map<dynamic, dynamic>>(
      'setStreamVolume',
      <String, dynamic>{
        'stream': stream,
        'percent': percent.clamp(0, 100),
      },
    );
    return raw?['ok'] == true;
  }

  Future<String> setRingerMode(String mode) async {
    return await _channel.invokeMethod<String>(
          'setRingerMode',
          <String, dynamic>{'mode': mode},
        ) ??
        'ERROR:Ringer channel unavailable';
  }

  Future<String> setBrightness(int percent) async {
    return await _channel.invokeMethod<String>(
          'setBrightness',
          <String, dynamic>{'percent': percent.clamp(0, 100)},
        ) ??
        'ERROR:Brightness channel unavailable';
  }

  Future<String> setAutoBrightness(bool enabled) async {
    return await _channel.invokeMethod<String>(
          'setAutoBrightness',
          <String, dynamic>{'enabled': enabled},
        ) ??
        'ERROR:Brightness channel unavailable';
  }

  Future<int> getBrightness() async {
    return await _channel.invokeMethod<int>('getBrightness') ?? -1;
  }

  Future<String> setAutoRotate(bool enabled) async {
    return await _channel.invokeMethod<String>(
          'setAutoRotate',
          <String, dynamic>{'enabled': enabled},
        ) ??
        'ERROR:Rotation channel unavailable';
  }

  Future<String> setScreenTimeout(int seconds) async {
    return await _channel.invokeMethod<String>(
          'setScreenTimeout',
          <String, dynamic>{'seconds': seconds.clamp(15, 1800)},
        ) ??
        'ERROR:Screen timeout channel unavailable';
  }

  Future<int> getBatteryLevel() async {
    return await _channel.invokeMethod<int>('getBatteryLevel') ?? -1;
  }

  Future<BatteryStatus> getBatteryStatus() async {
    final raw = await _channel.invokeMethod<Map<dynamic, dynamic>>('getBatteryStatus');
    final level = (raw?['level'] as num?)?.toInt() ?? await getBatteryLevel();
    final isCharging = raw?['isCharging'] == true;
    return BatteryStatus(level: level, isCharging: isCharging);
  }

  Future<bool> setAlarm({
    required int hour,
    required int minute,
    String label = 'JARVIS Alarm',
  }) async {
    return await _channel.invokeMethod<bool>(
          'setAlarm',
          <String, dynamic>{
            'hour': hour,
            'minute': minute,
            'label': label,
          },
        ) ??
        false;
  }

  Future<bool> setTimer({
    required int seconds,
    String label = 'JARVIS Timer',
  }) async {
    return await _channel.invokeMethod<bool>(
          'setTimer',
          <String, dynamic>{
            'seconds': seconds,
            'label': label,
          },
        ) ??
        false;
  }

  Future<bool> dialNumber(String number) async {
    return await _channel.invokeMethod<bool>(
          'dialNumber',
          <String, dynamic>{'number': number},
        ) ??
        false;
  }

  Future<bool> openUrl(String url) async {
    return await _channel.invokeMethod<bool>(
          'openUrl',
          <String, dynamic>{'url': url},
        ) ??
        false;
  }

  Future<bool> globalAction(String action) async {
    return await _channel.invokeMethod<bool>(
          'globalAction',
          <String, dynamic>{'action': action},
        ) ??
        false;
  }

  Future<bool> performGlobal(String action) async {
    return await _channel.invokeMethod<bool>(
          'performGlobal',
          <String, dynamic>{'action': action},
        ) ??
        false;
  }

  Future<bool> openApp(String query) async {
    final result = await openAnyApp(query);
    return result.startsWith('OPENED:');
  }

  Future<String> openAnyApp(String query) async {
    return await _channel.invokeMethod<String>(
          'openAnyApp',
          <String, dynamic>{'query': query},
        ) ??
        'NOT_FOUND:$query';
  }

  Future<List<InstalledAppInfo>> listInstalledApps() async {
    final raw = await _channel.invokeMethod<List<dynamic>>('listInstalledApps');
    if (raw == null) return const <InstalledAppInfo>[];
    final apps = <InstalledAppInfo>[];
    for (final item in raw) {
      if (item is Map<dynamic, dynamic>) {
        final label = (item['label'] ?? '').toString().trim();
        final pkg = (item['package'] ?? '').toString().trim();
        if (label.isNotEmpty && pkg.isNotEmpty) {
          apps.add(InstalledAppInfo(label: label, packageName: pkg));
        }
      }
    }
    return apps;
  }

  Future<bool> openSystemSetting(String settingKey) async {
    final result = await openAnySetting(settingKey);
    return result.startsWith('OPENED:');
  }

  Future<String> openAnySetting(String query) async {
    return await _channel.invokeMethod<String>(
          'openAnySetting',
          <String, dynamic>{'query': query},
        ) ??
        'ERROR:Settings channel unavailable';
  }

  Future<String> getScreenSnapshot() async {
    return await _channel.invokeMethod<String>('getScreenSnapshot') ?? '[]';
  }

  Future<bool> tapText(String query) async {
    return await _channel.invokeMethod<bool>(
          'tapText',
          <String, dynamic>{'query': query},
        ) ??
        false;
  }

  Future<bool> tapPoint(double xNorm, double yNorm) async {
    return await _channel.invokeMethod<bool>(
          'tapPoint',
          <String, dynamic>{
            'x': xNorm.clamp(0.0, 1.0),
            'y': yNorm.clamp(0.0, 1.0),
          },
        ) ??
        false;
  }

  Future<bool> doubleTap(double xNorm, double yNorm) async {
    return await _channel.invokeMethod<bool>(
          'doubleTap',
          <String, dynamic>{
            'x': xNorm.clamp(0.0, 1.0),
            'y': yNorm.clamp(0.0, 1.0),
          },
        ) ??
        false;
  }

  Future<bool> longPress(
    double xNorm,
    double yNorm, {
    int durationMs = 600,
  }) async {
    return await _channel.invokeMethod<bool>(
          'longPress',
          <String, dynamic>{
            'x': xNorm.clamp(0.0, 1.0),
            'y': yNorm.clamp(0.0, 1.0),
            'durationMs': durationMs.clamp(300, 5000),
          },
        ) ??
        false;
  }

  Future<bool> dragOrSwipe(
    double x1Norm,
    double y1Norm,
    double x2Norm,
    double y2Norm, {
    int durationMs = 350,
  }) async {
    return await _channel.invokeMethod<bool>(
          'dragOrSwipe',
          <String, dynamic>{
            'x1': x1Norm.clamp(0.0, 1.0),
            'y1': y1Norm.clamp(0.0, 1.0),
            'x2': x2Norm.clamp(0.0, 1.0),
            'y2': y2Norm.clamp(0.0, 1.0),
            'durationMs': durationMs.clamp(100, 3000),
          },
        ) ??
        false;
  }

  Future<bool> moveCursor(double xNorm, double yNorm) async {
    return await _channel.invokeMethod<bool>(
          'moveCursor',
          <String, dynamic>{
            'x': xNorm.clamp(0.0, 1.0),
            'y': yNorm.clamp(0.0, 1.0),
          },
        ) ??
        false;
  }

  Future<void> cancelGesturesAndHideCursor() async {
    try {
      await _channel.invokeMethod<bool>('cancelGestures');
    } catch (_) {}
  }

  Future<bool> typeText(String text, {bool pressEnter = false}) async {
    return await _channel.invokeMethod<bool>(
          'typeText',
          <String, dynamic>{
            'text': text,
            'pressEnter': pressEnter,
          },
        ) ??
        false;
  }

  Future<bool> scroll(String direction) async {
    return await _channel.invokeMethod<bool>(
          'scroll',
          <String, dynamic>{'direction': direction},
        ) ??
        false;
  }

  Future<bool> isAccessibilityEnabled() async {
    return await _channel.invokeMethod<bool>('isAccessibilityEnabled') ?? false;
  }

  Future<bool> openAccessibilitySettings() async {
    return await _channel.invokeMethod<bool>('openAccessibilitySettings') ?? false;
  }

  Future<bool> submitInput() async {
    return await _channel.invokeMethod<bool>('submitInput') ?? false;
  }

  Future<Map<String, bool>> getSpecialPermissionStatus() async {
    final raw = await _channel.invokeMethod<Map<dynamic, dynamic>>('getSpecialPermissionStatus');
    return <String, bool>{
      'accessibility': raw?['accessibility'] == true,
      'writeSettings': raw?['writeSettings'] == true,
      'overlay': raw?['overlay'] == true,
      'batteryOptimization': raw?['batteryOptimization'] == true,
    };
  }

  Future<bool> openWriteSettings() async {
    return await _channel.invokeMethod<bool>('openWriteSettings') ?? false;
  }

  Future<bool> openOverlaySettings() async {
    return await _channel.invokeMethod<bool>('openOverlaySettings') ?? false;
  }

  Future<bool> openNotificationSettings() async {
    return await _channel.invokeMethod<bool>('openNotificationSettings') ?? false;
  }

  Future<bool> openAppDetailsSettings() async {
    return await _channel.invokeMethod<bool>('openAppSettings') ?? false;
  }

  Future<bool> requestIgnoreBatteryOptimizations() async {
    return await _channel.invokeMethod<bool>('requestIgnoreBatteryOptimizations') ?? false;
  }

  Future<Map<String, dynamic>> executeInstantCommand(String command) async {
    final raw = await _channel.invokeMethod<Map<dynamic, dynamic>>(
      'executeInstantCommand',
      <String, dynamic>{'command': command},
    );
    return <String, dynamic>{
      'handled': raw?['handled'] == true,
      'action': (raw?['action'] ?? '').toString(),
      'message': (raw?['message'] ?? '').toString(),
    };
  }

  Future<void> pulseHaptic() async {
    try {
      await _channel.invokeMethod<bool>('pulseHaptic');
    } catch (_) {}
  }

  Future<bool> startBackgroundListening() async {
    return await _channel.invokeMethod<bool>('startBackgroundListening') ?? false;
  }

  Future<bool> stopBackgroundListening() async {
    return await _channel.invokeMethod<bool>('stopBackgroundListening') ?? false;
  }

  Future<bool> isBackgroundListeningActive() async {
    return await _channel.invokeMethod<bool>('isBackgroundListeningActive') ?? false;
  }

  Future<bool> startFloatingOrb() async {
    return await _channel.invokeMethod<bool>('startFloatingOrb') ?? false;
  }

  Future<bool> stopFloatingOrb() async {
    return await _channel.invokeMethod<bool>('stopFloatingOrb') ?? false;
  }

  Future<bool> isFloatingOrbActive() async {
    return await _channel.invokeMethod<bool>('isFloatingOrbActive') ?? false;
  }

  /// Interruptible sleep so voice "stop" / "cancel" aborts pending UI toggles immediately.
  Future<bool> _waitInterruptible(int totalMs) async {
    var elapsed = 0;
    while (elapsed < totalMs) {
      if (_abortRequested) return false;
      final step = (totalMs - elapsed) > 100 ? 100 : (totalMs - elapsed);
      await Future<void>.delayed(Duration(milliseconds: step));
      elapsed += step;
    }
    return !_abortRequested;
  }

  /// Extracts matching visible label and optional checkable switch state from a snapshot.
  Map<String, Object?>? _findMatchingNode(
    String snapshotJson,
    List<String> candidates,
  ) {
    try {
      final decoded = json.decode(snapshotJson);
      if (decoded is! List<dynamic>) return null;
      for (final candidate in candidates) {
        final needle = candidate.toLowerCase().trim();
        if (needle.isEmpty) continue;
        for (final item in decoded) {
          if (item is! Map<String, dynamic>) continue;
          final text = (item['text'] ?? '').toString().trim();
          final desc = (item['desc'] ?? '').toString().trim();
          final textLower = text.toLowerCase();
          final descLower = desc.toLowerCase();
          if (textLower.contains(needle) || descLower.contains(needle)) {
            return <String, Object?>{
              'label': text.isNotEmpty ? text : desc,
              'checkable': item['checkable'] == true,
              'checked': item['checked'] == true,
            };
          }
        }
      }
      return null;
    } catch (_) {
      return null;
    }
  }

  /// Opens the relevant Android settings screen, waits 600ms, inspects live UI nodes,
  /// taps the matching switch/label, and verifies the state change.
  Future<ToggleSettingResult> autoToggleSetting({
    required String settingQuery,
    required List<String> labelCandidates,
    required bool turnOn,
    int waitMs = 600,
  }) async {
    clearAbortToggle();
    final openRes = await openAnySetting(settingQuery);
    if (!openRes.startsWith('OPENED:')) {
      return ToggleSettingResult(
        success: false,
        message: 'Could not open $settingQuery settings.',
      );
    }

    if (!await _waitInterruptible(waitMs)) {
      return const ToggleSettingResult(
        success: false,
        aborted: true,
        message: 'Cancelled settings toggle.',
      );
    }

    var beforeSnap = await getScreenSnapshot();
    var matched = _findMatchingNode(beforeSnap, labelCandidates);
    if (matched == null && !_abortRequested) {
      await scroll('down');
      if (!await _waitInterruptible(350)) {
        return const ToggleSettingResult(
          success: false,
          aborted: true,
          message: 'Cancelled settings toggle.',
        );
      }
      beforeSnap = await getScreenSnapshot();
      matched = _findMatchingNode(beforeSnap, labelCandidates);
    }

    if (_abortRequested) {
      return const ToggleSettingResult(
        success: false,
        aborted: true,
        message: 'Cancelled settings toggle.',
      );
    }

    if (matched == null) {
      return ToggleSettingResult(
        success: false,
        message: 'Opened $settingQuery settings, but could not find a matching toggle on screen.',
      );
    }

    final matchedLabel = (matched['label'] ?? labelCandidates.first).toString();
    final wasCheckable = matched['checkable'] == true;
    final wasChecked = matched['checked'] == true;
    if (wasCheckable && wasChecked == turnOn) {
      return ToggleSettingResult(
        success: true,
        message: '$matchedLabel is already ${turnOn ? "on" : "off"}.',
      );
    }

    final tapped = await tapText(matchedLabel);
    if (!tapped) {
      return ToggleSettingResult(
        success: false,
        message: 'Found $matchedLabel, but could not tap it.',
      );
    }

    if (!await _waitInterruptible(400)) {
      return ToggleSettingResult(
        success: false,
        aborted: true,
        message: 'Cancelled after tapping $matchedLabel.',
      );
    }

    final afterSnap = await getScreenSnapshot();
    final afterNode = _findMatchingNode(afterSnap, <String>[matchedLabel, ...labelCandidates]);
    if (afterNode != null && afterNode['checkable'] == true) {
      final isNowOn = afterNode['checked'] == true;
      final confirmed = isNowOn == turnOn;
      return ToggleSettingResult(
        success: confirmed,
        message: confirmed
            ? 'Turned $matchedLabel ${turnOn ? "on" : "off"}.'
            : 'Tapped $matchedLabel, but it appears ${isNowOn ? "on" : "off"}.',
      );
    }

    final changed = afterSnap != beforeSnap;
    return ToggleSettingResult(
      success: changed || tapped,
      message: changed
          ? 'Updated $matchedLabel to ${turnOn ? "on" : "off"}.'
          : 'Tapped $matchedLabel in $settingQuery settings; please check the screen.',
    );
  }

  /// Builds a concise text summary of the active screen snapshot for tool responses.
  String summarizeScreenSnapshot(String snapshotJson, {int maxLabels = 8}) {
    try {
      final decoded = json.decode(snapshotJson);
      if (decoded is! List<dynamic> || decoded.isEmpty) {
        return 'No visible UI nodes detected.';
      }
      final labels = <String>[];
      var pkg = '';
      for (final item in decoded) {
        if (item is! Map<String, dynamic>) continue;
        if (pkg.isEmpty) pkg = (item['pkg'] ?? '').toString();
        final text = (item['text'] ?? '').toString().trim();
        final desc = (item['desc'] ?? '').toString().trim();
        final label = text.isNotEmpty ? text : desc;
        if (label.isNotEmpty && !labels.contains(label)) {
          labels.add(label.length > 36 ? '${label.substring(0, 36)}...' : label);
        }
        if (labels.length >= maxLabels) break;
      }
      final pkgPrefix = pkg.isNotEmpty ? 'app=$pkg; ' : '';
      return '$pkgPrefix${labels.isEmpty ? "no labeled controls" : labels.join(", ")}';
    } catch (_) {
      return 'Snapshot unavailable.';
    }
  }
}