import 'dart:convert';

import 'package:flutter/foundation.dart';

import '../phone/phone_brain.dart';
import 'jarvis_database.dart';

enum HealActionKind {
  openApp,
  openSetting,
  tapText,
  typeText,
  routeCommand,
}

class SelfHealResult {
  final bool success;
  final bool aborted;
  final int attempts;
  final String output;
  final String strategyUsed;
  final String spokenMessage;
  final String? missingPermission;
  final String? suggestedQuestion;

  const SelfHealResult({
    required this.success,
    required this.attempts,
    required this.output,
    required this.strategyUsed,
    required this.spokenMessage,
    this.aborted = false,
    this.missingPermission,
    this.suggestedQuestion,
  });
}

class SelfHealer {
  final PhoneBrain phoneBrain;
  final void Function(String thought)? onThought;
  final int maxAttempts;

  bool _abortRequested = false;

  SelfHealer({
    required this.phoneBrain,
    this.onThought,
    this.maxAttempts = 3,
  });

  static const Map<String, List<String>> _labelSynonyms = <String, List<String>>{
    'dark mode': <String>['dark theme', 'dark', 'night mode', 'night display'],
    'dark theme': <String>['dark mode', 'dark', 'night mode', 'night display'],
    'wi-fi': <String>['wifi', 'wlan', 'wireless', 'use wi-fi', 'internet'],
    'wifi': <String>['wi-fi', 'wlan', 'wireless', 'use wi-fi', 'internet'],
    'bluetooth': <String>['bt', 'connected devices', 'use bluetooth'],
    'hotspot': <String>['mobile hotspot', 'wi-fi hotspot', 'tethering', 'hotspot'],
    'tethering': <String>['mobile hotspot', 'wi-fi hotspot', 'hotspot', 'tethering'],
    'mobile data': <String>['cellular data', 'data', 'sim data', 'mobile network'],
    'battery saver': <String>['power saver', 'power saving', 'energy saver', 'use battery saver'],
    'power saver': <String>['battery saver', 'power saving', 'energy saver'],
    'airplane mode': <String>['flight mode', 'airplane'],
    'flight mode': <String>['airplane mode', 'flight'],
    'do not disturb': <String>['dnd', 'focus mode', 'mute notifications'],
    'location': <String>['use location', 'gps', 'location services'],
    'brightness': <String>['adaptive brightness', 'auto brightness', 'screen brightness'],
    'accessibility': <String>['installed apps', 'jarvis accessibility control', 'accessibility'],
  };

  void requestAbort() {
    _abortRequested = true;
    phoneBrain.requestAbortToggle();
  }

  void clearAbort() {
    _abortRequested = false;
    phoneBrain.clearAbortToggle();
  }

  bool get isAborted => _abortRequested;

  void _emitThought(String message) {
    debugPrint('MIND_THOUGHT: "$message"');
    onThought?.call(message);
  }

  /// Interruptible sleep so "stop" / "cancel" halts retry cycles immediately.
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

  String _skillKeyFor(HealActionKind kind, String target) {
    final cleaned = target
        .toLowerCase()
        .replaceAll(RegExp(r'[^a-z0-9\s]+'), ' ')
        .replaceAll(RegExp(r'\s+'), '_')
        .trim();
    return 'heal_${kind.name}_$cleaned';
  }

  Future<String?> _recallLearnedAlias(HealActionKind kind, String target) async {
    try {
      final row = await JarvisDatabase.findPhoneSkill(_skillKeyFor(kind, target));
      if (row == null) return null;
      final rawSteps = (row['steps_json'] ?? '').toString().trim();
      if (rawSteps.isEmpty) return null;
      final decoded = json.decode(rawSteps);
      if (decoded is List<dynamic> && decoded.isNotEmpty) {
        final first = decoded.first;
        if (first is Map<String, dynamic>) {
          final resolved = (first['resolvedTarget'] ?? first['target'] ?? '').toString().trim();
          if (resolved.isNotEmpty) return resolved;
        }
      }
    } catch (_) {
      return null;
    }
    return null;
  }

  Future<void> _persistRecovery({
    required HealActionKind kind,
    required String originalTarget,
    required String resolvedTarget,
    required String strategy,
  }) async {
    final key = _skillKeyFor(kind, originalTarget);
    final stepsJson = json.encode(<Map<String, String>>[
      <String, String>{
        'action': kind.name,
        'originalTarget': originalTarget,
        'resolvedTarget': resolvedTarget,
        'strategy': strategy,
      },
    ]);
    await JarvisDatabase.savePhoneSkill(
      intentKey: key,
      description: 'Self-healed ${kind.name} mapping: "$originalTarget" -> "$resolvedTarget" via $strategy',
      stepsJson: stepsJson,
    );
    await JarvisDatabase.incrementPhoneSkillSuccess(key);
    debugPrint('SELF_HEAL_LEARNED: intent="$key" resolved="$resolvedTarget" strategy=$strategy');
  }

  Future<String?> _diagnoseMissingPermission(HealActionKind kind) async {
    if (kind != HealActionKind.tapText && kind != HealActionKind.typeText) {
      return null;
    }
    try {
      final status = await phoneBrain.getSpecialPermissionStatus();
      if (status['accessibility'] != true) {
        return 'accessibility';
      }
    } catch (_) {
      return null;
    }
    return null;
  }

  String _permissionHumanName(String permKey) {
    switch (permKey) {
      case 'accessibility':
        return 'Accessibility Service';
      case 'writeSettings':
        return 'Modify System Settings';
      case 'overlay':
        return 'Display Over Other Apps';
      case 'batteryOptimization':
        return 'Ignore Battery Optimizations';
      default:
        return permKey;
    }
  }

  List<String> _buildSynonymCandidates(String target) {
    final lower = target.toLowerCase().trim();
    final set = <String>{target.trim()};
    final direct = _labelSynonyms[lower];
    if (direct != null) {
      set.addAll(direct);
    }
    for (final entry in _labelSynonyms.entries) {
      if (lower.contains(entry.key) || entry.key.contains(lower)) {
        set.addAll(entry.value);
      }
    }
    final words = lower.split(RegExp(r'\s+')).where((w) => w.length >= 3).toList();
    if (words.isNotEmpty) {
      set.add(words.first);
    }
    return set.where((s) => s.isNotEmpty).toList();
  }

  String? _fuzzyMatchSnapshotLabel(String snapshotJson, List<String> candidates) {
    try {
      final decoded = json.decode(snapshotJson);
      if (decoded is! List<dynamic>) return null;
      final labels = <String>[];
      for (final item in decoded) {
        if (item is! Map<String, dynamic>) continue;
        final text = (item['text'] ?? '').toString().trim();
        final desc = (item['desc'] ?? '').toString().trim();
        if (text.isNotEmpty) labels.add(text);
        if (desc.isNotEmpty && desc != text) labels.add(desc);
      }
      if (labels.isEmpty) return null;

      String? bestLabel;
      var bestScore = 0.0;
      for (final rawCandidate in candidates) {
        final cand = rawCandidate.toLowerCase().trim();
        if (cand.isEmpty) continue;
        for (final label in labels) {
          final labLower = label.toLowerCase();
          if (labLower == cand) return label;
          var score = 0.0;
          if (labLower.contains(cand) || cand.contains(labLower)) {
            score = 0.88;
          } else {
            score = _similarity(cand, labLower);
            final candTokens = cand.split(RegExp(r'\s+')).where((t) => t.isNotEmpty).toList();
            final labTokens = labLower.split(RegExp(r'[^a-z0-9]+')).where((t) => t.isNotEmpty).toList();
            if (candTokens.isNotEmpty && labTokens.isNotEmpty) {
              final hits = candTokens.where((ct) => labTokens.any((lt) => lt.contains(ct) || ct.contains(lt))).length;
              final overlap = hits / candTokens.length;
              if (overlap > score) score = overlap * 0.85;
            }
          }
          if (score > bestScore) {
            bestScore = score;
            bestLabel = label;
          }
        }
      }
      return bestScore >= 0.52 ? bestLabel : null;
    } catch (_) {
      return null;
    }
  }

  String _extractInitials(String label) {
    final normalized = label
        .replaceAll(RegExp(r"['’]"), '')
        .replaceAllMapped(RegExp(r'([a-z0-9])([A-Z])'), (m) => '${m.group(1)} ${m.group(2)}');
    final tokens = normalized
        .split(RegExp(r'[^a-zA-Z0-9]+'))
        .where((t) => t.isNotEmpty)
        .toList();
    if (tokens.isEmpty) return '';
    return tokens.map((t) => t[0].toLowerCase()).join();
  }

  Future<InstalledAppInfo?> _findBestAppMatch(String query) async {
    final apps = await phoneBrain.listInstalledApps();
    if (apps.isEmpty) return null;

    final cleaned = query.toLowerCase().replaceAll(RegExp(r'[^a-z0-9\s]+'), '').trim();
    final compact = cleaned.replaceAll(RegExp(r'\s+'), '');
    final qTokens = cleaned.split(RegExp(r'\s+')).where((t) => t.isNotEmpty).toList();

    InstalledAppInfo? best;
    var bestScore = 0.0;
    for (final app in apps) {
      final labelLower = app.label.toLowerCase().trim();
      final labelCompact = labelLower.replaceAll(RegExp(r'[^a-z0-9]+'), '');
      final pkgLower = app.packageName.toLowerCase();
      final initials = _extractInitials(app.label);

      var score = 0.0;
      if (labelLower == cleaned || labelCompact == compact) {
        score = 1.0;
      } else if (compact.length >= 2 && compact.length <= 5 && initials == compact) {
        score = 0.96;
      } else if (labelCompact.startsWith(compact) || labelLower.startsWith(cleaned)) {
        score = 0.90;
      } else if (labelCompact.contains(compact) || pkgLower.contains(compact)) {
        score = 0.80;
      } else {
        final labelTokens = labelLower.split(RegExp(r'[^a-z0-9]+')).where((t) => t.isNotEmpty).toList();
        var overlap = 0.0;
        if (qTokens.isNotEmpty && labelTokens.isNotEmpty) {
          final hits = qTokens.where((qt) => labelTokens.any((lt) => lt.startsWith(qt) || qt.startsWith(lt))).length;
          overlap = (hits / qTokens.length) * 0.86;
        }
        final sim = _similarity(compact, labelCompact);
        score = sim > overlap ? sim : overlap;
      }

      if (score > bestScore) {
        bestScore = score;
        best = app;
      }
    }
    return bestScore >= 0.45 ? best : null;
  }

  double _similarity(String a, String b) {
    if (a.isEmpty || b.isEmpty) return 0.0;
    if (a == b) return 1.0;
    final prev = List<int>.generate(b.length + 1, (i) => i);
    final curr = List<int>.filled(b.length + 1, 0);
    for (var i = 1; i <= a.length; i++) {
      curr[0] = i;
      for (var j = 1; j <= b.length; j++) {
        final cost = a[i - 1] == b[j - 1] ? 0 : 1;
        final del = prev[j] + 1;
        final ins = curr[j - 1] + 1;
        final sub = prev[j - 1] + cost;
        curr[j] = del < ins ? (del < sub ? del : sub) : (ins < sub ? ins : sub);
      }
      for (var j = 0; j <= b.length; j++) {
        prev[j] = curr[j];
      }
    }
    final maxLen = a.length > b.length ? a.length : b.length;
    return (1.0 - prev[b.length] / maxLen).clamp(0.0, 1.0);
  }

  /// Self-healing wrapper for dynamic app launches (retries via learned alias + listInstalledApps).
  Future<SelfHealResult> healOpenApp(String query) async {
    clearAbort();
    final original = query.trim();
    final learned = await _recallLearnedAlias(HealActionKind.openApp, original);
    var activeTarget = learned ?? original;
    var lastError = 'App not found';

    for (var attempt = 1; attempt <= maxAttempts; attempt++) {
      if (_abortRequested) {
        return const SelfHealResult(
          success: false,
          aborted: true,
          attempts: 0,
          output: 'ABORTED',
          strategyUsed: 'aborted',
          spokenMessage: 'Stopped.',
        );
      }

      if (attempt == 1) {
        _emitThought(learned != null
            ? 'Using learned app mapping "$activeTarget" for "$original".'
            : 'Trying to open "$activeTarget".');
      }

      final res = await phoneBrain.openAnyApp(activeTarget);
      if (res.startsWith('OPENED:')) {
        final label = res.substring('OPENED:'.length).split('|').first.trim();
        if (attempt > 1) {
          await _persistRecovery(
            kind: HealActionKind.openApp,
            originalTarget: original,
            resolvedTarget: label.isNotEmpty ? label : activeTarget,
            strategy: 'installed_apps_fuzzy_match',
          );
          debugPrint('SELF_HEAL_OK: action=openApp attempt=$attempt target="$label"');
        }
        return SelfHealResult(
          success: true,
          attempts: attempt,
          output: res,
          strategyUsed: attempt == 1 ? (learned != null ? 'learned_skill' : 'direct') : 'installed_apps_fuzzy_match',
          spokenMessage: 'Opening ${label.isNotEmpty ? label : activeTarget}.',
        );
      }

      lastError = res;
      debugPrint('SELF_HEAL_TRY: action=openApp attempt=$attempt error="$lastError"');

      if (attempt == 1) {
        _emitThought('Could not find "$activeTarget". Scanning installed apps with looser matching...');
        final matched = await _findBestAppMatch(original);
        if (matched != null) {
          activeTarget = matched.label;
          continue;
        }
      } else if (attempt == 2) {
        _emitThought('Waiting briefly and re-checking installed apps for "$original"...');
        if (!await _waitInterruptible(800)) {
          return SelfHealResult(
            success: false,
            aborted: true,
            attempts: attempt,
            output: 'ABORTED',
            strategyUsed: 'aborted',
            spokenMessage: 'Stopped.',
          );
        }
        final matched = await _findBestAppMatch(original);
        if (matched != null) {
          activeTarget = matched.packageName;
          continue;
        }
      }
    }

    final question = 'I could not find "$original" on your phone. Did you mean a different app name, or should I search the Play Store?';
    debugPrint('SELF_HEAL_FAIL: action=openApp target="$original" error="$lastError"');
    _emitThought('All $maxAttempts attempts failed for "$original". Asking user how to proceed.');
    return SelfHealResult(
      success: false,
      attempts: maxAttempts,
      output: lastError,
      strategyUsed: 'exhausted',
      spokenMessage: question,
      suggestedQuestion: question,
    );
  }

  /// Self-healing wrapper for Android Settings launches.
  Future<SelfHealResult> healOpenSetting(String query) async {
    clearAbort();
    final original = query.trim();
    final learned = await _recallLearnedAlias(HealActionKind.openSetting, original);
    final synonyms = _buildSynonymCandidates(learned ?? original);
    var lastError = 'Setting not resolved';

    for (var attempt = 1; attempt <= maxAttempts; attempt++) {
      if (_abortRequested) {
        return const SelfHealResult(
          success: false,
          aborted: true,
          attempts: 0,
          output: 'ABORTED',
          strategyUsed: 'aborted',
          spokenMessage: 'Stopped.',
        );
      }

      final candidate = attempt == 1
          ? (learned ?? original)
          : (attempt - 1 < synonyms.length ? synonyms[attempt - 1] : 'settings');
      if (attempt > 1) {
        _emitThought('Retrying setting launch using synonym "$candidate"...');
      }

      final res = await phoneBrain.openAnySetting(candidate);
      if (res.startsWith('OPENED:')) {
        if (attempt > 1) {
          await _persistRecovery(
            kind: HealActionKind.openSetting,
            originalTarget: original,
            resolvedTarget: candidate,
            strategy: 'setting_synonym_retry',
          );
          debugPrint('SELF_HEAL_OK: action=openSetting attempt=$attempt target="$candidate"');
        }
        return SelfHealResult(
          success: true,
          attempts: attempt,
          output: res,
          strategyUsed: attempt == 1 ? (learned != null ? 'learned_skill' : 'direct') : 'setting_synonym_retry',
          spokenMessage: 'Opening $original settings.',
        );
      }

      lastError = res;
      debugPrint('SELF_HEAL_TRY: action=openSetting attempt=$attempt error="$lastError"');
      if (!await _waitInterruptible(300)) {
        return SelfHealResult(
          success: false,
          aborted: true,
          attempts: attempt,
          output: 'ABORTED',
          strategyUsed: 'aborted',
          spokenMessage: 'Stopped.',
        );
      }
    }

    final question = 'I could not open "$original" settings directly. Should I open main Settings so we can search for it?';
    debugPrint('SELF_HEAL_FAIL: action=openSetting target="$original" error="$lastError"');
    return SelfHealResult(
      success: false,
      attempts: maxAttempts,
      output: lastError,
      strategyUsed: 'exhausted',
      spokenMessage: question,
      suggestedQuestion: question,
    );
  }

  /// Self-healing wrapper for Accessibility tapText: checks permission, waits 800ms for UI load,
  /// inspects snapshot, and fuzzy-matches visible button labels & synonyms.
  Future<SelfHealResult> healTapText(String query) async {
    clearAbort();
    final original = query.trim();

    final missingPerm = await _diagnoseMissingPermission(HealActionKind.tapText);
    if (missingPerm != null) {
      final name = _permissionHumanName(missingPerm);
      const q = 'Accessibility Service is turned off, so I cannot tap buttons yet. Should I open Accessibility Settings for you?';
      debugPrint('SELF_HEAL_FAIL: action=tapText missing_permission=$missingPerm');
      _emitThought('Missing permission: $name. Offering to open settings.');
      return SelfHealResult(
        success: false,
        attempts: 1,
        output: 'PERMISSION_MISSING:$missingPerm',
        strategyUsed: 'permission_check',
        spokenMessage: q,
        missingPermission: missingPerm,
        suggestedQuestion: q,
      );
    }

    final learned = await _recallLearnedAlias(HealActionKind.tapText, original);
    final candidates = _buildSynonymCandidates(learned ?? original);
    var activeLabel = learned ?? original;

    for (var attempt = 1; attempt <= maxAttempts; attempt++) {
      if (_abortRequested) {
        return const SelfHealResult(
          success: false,
          aborted: true,
          attempts: 0,
          output: 'ABORTED',
          strategyUsed: 'aborted',
          spokenMessage: 'Stopped.',
        );
      }

      final tapped = await phoneBrain.tapText(activeLabel);
      if (tapped) {
        if (attempt > 1) {
          await _persistRecovery(
            kind: HealActionKind.tapText,
            originalTarget: original,
            resolvedTarget: activeLabel,
            strategy: 'snapshot_fuzzy_synonym',
          );
          debugPrint('SELF_HEAL_OK: action=tapText attempt=$attempt label="$activeLabel"');
        }
        return SelfHealResult(
          success: true,
          attempts: attempt,
          output: 'TAPPED:$activeLabel',
          strategyUsed: attempt == 1 ? (learned != null ? 'learned_skill' : 'direct') : 'snapshot_fuzzy_synonym',
          spokenMessage: 'Tapped $activeLabel.',
        );
      }

      debugPrint('SELF_HEAL_TRY: action=tapText attempt=$attempt error="Element not found: $activeLabel"');

      if (attempt < maxAttempts) {
        _emitThought('Could not find "$activeLabel". Waiting 800ms and inspecting the screen...');
        if (!await _waitInterruptible(800)) {
          return SelfHealResult(
            success: false,
            aborted: true,
            attempts: attempt,
            output: 'ABORTED',
            strategyUsed: 'aborted',
            spokenMessage: 'Stopped.',
          );
        }
        final snap = await phoneBrain.getScreenSnapshot();
        final matched = _fuzzyMatchSnapshotLabel(snap, candidates);
        if (matched != null) {
          _emitThought('Found closest label "$matched" for "$original". Retrying tap...');
          activeLabel = matched;
        } else if (attempt == 2) {
          _emitThought('Label not visible yet. Scrolling down once to look for "$original"...');
          await phoneBrain.scroll('down');
          if (!await _waitInterruptible(450)) {
            return SelfHealResult(
              success: false,
              aborted: true,
              attempts: attempt,
              output: 'ABORTED',
              strategyUsed: 'aborted',
              spokenMessage: 'Stopped.',
            );
          }
          final afterScrollSnap = await phoneBrain.getScreenSnapshot();
          final afterMatch = _fuzzyMatchSnapshotLabel(afterScrollSnap, candidates);
          if (afterMatch != null) {
            activeLabel = afterMatch;
          }
        }
      }
    }

    final question = 'I could not find "$original" on this screen. Should I try scrolling down or search inside Settings?';
    debugPrint('SELF_HEAL_FAIL: action=tapText target="$original"');
    _emitThought('All $maxAttempts attempts failed to tap "$original". Asking user.');
    return SelfHealResult(
      success: false,
      attempts: maxAttempts,
      output: 'NOT_FOUND:$original',
      strategyUsed: 'exhausted',
      spokenMessage: question,
      suggestedQuestion: question,
    );
  }

  /// Self-healing wrapper for typing into the active editable field.
  Future<SelfHealResult> healTypeText(String text) async {
    clearAbort();
    final missingPerm = await _diagnoseMissingPermission(HealActionKind.typeText);
    if (missingPerm != null) {
      const q = 'Accessibility Service is turned off, so I cannot type yet. Should I open Accessibility Settings?';
      debugPrint('SELF_HEAL_FAIL: action=typeText missing_permission=$missingPerm');
      return SelfHealResult(
        success: false,
        attempts: 1,
        output: 'PERMISSION_MISSING:$missingPerm',
        strategyUsed: 'permission_check',
        spokenMessage: q,
        missingPermission: missingPerm,
        suggestedQuestion: q,
      );
    }

    for (var attempt = 1; attempt <= maxAttempts; attempt++) {
      if (_abortRequested) {
        return const SelfHealResult(
          success: false,
          aborted: true,
          attempts: 0,
          output: 'ABORTED',
          strategyUsed: 'aborted',
          spokenMessage: 'Stopped.',
        );
      }

      final typed = await phoneBrain.typeText(text);
      if (typed) {
        if (attempt > 1) {
          debugPrint('SELF_HEAL_OK: action=typeText attempt=$attempt');
        }
        return SelfHealResult(
          success: true,
          attempts: attempt,
          output: 'TYPED:$text',
          strategyUsed: attempt == 1 ? 'direct' : 'wait_and_focus_search',
          spokenMessage: 'Typed $text.',
        );
      }

      debugPrint('SELF_HEAL_TRY: action=typeText attempt=$attempt error="No editable input field found"');
      if (attempt < maxAttempts) {
        _emitThought('No input field focused. Waiting 800ms and checking for a Search button...');
        if (!await _waitInterruptible(800)) {
          return SelfHealResult(
            success: false,
            aborted: true,
            attempts: attempt,
            output: 'ABORTED',
            strategyUsed: 'aborted',
            spokenMessage: 'Stopped.',
          );
        }
        final snap = await phoneBrain.getScreenSnapshot();
        final searchNode = _fuzzyMatchSnapshotLabel(snap, const <String>['search', 'find', 'type a message', 'message']);
        if (searchNode != null) {
          await phoneBrain.tapText(searchNode);
          await _waitInterruptible(350);
        }
      }
    }

    const question = 'I could not find an active text box to type into. Should I tap Search first, or do you want to tap the field?';
    debugPrint('SELF_HEAL_FAIL: action=typeText');
    return const SelfHealResult(
      success: false,
      attempts: 3,
      output: 'NO_EDITABLE_FIELD',
      strategyUsed: 'exhausted',
      spokenMessage: question,
      suggestedQuestion: question,
    );
  }

  /// Generic self-healing wrapper for HybridCommandRouter.route() executions.
  Future<SelfHealResult> healRouteExecution({
    required String command,
    required Future<String> Function() execute,
    bool Function()? shouldSkipRetry,
  }) async {
    clearAbort();
    Object? lastError;

    for (var attempt = 1; attempt <= maxAttempts; attempt++) {
      if (_abortRequested) {
        return const SelfHealResult(
          success: false,
          aborted: true,
          attempts: 0,
          output: 'ABORTED',
          strategyUsed: 'aborted',
          spokenMessage: 'Stopped.',
        );
      }

      try {
        final reply = await execute();
        final lower = reply.toLowerCase();
        final looksFailed = lower.startsWith('could not find') ||
            lower.startsWith('could not open') ||
            lower.contains('no editable input field');
        final skipRetry = shouldSkipRetry?.call() ?? false;
        if (!looksFailed || skipRetry || attempt == maxAttempts) {
          if (attempt > 1 && !looksFailed) {
            debugPrint('SELF_HEAL_OK: action=routeCommand attempt=$attempt command="$command"');
            await _persistRecovery(
              kind: HealActionKind.routeCommand,
              originalTarget: command,
              resolvedTarget: command,
              strategy: 'delayed_retry',
            );
          }
          return SelfHealResult(
            success: !looksFailed,
            attempts: attempt,
            output: reply,
            strategyUsed: attempt == 1 ? 'direct' : 'delayed_retry',
            spokenMessage: reply,
            suggestedQuestion: looksFailed
                ? '$reply Should I try scrolling down or search inside Settings?'
                : null,
          );
        }

        lastError = reply;
        debugPrint('SELF_HEAL_TRY: action=routeCommand attempt=$attempt error="$reply"');
        _emitThought('Step returned "$reply". Waiting 800ms before retrying...');
        if (!await _waitInterruptible(800)) {
          return SelfHealResult(
            success: false,
            aborted: true,
            attempts: attempt,
            output: 'ABORTED',
            strategyUsed: 'aborted',
            spokenMessage: 'Stopped.',
          );
        }
      } catch (err) {
        lastError = err;
        debugPrint('SELF_HEAL_TRY: action=routeCommand attempt=$attempt error="$err"');
        _emitThought('Caught error: $err. Waiting 800ms before retrying...');
        if (!await _waitInterruptible(800)) {
          return SelfHealResult(
            success: false,
            aborted: true,
            attempts: attempt,
            output: 'ABORTED',
            strategyUsed: 'aborted',
            spokenMessage: 'Stopped.',
          );
        }
      }
    }

    final question = 'That command kept failing ($lastError). How would you like to proceed?';
    debugPrint('SELF_HEAL_FAIL: action=routeCommand command="$command" error="$lastError"');
    return SelfHealResult(
      success: false,
      attempts: maxAttempts,
      output: '$lastError',
      strategyUsed: 'exhausted',
      spokenMessage: question,
      suggestedQuestion: question,
    );
  }
}