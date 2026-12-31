import type { BlueprintFile } from '../engine/types';

export const COGNITIVE_BRAIN_FILES: BlueprintFile[] = [
  {
    id: 'p3-self-healer',
    path: 'lib/brain/self_healer.dart',
    phase: 3,
    language: 'dart',
    title: 'SelfHealer',
    summary:
      'Automatic diagnose -> retry -> adapt -> learn error recovery engine (max 3 attempts) wrapping local Android actions and persisting recovered mappings into SQLite phone_skills.',
    content: `import 'dart:convert';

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
    debugPrint('MIND_THOUGHT: "\$message"');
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
        .replaceAll(RegExp(r'[^a-z0-9\\s]+'), ' ')
        .replaceAll(RegExp(r'\\s+'), '_')
        .trim();
    return 'heal_\${kind.name}_\$cleaned';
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
      description: 'Self-healed \${kind.name} mapping: "\$originalTarget" -> "\$resolvedTarget" via \$strategy',
      stepsJson: stepsJson,
    );
    await JarvisDatabase.incrementPhoneSkillSuccess(key);
    debugPrint('SELF_HEAL_LEARNED: intent="\$key" resolved="\$resolvedTarget" strategy=\$strategy');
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
    final words = lower.split(RegExp(r'\\s+')).where((w) => w.length >= 3).toList();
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
            final candTokens = cand.split(RegExp(r'\\s+')).where((t) => t.isNotEmpty).toList();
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
        .replaceAllMapped(RegExp(r'([a-z0-9])([A-Z])'), (m) => '\${m.group(1)} \${m.group(2)}');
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

    final cleaned = query.toLowerCase().replaceAll(RegExp(r'[^a-z0-9\\s]+'), '').trim();
    final compact = cleaned.replaceAll(RegExp(r'\\s+'), '');
    final qTokens = cleaned.split(RegExp(r'\\s+')).where((t) => t.isNotEmpty).toList();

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
            ? 'Using learned app mapping "\$activeTarget" for "\$original".'
            : 'Trying to open "\$activeTarget".');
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
          debugPrint('SELF_HEAL_OK: action=openApp attempt=\$attempt target="\$label"');
        }
        return SelfHealResult(
          success: true,
          attempts: attempt,
          output: res,
          strategyUsed: attempt == 1 ? (learned != null ? 'learned_skill' : 'direct') : 'installed_apps_fuzzy_match',
          spokenMessage: 'Opening \${label.isNotEmpty ? label : activeTarget}.',
        );
      }

      lastError = res;
      debugPrint('SELF_HEAL_TRY: action=openApp attempt=\$attempt error="\$lastError"');

      if (attempt == 1) {
        _emitThought('Could not find "\$activeTarget". Scanning installed apps with looser matching...');
        final matched = await _findBestAppMatch(original);
        if (matched != null) {
          activeTarget = matched.label;
          continue;
        }
      } else if (attempt == 2) {
        _emitThought('Waiting briefly and re-checking installed apps for "\$original"...');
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

    final question = 'I could not find "\$original" on your phone. Did you mean a different app name, or should I search the Play Store?';
    debugPrint('SELF_HEAL_FAIL: action=openApp target="\$original" error="\$lastError"');
    _emitThought('All \$maxAttempts attempts failed for "\$original". Asking user how to proceed.');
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
        _emitThought('Retrying setting launch using synonym "\$candidate"...');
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
          debugPrint('SELF_HEAL_OK: action=openSetting attempt=\$attempt target="\$candidate"');
        }
        return SelfHealResult(
          success: true,
          attempts: attempt,
          output: res,
          strategyUsed: attempt == 1 ? (learned != null ? 'learned_skill' : 'direct') : 'setting_synonym_retry',
          spokenMessage: 'Opening \$original settings.',
        );
      }

      lastError = res;
      debugPrint('SELF_HEAL_TRY: action=openSetting attempt=\$attempt error="\$lastError"');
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

    final question = 'I could not open "\$original" settings directly. Should I open main Settings so we can search for it?';
    debugPrint('SELF_HEAL_FAIL: action=openSetting target="\$original" error="\$lastError"');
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
      debugPrint('SELF_HEAL_FAIL: action=tapText missing_permission=\$missingPerm');
      _emitThought('Missing permission: \$name. Offering to open settings.');
      return SelfHealResult(
        success: false,
        attempts: 1,
        output: 'PERMISSION_MISSING:\$missingPerm',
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
          debugPrint('SELF_HEAL_OK: action=tapText attempt=\$attempt label="\$activeLabel"');
        }
        return SelfHealResult(
          success: true,
          attempts: attempt,
          output: 'TAPPED:\$activeLabel',
          strategyUsed: attempt == 1 ? (learned != null ? 'learned_skill' : 'direct') : 'snapshot_fuzzy_synonym',
          spokenMessage: 'Tapped \$activeLabel.',
        );
      }

      debugPrint('SELF_HEAL_TRY: action=tapText attempt=\$attempt error="Element not found: \$activeLabel"');

      if (attempt < maxAttempts) {
        _emitThought('Could not find "\$activeLabel". Waiting 800ms and inspecting the screen...');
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
          _emitThought('Found closest label "\$matched" for "\$original". Retrying tap...');
          activeLabel = matched;
        } else if (attempt == 2) {
          _emitThought('Label not visible yet. Scrolling down once to look for "\$original"...');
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

    final question = 'I could not find "\$original" on this screen. Should I try scrolling down or search inside Settings?';
    debugPrint('SELF_HEAL_FAIL: action=tapText target="\$original"');
    _emitThought('All \$maxAttempts attempts failed to tap "\$original". Asking user.');
    return SelfHealResult(
      success: false,
      attempts: maxAttempts,
      output: 'NOT_FOUND:\$original',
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
      debugPrint('SELF_HEAL_FAIL: action=typeText missing_permission=\$missingPerm');
      return SelfHealResult(
        success: false,
        attempts: 1,
        output: 'PERMISSION_MISSING:\$missingPerm',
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
          debugPrint('SELF_HEAL_OK: action=typeText attempt=\$attempt');
        }
        return SelfHealResult(
          success: true,
          attempts: attempt,
          output: 'TYPED:\$text',
          strategyUsed: attempt == 1 ? 'direct' : 'wait_and_focus_search',
          spokenMessage: 'Typed \$text.',
        );
      }

      debugPrint('SELF_HEAL_TRY: action=typeText attempt=\$attempt error="No editable input field found"');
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
            debugPrint('SELF_HEAL_OK: action=routeCommand attempt=\$attempt command="\$command"');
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
                ? '\$reply Should I try scrolling down or search inside Settings?'
                : null,
          );
        }

        lastError = reply;
        debugPrint('SELF_HEAL_TRY: action=routeCommand attempt=\$attempt error="\$reply"');
        _emitThought('Step returned "\$reply". Waiting 800ms before retrying...');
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
        debugPrint('SELF_HEAL_TRY: action=routeCommand attempt=\$attempt error="\$err"');
        _emitThought('Caught error: \$err. Waiting 800ms before retrying...');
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

    final question = 'That command kept failing (\$lastError). How would you like to proceed?';
    debugPrint('SELF_HEAL_FAIL: action=routeCommand command="\$command" error="\$lastError"');
    return SelfHealResult(
      success: false,
      attempts: maxAttempts,
      output: '\$lastError',
      strategyUsed: 'exhausted',
      spokenMessage: question,
      suggestedQuestion: question,
    );
  }
}`,
  },
  {
    id: 'p3-jarvis-mind',
    path: 'lib/brain/jarvis_mind.dart',
    phase: 3,
    language: 'dart',
    title: 'JarvisMind',
    summary:
      'Autonomous Cognitive Brain with foreground proactive heartbeat (15-min cooldown + quiet mode), internal monologue planning, clarifying slot-filler (_pendingIntent), SelfHealer integration, and global stop/cancel kill switch.',
    content: `import 'dart:async';

import 'package:flutter/foundation.dart';

import '../phone/phone_brain.dart';
import 'jarvis_database.dart';
import 'self_healer.dart';

enum PendingIntentType {
  alarm,
  message,
  open,
  turnOn,
  turnOff,
  healingFollowup,
}

class PendingIntent {
  final PendingIntentType type;
  final Map<String, String> slots;
  final String originalCommand;
  final String questionAsked;
  final DateTime createdAt;

  const PendingIntent({
    required this.type,
    required this.slots,
    required this.originalCommand,
    required this.questionAsked,
    required this.createdAt,
  });

  bool isExpired({Duration maxAge = const Duration(seconds: 90)}) {
    return DateTime.now().difference(createdAt) > maxAge;
  }
}

class MindTurnDecision {
  final bool handledDirectly;
  final bool needsClarification;
  final bool isKillSwitch;
  final bool isQuietToggle;
  final String spokenResponse;
  final String? rewrittenCommand;
  final String thought;

  const MindTurnDecision({
    required this.handledDirectly,
    required this.spokenResponse,
    required this.thought,
    this.needsClarification = false,
    this.isKillSwitch = false,
    this.isQuietToggle = false,
    this.rewrittenCommand,
  });
}

class _LearnedAnnouncement {
  final String topic;
  final String summary;

  const _LearnedAnnouncement({
    required this.topic,
    required this.summary,
  });
}

class JarvisMind extends ChangeNotifier {
  final PhoneBrain phoneBrain;
  final SelfHealer selfHealer;
  final Future<void> Function(String text)? onProactiveSpeak;
  final VoidCallback? onStopSpeech;
  final Duration heartbeatInterval;
  final Duration proactiveCooldown;

  Timer? _heartbeatTimer;
  bool _isForeground = true;
  bool _isEvaluating = false;
  bool _isThinking = false;
  bool _quietMode = false;
  bool _abortRequested = false;

  String _currentThought = '';
  String _lastThought = '';
  final List<String> _thoughtHistory = <String>[];
  DateTime? _lastProactiveAt;
  final Set<String> _warnedKeys = <String>{};
  final List<_LearnedAnnouncement> _newlyLearnedQueue = <_LearnedAnnouncement>[];
  PendingIntent? _pendingIntent;

  JarvisMind({
    required this.phoneBrain,
    required this.selfHealer,
    this.onProactiveSpeak,
    this.onStopSpeech,
    this.heartbeatInterval = const Duration(minutes: 3),
    this.proactiveCooldown = const Duration(minutes: 15),
  });

  bool get isThinking => _isThinking;
  bool get quietMode => _quietMode;
  bool get hasPendingQuestion => _pendingIntent != null && !_pendingIntent!.isExpired();
  String get currentThought => _currentThought;
  String get lastThought => _lastThought;
  List<String> get thoughtHistory => List<String>.unmodifiable(_thoughtHistory);
  PendingIntent? get pendingIntent => _pendingIntent;

  /// Starts the battery-friendly foreground heartbeat timer (every 2-5 minutes).
  void startHeartbeat() {
    _heartbeatTimer?.cancel();
    _heartbeatTimer = Timer.periodic(heartbeatInterval, (_) {
      unawaited(evaluateProactiveCheck());
    });
    recordThought('Cognitive heartbeat started (every \${heartbeatInterval.inMinutes}m).');
  }

  void stopHeartbeat() {
    _heartbeatTimer?.cancel();
    _heartbeatTimer = null;
  }

  void setForeground(bool foreground) {
    _isForeground = foreground;
    if (foreground) {
      unawaited(evaluateProactiveCheck());
    }
  }

  void setQuietMode(bool enabled) {
    _quietMode = enabled;
    recordThought(enabled ? 'Quiet mode enabled. Proactive comments paused.' : 'Quiet mode disabled.');
    notifyListeners();
  }

  void toggleQuietMode() {
    setQuietMode(!_quietMode);
  }

  /// Immediate kill switch: halts any active thought cycle, self-heal retry loop, pending question, or speech.
  void stopAll() {
    _abortRequested = true;
    _isThinking = false;
    _pendingIntent = null;
    selfHealer.requestAbort();
    phoneBrain.requestAbortToggle();
    onStopSpeech?.call();
    recordThought('Kill switch triggered. Halted active reasoning and retries.');
    notifyListeners();
  }

  void recordThought(String reason) {
    final trimmed = reason.trim();
    if (trimmed.isEmpty) return;
    _currentThought = trimmed;
    _lastThought = trimmed;
    _thoughtHistory.insert(0, trimmed);
    if (_thoughtHistory.length > 12) {
      _thoughtHistory.removeLast();
    }
    debugPrint('MIND_THOUGHT: "\$trimmed"');
    notifyListeners();
  }

  void setThinking(bool thinking, [String? thought]) {
    _isThinking = thinking;
    if (thought != null && thought.trim().isNotEmpty) {
      recordThought(thought);
    } else {
      notifyListeners();
    }
  }

  void clearLastThought() {
    _currentThought = '';
    _lastThought = '';
    notifyListeners();
  }

  /// Queues a freshly learned curiosity_queue answer so the next proactive tick can announce it.
  void notifyCuriosityLearned(String topic, String summary) {
    final cleanTopic = topic.trim();
    if (cleanTopic.isEmpty) return;
    _newlyLearnedQueue.add(
      _LearnedAnnouncement(
        topic: cleanTopic,
        summary: summary.trim(),
      ),
    );
    recordThought('Learned new fact about "\$cleanTopic" in background.');
  }

  /// Stores a follow-up question produced by SelfHealer when all retries fail.
  void registerHealingFollowup({
    required String originalCommand,
    required String question,
    String? missingPermission,
  }) {
    _pendingIntent = PendingIntent(
      type: PendingIntentType.healingFollowup,
      slots: <String, String>{
        if (missingPermission != null && missingPermission.isNotEmpty)
          'missingPermission': missingPermission,
      },
      originalCommand: originalCommand,
      questionAsked: question,
      createdAt: DateTime.now(),
    );
    notifyListeners();
  }

  bool _canSpeakProactively() {
    if (_quietMode || !_isForeground || _abortRequested) return false;
    final last = _lastProactiveAt;
    if (last != null && DateTime.now().difference(last) < proactiveCooldown) {
      return false;
    }
    return true;
  }

  Future<void> _speakProactive(String message, String reasonKey) async {
    final text = message.trim();
    if (text.isEmpty || !_canSpeakProactively()) return;
    _lastProactiveAt = DateTime.now();
    _warnedKeys.add(reasonKey);
    debugPrint('MIND_PROACTIVE: "\$text"');
    recordThought('Speaking proactively: \$text');
    final speaker = onProactiveSpeak;
    if (speaker != null) {
      await speaker(text);
    }
  }

  /// Periodic foreground check evaluating device battery, special permissions,
  /// curiosity queue progress, and saved user_memory routines.
  Future<void> evaluateProactiveCheck() async {
    if (!_isForeground || _isEvaluating) return;
    _isEvaluating = true;
    _abortRequested = false;

    try {
      // 1. Device state: low battery warning (< 20% while not charging)
      try {
        final battery = await phoneBrain.getBatteryStatus();
        if (_abortRequested) return;
        if (battery.level > 0 && battery.level < 20 && !battery.isCharging) {
          final bucket = 'low_battery_\${(battery.level ~/ 5) * 5}';
          if (!_warnedKeys.contains(bucket)) {
            recordThought('Battery is at \${battery.level}% and not charging.');
            await _speakProactive(
              'Heads up, your battery is down to \${battery.level} percent and not charging.',
              bucket,
            );
            return;
          }
        }
      } catch (err) {
        debugPrint('MIND_THOUGHT: "battery_check_error=\$err"');
      }

      // 2. Device state: missing Accessibility or Overlay permission
      try {
        final perms = await phoneBrain.getSpecialPermissionStatus();
        if (_abortRequested) return;
        if (perms['accessibility'] != true && !_warnedKeys.contains('missing_accessibility')) {
          recordThought('Accessibility Service is off — phone control actions are limited.');
          await _speakProactive(
            'Just a quick note, Accessibility Control is turned off, so I cannot tap buttons or toggle settings yet.',
            'missing_accessibility',
          );
          return;
        }
        if (perms['overlay'] != true && !_warnedKeys.contains('missing_overlay')) {
          recordThought('Display over other apps permission is off.');
          await _speakProactive(
            'Display over other apps is still off. Turn it on anytime from the permissions checklist if you want floating overlay support.',
            'missing_overlay',
          );
          return;
        }
      } catch (_) {}

      // 3. Curiosity queue: announce newly learned facts when internet returned
      if (_newlyLearnedQueue.isNotEmpty) {
        final item = _newlyLearnedQueue.removeAt(0);
        final key = 'learned_\${item.topic.toLowerCase()}';
        recordThought('Ready to share newly learned answer for "\${item.topic}".');
        final shortSummary = item.summary.length > 140
            ? '\${item.summary.substring(0, 140)}...'
            : item.summary;
        await _speakProactive(
          shortSummary.isNotEmpty
              ? 'By the way, I finished looking up \${item.topic}. \$shortSummary'
              : 'By the way, I finished learning about \${item.topic}. Ask me whenever you want.',
          key,
        );
        return;
      }

      try {
        final pending = await JarvisDatabase.getPendingCuriosity(limit: 5);
        if (pending.isNotEmpty) {
          recordThought('\${pending.length} curiosity question(s) queued waiting for internet.');
        }
      } catch (_) {}

      // 4. User context: routine / reminder hints from user_memory
      try {
        final memories = await JarvisDatabase.getAllUserMemories(limit: 12);
        final hour = DateTime.now().hour;
        final isMorning = hour >= 6 && hour < 11;
        final todayKey = '\${DateTime.now().year}-\${DateTime.now().month}-\${DateTime.now().day}';

        for (final row in memories) {
          final topic = (row['key_topic'] ?? '').toString().toLowerCase();
          final fact = (row['fact'] ?? '').toString().trim();
          final combined = '\$topic \$fact'.toLowerCase();
          final isMorningRoutine = isMorning &&
              (combined.contains('morning') || combined.contains('check-in') || combined.contains('routine'));
          final isReminder = combined.contains('remind') || combined.contains('daily') || combined.contains('every day');

          if (isMorningRoutine) {
            final key = 'routine_morning_\$todayKey';
            if (!_warnedKeys.contains(key)) {
              recordThought('Matched morning routine memory: "\$fact".');
              await _speakProactive(
                'Good morning. Quick reminder from your notes: \$fact.',
                key,
              );
              return;
            }
          } else if (isReminder) {
            final key = 'reminder_\${topic}_\$todayKey';
            if (!_warnedKeys.contains(key)) {
              recordThought('Surfacing saved reminder: "\$fact".');
              await _speakProactive(
                'Friendly reminder: \$fact.',
                key,
              );
              return;
            }
          }
        }
      } catch (_) {}
    } finally {
      _isEvaluating = false;
    }
  }

  /// Parses spoken time strings like "7:30 am", "7 am", "18:15", or "6 thirty pm".
  ({int hour, int minute})? parseSpokenTime(String raw) {
    final norm = raw.toLowerCase().trim();
    final colonMatch = RegExp(r'\\b(\\d{1,2}):(\\d{2})\\s*(am|pm)?\\b').firstMatch(norm);
    if (colonMatch != null) {
      var h = int.tryParse(colonMatch.group(1)!) ?? -1;
      final m = int.tryParse(colonMatch.group(2)!) ?? -1;
      final mer = colonMatch.group(3);
      if (h < 0 || h > 23 || m < 0 || m > 59) return null;
      if (mer == 'pm' && h < 12) h += 12;
      if (mer == 'am' && h == 12) h = 0;
      return (hour: h, minute: m);
    }
    final simpleMatch = RegExp(r'\\b(\\d{1,2})\\s*(am|pm)\\b').firstMatch(norm);
    if (simpleMatch != null) {
      var h = int.tryParse(simpleMatch.group(1)!) ?? -1;
      final mer = simpleMatch.group(2);
      if (h < 1 || h > 12) return null;
      if (mer == 'pm' && h < 12) h += 12;
      if (mer == 'am' && h == 12) h = 0;
      return (hour: h, minute: 0);
    }
    return null;
  }

  String _clean(String raw) {
    return raw
        .trim()
        .toLowerCase()
        .replaceAll(RegExp(r"['’\`]+"), '')
        .replaceAll(RegExp(r'[.!?,;:]+'), ' ')
        .replaceAll(RegExp(r'\\s+'), ' ')
        .trim();
  }

  /// Plans before acting: handles kill switch, quiet mode, pending slot-filling follow-ups,
  /// and incomplete command detection. Returns a decision ready for main.dart / router.
  Future<MindTurnDecision> evaluateTurn(String rawInput) async {
    _abortRequested = false;
    final norm = _clean(rawInput);

    // 0. Kill switch & quiet mode toggles
    if (norm == 'stop' || norm == 'cancel' || norm == 'abort' || norm == 'never mind' || norm == 'stop now') {
      stopAll();
      return const MindTurnDecision(
        handledDirectly: true,
        isKillSwitch: true,
        spokenResponse: 'Stopped.',
        thought: 'User issued kill switch.',
      );
    }

    if (RegExp(r'\\b(quiet mode|stop talking|be quiet|silence proactive|mute proactive)\\b').hasMatch(norm)) {
      setQuietMode(true);
      onStopSpeech?.call();
      return const MindTurnDecision(
        handledDirectly: true,
        isQuietToggle: true,
        spokenResponse: 'Quiet mode is on. I will stay silent unless you ask me something.',
        thought: 'Quiet mode activated by user.',
      );
    }

    if (RegExp(r'\\b(exit quiet mode|resume talking|speak up again|proactive mode on)\\b').hasMatch(norm)) {
      setQuietMode(false);
      return const MindTurnDecision(
        handledDirectly: true,
        isQuietToggle: true,
        spokenResponse: 'Quiet mode is off. I will keep you updated when needed.',
        thought: 'Quiet mode disabled by user.',
      );
    }

    // 1. Resolve active pending clarifying question first
    final pending = _pendingIntent;
    if (pending != null) {
      if (pending.isExpired()) {
        _pendingIntent = null;
      } else {
        final resolved = await _resolvePendingIntent(pending, rawInput, norm);
        if (resolved != null) return resolved;
      }
    }

    // 2. Complete alarm command check -> execute immediately via Android AlarmClock
    if (RegExp(r'\\b(set|create|add)\\s+(an\\s+)?alarm\\b').hasMatch(norm)) {
      final parsedTime = parseSpokenTime(norm);
      if (parsedTime != null) {
        recordThought('Alarm time detected (\${parsedTime.hour}:\${parsedTime.minute.toString().padLeft(2, "0")}). Scheduling directly.');
        final ok = await phoneBrain.setAlarm(
          hour: parsedTime.hour,
          minute: parsedTime.minute,
          label: 'JARVIS Alarm',
        );
        final h12 = parsedTime.hour % 12 == 0 ? 12 : parsedTime.hour % 12;
        final minStr = parsedTime.minute.toString().padLeft(2, '0');
        final suffix = parsedTime.hour >= 12 ? 'PM' : 'AM';
        return MindTurnDecision(
          handledDirectly: true,
          spokenResponse: ok
              ? 'Alarm set for \$h12:\$minStr \$suffix.'
              : 'I could not open the Clock app to set that alarm.',
          thought: 'Executed Android AlarmClock intent.',
        );
      }

      const question = 'What time should I set the alarm for?';
      _pendingIntent = PendingIntent(
        type: PendingIntentType.alarm,
        slots: <String, String>{},
        originalCommand: rawInput,
        questionAsked: question,
        createdAt: DateTime.now(),
      );
      recordThought('Command "set an alarm" is missing the time slot. Asking user.');
      return const MindTurnDecision(
        handledDirectly: true,
        needsClarification: true,
        spokenResponse: question,
        thought: 'Missing time slot for alarm; asking clarifying question.',
      );
    }

    // 3. Incomplete "send a message" check
    if (RegExp(r'^send\\s+(a\\s+)?(message|text|whatsapp|dm)(\\s+to\\s+([a-z0-9\\s]+))?$').hasMatch(norm)) {
      final toMatch = RegExp(r'\\bto\\s+([a-z0-9]+(?:\\s+[a-z0-9]+)?)').firstMatch(norm);
      final recipient = toMatch?.group(1)?.trim() ?? '';
      if (recipient.isEmpty) {
        const question = 'Who do you want to message, and what should I say?';
        _pendingIntent = PendingIntent(
          type: PendingIntentType.message,
          slots: <String, String>{},
          originalCommand: rawInput,
          questionAsked: question,
          createdAt: DateTime.now(),
        );
        recordThought('Command "send a message" is missing recipient and message text.');
        return const MindTurnDecision(
          handledDirectly: true,
          needsClarification: true,
          spokenResponse: question,
          thought: 'Missing recipient and body slots for message.',
        );
      } else {
        final question = 'What should I say to \$recipient?';
        _pendingIntent = PendingIntent(
          type: PendingIntentType.message,
          slots: <String, String>{'recipient': recipient},
          originalCommand: rawInput,
          questionAsked: question,
          createdAt: DateTime.now(),
        );
        recordThought('Message recipient is "\$recipient", missing message body.');
        return MindTurnDecision(
          handledDirectly: true,
          needsClarification: true,
          spokenResponse: question,
          thought: 'Missing message body slot for "\$recipient".',
        );
      }
    }

    // 4. Unclear "open" / "launch" / "turn on" / "turn off" targets
    if (RegExp(r'^(open|launch|start)(\\s+(it|that|this|the\\s+app|app|something))?$').hasMatch(norm)) {
      const question = 'Which app or setting did you mean?';
      _pendingIntent = PendingIntent(
        type: PendingIntentType.open,
        slots: <String, String>{},
        originalCommand: rawInput,
        questionAsked: question,
        createdAt: DateTime.now(),
      );
      recordThought('Command "\$norm" has an unclear target. Asking user.');
      return const MindTurnDecision(
        handledDirectly: true,
        needsClarification: true,
        spokenResponse: question,
        thought: 'Missing target slot for open command.',
      );
    }

    if (RegExp(r'^(turn on|enable|switch on)(\\s+(it|that|this|the\\s+thing|something))?$').hasMatch(norm)) {
      const question = 'Which app or setting did you want me to turn on?';
      _pendingIntent = PendingIntent(
        type: PendingIntentType.turnOn,
        slots: <String, String>{},
        originalCommand: rawInput,
        questionAsked: question,
        createdAt: DateTime.now(),
      );
      recordThought('Command "\$norm" is missing target to turn on.');
      return const MindTurnDecision(
        handledDirectly: true,
        needsClarification: true,
        spokenResponse: question,
        thought: 'Missing target slot for turn on command.',
      );
    }

    if (RegExp(r'^(turn off|disable|switch off)(\\s+(it|that|this|the\\s+thing|something))?$').hasMatch(norm)) {
      const question = 'Which app or setting did you want me to turn off?';
      _pendingIntent = PendingIntent(
        type: PendingIntentType.turnOff,
        slots: <String, String>{},
        originalCommand: rawInput,
        questionAsked: question,
        createdAt: DateTime.now(),
      );
      recordThought('Command "\$norm" is missing target to turn off.');
      return const MindTurnDecision(
        handledDirectly: true,
        needsClarification: true,
        spokenResponse: question,
        thought: 'Missing target slot for turn off command.',
      );
    }

    // 5. Internal planning monologue before normal execution
    recordThought('Planning response for: "\$rawInput"');
    return const MindTurnDecision(
      handledDirectly: false,
      spokenResponse: '',
      thought: 'Command is complete; proceeding to Local-First Smart Router.',
    );
  }

  Future<MindTurnDecision?> _resolvePendingIntent(
    PendingIntent pending,
    String rawAnswer,
    String norm,
  ) async {
    if (norm == 'no' || norm == 'nope' || norm == 'skip') {
      _pendingIntent = null;
      recordThought('User declined pending action "\${pending.type.name}".');
      return const MindTurnDecision(
        handledDirectly: true,
        spokenResponse: 'Okay, skipped.',
        thought: 'Cancelled pending clarification.',
      );
    }

    switch (pending.type) {
      case PendingIntentType.alarm:
        final parsed = parseSpokenTime(norm);
        if (parsed == null) {
          recordThought('Could not parse time from "\$rawAnswer". Re-asking once.');
          return const MindTurnDecision(
            handledDirectly: true,
            needsClarification: true,
            spokenResponse: 'Please say a time like 7 AM or 6:30 PM.',
            thought: 'Time slot still unclear.',
          );
        }
        _pendingIntent = null;
        final ok = await phoneBrain.setAlarm(
          hour: parsed.hour,
          minute: parsed.minute,
          label: 'JARVIS Alarm',
        );
        final h12 = parsed.hour % 12 == 0 ? 12 : parsed.hour % 12;
        final minStr = parsed.minute.toString().padLeft(2, '0');
        final suffix = parsed.hour >= 12 ? 'PM' : 'AM';
        recordThought('Merged time slot into pending alarm intent -> \$h12:\$minStr \$suffix.');
        return MindTurnDecision(
          handledDirectly: true,
          spokenResponse: ok
              ? 'Alarm set for \$h12:\$minStr \$suffix.'
              : 'I could not open the Clock app to set that alarm.',
          thought: 'Executed pending alarm intent.',
        );

      case PendingIntentType.message:
        final existingRecipient = pending.slots['recipient'] ?? '';
        if (existingRecipient.isEmpty) {
          final sayingMatch = RegExp(r'^(.+?)\\s+(?:saying|that|message)\\s+(.+)$', caseSensitive: false).firstMatch(rawAnswer.trim());
          if (sayingMatch != null) {
            final to = sayingMatch.group(1)!.trim();
            final body = sayingMatch.group(2)!.trim();
            _pendingIntent = null;
            final merged = 'send a message to \$to saying \$body';
            recordThought('Merged recipient "\$to" and body into message intent.');
            return MindTurnDecision(
              handledDirectly: false,
              rewrittenCommand: merged,
              spokenResponse: '',
              thought: 'Forwarding completed message command to router.',
            );
          }
          final recipient = rawAnswer.trim();
          final question = 'What should I say to \$recipient?';
          _pendingIntent = PendingIntent(
            type: PendingIntentType.message,
            slots: <String, String>{'recipient': recipient},
            originalCommand: pending.originalCommand,
            questionAsked: question,
            createdAt: DateTime.now(),
          );
          recordThought('Captured message recipient "\$recipient". Asking for body.');
          return MindTurnDecision(
            handledDirectly: true,
            needsClarification: true,
            spokenResponse: question,
            thought: 'Captured recipient slot; asking for message text.',
          );
        }
        _pendingIntent = null;
        final merged = 'send a message to \$existingRecipient saying \${rawAnswer.trim()}';
        recordThought('Merged message body for "\$existingRecipient". Executing.');
        return MindTurnDecision(
          handledDirectly: false,
          rewrittenCommand: merged,
          spokenResponse: '',
          thought: 'Forwarding completed message command to router.',
        );

      case PendingIntentType.open:
        _pendingIntent = null;
        final merged = 'open \${rawAnswer.trim()}';
        recordThought('Merged target into pending open intent -> "\$merged".');
        return MindTurnDecision(
          handledDirectly: false,
          rewrittenCommand: merged,
          spokenResponse: '',
          thought: 'Executing completed open command.',
        );

      case PendingIntentType.turnOn:
        _pendingIntent = null;
        final merged = 'turn on \${rawAnswer.trim()}';
        recordThought('Merged target into pending turn_on intent -> "\$merged".');
        return MindTurnDecision(
          handledDirectly: false,
          rewrittenCommand: merged,
          spokenResponse: '',
          thought: 'Executing completed turn on command.',
        );

      case PendingIntentType.turnOff:
        _pendingIntent = null;
        final merged = 'turn off \${rawAnswer.trim()}';
        recordThought('Merged target into pending turn_off intent -> "\$merged".');
        return MindTurnDecision(
          handledDirectly: false,
          rewrittenCommand: merged,
          spokenResponse: '',
          thought: 'Executing completed turn off command.',
        );

      case PendingIntentType.healingFollowup:
        final missingPerm = pending.slots['missingPermission'];
        _pendingIntent = null;
        if (missingPerm == 'accessibility' && RegExp(r'\\b(yes|yeah|yep|open|sure|ok|okay)\\b').hasMatch(norm)) {
          await phoneBrain.openAccessibilitySettings();
          recordThought('User confirmed opening Accessibility Settings.');
          return const MindTurnDecision(
            handledDirectly: true,
            spokenResponse: 'Opening Accessibility Settings.',
            thought: 'Opened Accessibility Settings per user confirmation.',
          );
        }
        if (norm.contains('scroll')) {
          await phoneBrain.scroll('down');
          recordThought('User asked to scroll down after self-heal failure.');
          return const MindTurnDecision(
            handledDirectly: true,
            spokenResponse: 'Scrolling down.',
            thought: 'Executed follow-up scroll.',
          );
        }
        if (norm.contains('setting') || norm.contains('search')) {
          await phoneBrain.openAnySetting('settings');
          recordThought('User asked to open Settings after self-heal failure.');
          return const MindTurnDecision(
            handledDirectly: true,
            spokenResponse: 'Opening Settings.',
            thought: 'Opened main Settings screen.',
          );
        }
        return null;
    }
  }

  @override
  void dispose() {
    stopHeartbeat();
    super.dispose();
  }
}`,
  },
];
