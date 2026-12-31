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

  Future<int> adjustVolume(int deltaSteps) async {
    return await _channel.invokeMethod<int>(
          'adjustVolume',
          <String, dynamic>{'delta': deltaSteps},
        ) ??
        -1;
  }

  Future<bool> muteVolume() async {
    final level = await _channel.invokeMethod<int>(
          'adjustVolume',
          <String, dynamic>{'delta': 0, 'mute': true},
        ) ??
        -1;
    return level == 0;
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

  Future<bool> typeText(String text) async {
    return await _channel.invokeMethod<bool>(
          'typeText',
          <String, dynamic>{'text': text},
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

  Future<bool> requestIgnoreBatteryOptimizations() async {
    return await _channel.invokeMethod<bool>('requestIgnoreBatteryOptimizations') ?? false;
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
      return const ToggleSettingResult(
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