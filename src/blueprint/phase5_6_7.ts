import type { BlueprintFile } from '../engine/types';

export const PHASE_5_6_7_FILES: BlueprintFile[] = [
  {
    id: 'p5-phone-brain',
    path: 'lib/phone/phone_brain.dart',
    phase: 5,
    language: 'dart',
    title: 'PhoneBrain',
    summary: 'MethodChannel("com.jarvis.app/system") wrapper for torch, volume, battery, global actions, fuzzy app launch, direct Settings Intents, screen snapshot reading, and atomic UI actions.',
    content: `import 'dart:convert';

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
        'NOT_FOUND:\$query';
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
        message: 'Could not open \$settingQuery settings.',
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
        message: 'Opened \$settingQuery settings, but could not find a matching toggle on screen.',
      );
    }

    final matchedLabel = (matched['label'] ?? labelCandidates.first).toString();
    final wasCheckable = matched['checkable'] == true;
    final wasChecked = matched['checked'] == true;
    if (wasCheckable && wasChecked == turnOn) {
      return ToggleSettingResult(
        success: true,
        message: '\$matchedLabel is already \${turnOn ? "on" : "off"}.',
      );
    }

    final tapped = await tapText(matchedLabel);
    if (!tapped) {
      return ToggleSettingResult(
        success: false,
        message: 'Found \$matchedLabel, but could not tap it.',
      );
    }

    if (!await _waitInterruptible(400)) {
      return ToggleSettingResult(
        success: false,
        aborted: true,
        message: 'Cancelled after tapping \$matchedLabel.',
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
            ? 'Turned \$matchedLabel \${turnOn ? "on" : "off"}.'
            : 'Tapped \$matchedLabel, but it appears \${isNowOn ? "on" : "off"}.',
      );
    }

    final changed = afterSnap != beforeSnap;
    return ToggleSettingResult(
      success: changed || tapped,
      message: changed
          ? 'Updated \$matchedLabel to \${turnOn ? "on" : "off"}.'
          : 'Tapped \$matchedLabel in \$settingQuery settings; please check the screen.',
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
          labels.add(label.length > 36 ? '\${label.substring(0, 36)}...' : label);
        }
        if (labels.length >= maxLabels) break;
      }
      final pkgPrefix = pkg.isNotEmpty ? 'app=\$pkg; ' : '';
      return '\$pkgPrefix\${labels.isEmpty ? "no labeled controls" : labels.join(", ")}';
    } catch (_) {
      return 'Snapshot unavailable.';
    }
  }
}`,
  },
  {
    id: 'p5-multi-cmd',
    path: 'lib/router/multi_command_executor.dart',
    phase: 5,
    language: 'dart',
    title: 'MultiCommandExecutor',
    summary: 'Splits multi-command sentences while protecting quoted text, waits for apps to load, pauses cleanly at confirmation gates, and handles stop/cancel all/skip.',
    content: `import 'package:flutter/foundation.dart';

import '../services/confirmation_gate.dart';
import 'hybrid_command_router.dart';

class MultiCommandExecutor {
  final HybridCommandRouter router;
  final ConfirmationGate gate;

  MultiCommandExecutor({
    required this.router,
    required this.gate,
  });

  List<String> splitCommands(String raw) {
    final cleaned = raw.trim().replaceFirst(
      RegExp(
        r'^(?:(?:hey|hi|ok|okay)\\s+)?(?:jarvis|jar\\s+vis|chavis|service)[\\s,!.:;-]*',
        caseSensitive: false,
      ),
      '',
    );
    final quoted = <String>[];
    final masked = cleaned.replaceAllMapped(
      RegExp(r'"([^"]*)"' '|' r"'([^']*)'"),
      (match) {
        final token = '__JARVIS_Q\${quoted.length}__';
        quoted.add(match.group(0) ?? '');
        return token;
      },
    );

    final parts = masked
        .split(RegExp(
          r'\\s*(?:;|\\band\\s+then\\b|\\bafter\\s+that\\b|\\bthen\\b|\\balso\\b|\\band\\b|,)\\s*',
          caseSensitive: false,
        ))
        .map((s) => s.trim())
        .where((s) => s.isNotEmpty)
        .toList();

    return parts.map((part) {
      return part.replaceAllMapped(
        RegExp(r'__JARVIS_Q(\\d+)__'),
        (m) => quoted[int.parse(m.group(1)!)],
      );
    }).toList();
  }

  Future<List<String>> executeTranscript(String transcript) async {
    if (gate.hasPending) {
      return _handlePendingGate(transcript);
    }

    final steps = splitCommands(transcript);
    debugPrint('MULTI_CMD_STEPS: \$steps');
    return _runStepQueue(steps);
  }

  Future<List<String>> _handlePendingGate(String reply) async {
    final decision = gate.classifyReply(reply);
    if (decision == GateDecision.unclear) {
      final pending = gate.pending!;
      debugPrint('MULTI_CMD_PAUSED: awaiting_reply=\${pending.label}');
      return <String>[
        'Please say yes, no, skip, or cancel all for: \${pending.label}.',
      ];
    }

    final action = gate.takePending()!;
    final replies = <String>[];

    if (decision == GateDecision.cancelAll) {
      debugPrint('MULTI_CMD_DONE: cancelled_all');
      return <String>['Cancelled all queued actions.'];
    } else if (decision == GateDecision.cancel) {
      replies.add('Cancelled \${action.label}.');
    } else if (decision == GateDecision.skip) {
      replies.add('Skipped \${action.label}.');
    } else if (decision == GateDecision.confirm) {
      final outcome = await action.execute();
      debugPrint('ACTION_EXECUTED: confirmed=\${action.label}');
      replies.add(outcome);
    }

    if (action.remainingSteps.isNotEmpty) {
      final rest = await _runStepQueue(action.remainingSteps);
      replies.addAll(rest);
    } else {
      debugPrint('MULTI_CMD_DONE: gate_completed');
    }
    return replies;
  }

  Future<List<String>> _runStepQueue(List<String> steps) async {
    final replies = <String>[];

    for (var i = 0; i < steps.length; i++) {
      final step = steps[i];
      debugPrint('MULTI_CMD_RUN: \${i + 1}/\${steps.length} "\$step"');

      final result = await router.routeStep(
        step,
        remainingSteps: steps.sublist(i + 1),
      );

      replies.add(result.spokenResponse);
      if (result.pausedForConfirmation) {
        debugPrint('MULTI_CMD_PAUSED: step=\${i + 1} remaining=\${steps.length - i - 1}');
        return replies;
      }

      if (result.waitDuration != null) {
        await Future<void>.delayed(result.waitDuration!);
      }
    }

    debugPrint('MULTI_CMD_DONE: completed=\${steps.length}');
    return replies;
  }
}`,
  },
  {
    id: 'p5-social-router',
    path: 'lib/router/social_brain_router.dart',
    phase: 5,
    language: 'dart',
    title: 'SocialBrainRouter',
    summary: 'Handles unread notification summaries, Accessibility app launching with waitForPackage, scrolling, and confirmation-gated drafting.',
    content: `import '../brain/jarvis_brain_engine.dart';
import '../services/confirmation_gate.dart';
import '../social/universal_app_bridge.dart';

class SocialRouteResult {
  final bool handled;
  final String response;
  final bool pausedForConfirmation;

  const SocialRouteResult({
    required this.handled,
    required this.response,
    this.pausedForConfirmation = false,
  });
}

class SocialBrainRouter {
  final JarvisBrainEngine brain;
  final UniversalAppBridge bridge;
  final ConfirmationGate gate;

  SocialBrainRouter({
    required this.brain,
    required this.bridge,
    required this.gate,
  });

  Future<SocialRouteResult> tryHandle(
    String normalized,
    String rawStep, {
    required List<String> remainingSteps,
  }) async {
    if (RegExp(r'\\b(unread|messages|notifications|inbox)\\b').hasMatch(normalized)) {
      final unread = await brain.readAndMarkUnreadSocial();
      if (unread.isEmpty) {
        return const SocialRouteResult(
          handled: true,
          response: 'You have no unread messages.',
        );
      }
      final summary = unread
          .map((m) => '\${m.sender} on \${m.appName} says "\${m.text}"')
          .join('. ');
      return SocialRouteResult(
        handled: true,
        response: 'You have \${unread.length} unread messages: \$summary.',
      );
    }

    if (RegExp(r'\\bscroll\\s+(down|up)\\b').hasMatch(normalized)) {
      final dir = normalized.contains('up') ? 'up' : 'down';
      final ok = await bridge.scrollScreen(direction: dir);
      return SocialRouteResult(
        handled: true,
        response: ok ? 'Scrolling \$dir.' : 'Enable Accessibility Service to scroll.',
      );
    }

    if (RegExp(r'^(send|reply|post|dm|message)\\b').hasMatch(normalized)) {
      final quotedMatch = RegExp(r'"([^"]*)"' '|' r"'([^']*)'").firstMatch(rawStep);
      final draft = quotedMatch?.group(1) ?? quotedMatch?.group(2) ?? rawStep;
      final prompt = gate.requestConfirmation(
        actionLabel: 'Send message "\$draft"',
        remainingSteps: remainingSteps,
        onConfirmed: () async {
          final typed = await bridge.typeText(draft);
          await brain.logAudit(
            actionName: 'socialBridge.typeText',
            routeTier: 'tier1',
            outcome: typed ? 'confirmed' : 'failed',
            detail: 'Drafted message via ACTION_SET_TEXT.',
          );
          return typed
              ? 'Message drafted. Tap Send or confirm send button.'
              : 'Could not find an editable message box.';
        },
      );
      return SocialRouteResult(
        handled: true,
        response: prompt,
        pausedForConfirmation: true,
      );
    }

    return const SocialRouteResult(handled: false, response: '');
  }
}`,
  },
  {
    id: 'p5-hybrid-router',
    path: 'lib/router/hybrid_command_router.dart',
    phase: 5,
    language: 'dart',
    title: 'HybridCommandRouter',
    summary: '3-tier router: Tier 1 instant offline OS/hardware/social actions, Tier 2 SQLite knowledge recall, Tier 3 WebLearner fallback.',
    content: `import 'package:flutter/foundation.dart';

import '../brain/autonomous_skill_brain.dart';
import '../brain/autonomous_web_learner.dart';
import '../brain/jarvis_brain_context.dart';
import '../brain/jarvis_brain_engine.dart';
import '../brain/jarvis_database.dart';
import '../brain/phone_playbook.dart';
import '../brain/self_healer.dart';
import '../phone/phone_brain.dart';
import '../services/confirmation_gate.dart';
import '../social/universal_app_bridge.dart';
import 'social_brain_router.dart';

enum SmartRouteTarget {
  localTask,
  geminiLiveInfo,
}

class SmartRouteResult {
  final SmartRouteTarget target;
  final StepRouteOutput? localOutput;
  final bool isInfoQuery;

  const SmartRouteResult({
    required this.target,
    this.localOutput,
    this.isInfoQuery = false,
  });
}

class StepRouteOutput {
  final String tier;
  final String spokenResponse;
  final bool pausedForConfirmation;
  final Duration? waitDuration;

  const StepRouteOutput({
    required this.tier,
    required this.spokenResponse,
    this.pausedForConfirmation = false,
    this.waitDuration,
  });
}

class HybridCommandRouter {
  final PhoneBrain phoneBrain;
  final JarvisBrainEngine brain;
  final AutonomousWebLearner webLearner;
  final AutonomousSkillBrain? skillBrain;
  final UniversalAppBridge socialBridge;
  final ConfirmationGate gate;
  final JarvisBrainContext brainContext;
  final PhonePlaybook phonePlaybook;
  final SelfHealer? selfHealer;
  final void Function(String originalCommand, String question, String? missingPermission)?
      onHealingFollowup;
  final Future<String> Function()? onStartSkydive;
  final Future<String> Function()? onStopSkydive;
  final Future<String> Function(String? requestedColor)? onCycleSkydiveColor;
  late final SocialBrainRouter _socialRouter;

  HybridCommandRouter({
    required this.phoneBrain,
    required this.brain,
    required this.webLearner,
    this.skillBrain,
    required this.socialBridge,
    required this.gate,
    JarvisBrainContext? brainContext,
    PhonePlaybook? phonePlaybook,
    this.selfHealer,
    this.onHealingFollowup,
    this.onStartSkydive,
    this.onStopSkydive,
    this.onCycleSkydiveColor,
  })  : brainContext = brainContext ?? const JarvisBrainContext(),
        phonePlaybook = phonePlaybook ?? const PhonePlaybook() {
    _socialRouter = SocialBrainRouter(
      brain: brain,
      bridge: socialBridge,
      gate: gate,
    );
  }

  /// Fast deterministic check: returns true for device commands, tasks, toggles, and offline memory.
  bool isLocalCommand(String norm) {
    if (norm.isEmpty) return false;
    final isInfoQuestion = RegExp(
      r'^(?:what is|whats a|who is|who invented|why is|why does|how does|how do|explain|define|tell me about)\\b',
    ).hasMatch(norm);
    if (isInfoQuestion &&
        !RegExp(r'\\b(time is it|current time|the date|todays date|date today|battery)\\b')
            .hasMatch(norm)) {
      return false;
    }

    if (norm == 'stop' || norm == 'cancel' || norm == 'abort' || norm == 'stop now') {
      return true;
    }
    if (RegExp(
      r'\\b(start skydive|skydive mode|watch my screen|share my screen|stop skydive|stop watching screen|stop watching|change overlay color|switch overlay color|next overlay color)\\b',
    ).hasMatch(norm) ||
        RegExp(r'\\boverlay color\\b').hasMatch(norm)) {
      return true;
    }
    if (brainContext.parseOfflineIntent(norm) != null) {
      return true;
    }
    if (RegExp(r'^(?:open|launch|start|tap|click|press|type|send|reply|message|dm|set\\s+(?:an\\s+)?alarm)\\b').hasMatch(norm)) {
      return true;
    }
    if (RegExp(
      r'^(?:turn on|turn off|enable|disable|switch on|switch off)\\s+(?:the\\s+)?(?:flashlight|torch|light|wi[\\s-]?fi|bluetooth|hotspot|tethering|mobile data|cellular|airplane mode|flight mode|dark mode|dark theme|brightness|battery saver|power saver|location|do not disturb|dnd|vibration|sound|volume|accessibility|phone control)\\b',
    ).hasMatch(norm)) {
      return true;
    }
    if (RegExp(
      r'\\b(volume up|volume down|louder|quieter|mute|unmute|silence|battery level|battery percent|how much battery|screenshot|lock screen|lock the phone|go home|go back|recent apps|recents|notifications|quick settings|scroll down|scroll up|scroll left|scroll right|swipe down|swipe up|swipe left|swipe right|enable accessibility|turn on accessibility|phone control settings|what time is it|current time|whats the date|todays date|what day is today|date today)\\b',
    ).hasMatch(norm)) {
      return true;
    }
    return false;
  }

  /// Local-First Smart Router: executes commands/tasks 100% locally (wrapped in SelfHealer)
  /// and routes info/chat to Gemini Live.
  Future<SmartRouteResult> classifyAndRoute(String rawCommand) async {
    final norm = normalize(rawCommand);
    if (isLocalCommand(norm)) {
      debugPrint('SMART_ROUTE: LOCAL_TASK -> "\$rawCommand"');
      final healer = selfHealer;
      StepRouteOutput lastOutput = const StepRouteOutput(tier: 'tier1', spokenResponse: 'Done.');
      if (healer != null) {
        final healed = await healer.healRouteExecution(
          command: rawCommand,
          execute: () async {
            lastOutput = await route(rawCommand);
            return lastOutput.spokenResponse;
          },
          shouldSkipRetry: () => lastOutput.tier == 'healed' || lastOutput.tier == 'skydive',
        );
        final finalOutput = StepRouteOutput(
          tier: lastOutput.tier,
          spokenResponse: healed.spokenMessage,
          pausedForConfirmation: lastOutput.pausedForConfirmation,
          waitDuration: lastOutput.waitDuration,
        );
        if (!healed.success && healed.suggestedQuestion != null && !healed.aborted) {
          onHealingFollowup?.call(rawCommand, healed.suggestedQuestion!, healed.missingPermission);
        }
        return SmartRouteResult(
          target: SmartRouteTarget.localTask,
          localOutput: finalOutput,
        );
      }
      final output = await route(rawCommand);
      return SmartRouteResult(
        target: SmartRouteTarget.localTask,
        localOutput: output,
      );
    }
    debugPrint('SMART_ROUTE: GEMINI_LIVE_INFO -> "\$rawCommand"');
    return const SmartRouteResult(
      target: SmartRouteTarget.geminiLiveInfo,
      isInfoQuery: true,
    );
  }

  String normalize(String raw) {
    var out = raw
        .trim()
        .toLowerCase()
        .replaceAll(RegExp(r"['’\`]+"), '')
        .replaceAll(RegExp(r'[.!?,;:]+'), ' ')
        .replaceAll(RegExp(r'\\s+'), ' ');

    final prefixes = <RegExp>[
      RegExp(r'^(hey|hi|ok|okay)\\s+jarvis\\s*'),
      RegExp(r'^jarvis\\s*'),
      RegExp(r'^(jar\\s+vis|chavis|service)\\s*'),
      RegExp(r'^(please|kindly)\\s+'),
      RegExp(r'^(can|could|would|will)\\s+you\\s+'),
    ];

    var changed = true;
    while (changed) {
      changed = false;
      for (final re in prefixes) {
        final next = out.replaceFirst(re, '').trim();
        if (next != out) {
          out = next;
          changed = true;
        }
      }
    }
    return out;
  }

  /// Convenience wrapper used by GeminiLiveBridge and direct callers.
  /// Resolves pending ConfirmationGate yes/no/cancel replies before delegating to routeStep.
  Future<StepRouteOutput> route(String rawCommand) async {
    if (gate.hasPending) {
      final decision = gate.classifyReply(rawCommand);
      if (decision == GateDecision.confirm) {
        final pending = gate.takePending()!;
        final result = await pending.execute();
        debugPrint('ACTION_EXECUTED: gate_confirmed=\${pending.label}');
        return StepRouteOutput(tier: 'gate', spokenResponse: result);
      }
      if (decision == GateDecision.cancel || decision == GateDecision.cancelAll) {
        final pending = gate.takePending()!;
        debugPrint('ACTION_EXECUTED: gate_cancelled=\${pending.label}');
        return StepRouteOutput(
          tier: 'gate',
          spokenResponse: 'Cancelled \${pending.label}.',
        );
      }
      if (decision == GateDecision.skip) {
        final pending = gate.takePending()!;
        return StepRouteOutput(
          tier: 'gate',
          spokenResponse: 'Skipped \${pending.label}.',
        );
      }
      final pending = gate.pending!;
      return StepRouteOutput(
        tier: 'gate',
        spokenResponse: 'Confirm: \${pending.label}. Say yes or no.',
        pausedForConfirmation: true,
      );
    }
    return routeStep(rawCommand);
  }

  Future<StepRouteOutput> routeStep(
    String rawStep, {
    List<String> remainingSteps = const <String>[],
  }) async {
    final norm = normalize(rawStep);

    // Tier 1: Destructive screen lock
    if (RegExp(r'\\block\\s+(the\\s+)?(screen|phone)\\b').hasMatch(norm)) {
      debugPrint('ROUTE: tier=gate action=lock_screen');
      final prompt = gate.requestConfirmation(
        actionLabel: 'Lock screen',
        remainingSteps: remainingSteps,
        onConfirmed: () async {
          await phoneBrain.globalAction('LOCK_SCREEN');
          return 'Screen locked.';
        },
      );
      return StepRouteOutput(
        tier: 'gate',
        spokenResponse: prompt,
        pausedForConfirmation: true,
      );
    }

    // Tier 1: Hardware torch
    if (RegExp(r'\\b(turn on|enable)\\s+(the\\s+)?(flashlight|torch|light)\\b').hasMatch(norm)) {
      debugPrint('ROUTE: tier=tier1 action=setTorch(true)');
      await phoneBrain.setTorch(true);
      debugPrint('ACTION_EXECUTED: setTorch(true)');
      return const StepRouteOutput(tier: 'tier1', spokenResponse: 'Flashlight turned on.');
    }
    if (RegExp(r'\\b(turn off|disable)\\s+(the\\s+)?(flashlight|torch|light)\\b').hasMatch(norm)) {
      debugPrint('ROUTE: tier=tier1 action=setTorch(false)');
      await phoneBrain.setTorch(false);
      debugPrint('ACTION_EXECUTED: setTorch(false)');
      return const StepRouteOutput(tier: 'tier1', spokenResponse: 'Flashlight turned off.');
    }

    // Tier 1: Volume & battery
    if (RegExp(r'\\bvolume\\s+up\\b|\\blouder\\b').hasMatch(norm)) {
      debugPrint('ROUTE: tier=tier1 action=adjustVolume(+1)');
      await phoneBrain.adjustVolume(1);
      debugPrint('ACTION_EXECUTED: adjustVolume(+1)');
      return const StepRouteOutput(tier: 'tier1', spokenResponse: 'Volume up.');
    }
    if (RegExp(r'\\b(mute|silence|volume zero)\\b').hasMatch(norm)) {
      debugPrint('ROUTE: tier=tier1 action=muteVolume');
      await phoneBrain.muteVolume();
      debugPrint('ACTION_EXECUTED: muteVolume()');
      return const StepRouteOutput(tier: 'tier1', spokenResponse: 'Volume muted.');
    }
    if (RegExp(r'\\bvolume\\s+down\\b|\\bquieter\\b').hasMatch(norm)) {
      debugPrint('ROUTE: tier=tier1 action=adjustVolume(-1)');
      await phoneBrain.adjustVolume(-1);
      debugPrint('ACTION_EXECUTED: adjustVolume(-1)');
      return const StepRouteOutput(tier: 'tier1', spokenResponse: 'Volume down.');
    }
    if (norm.contains('battery')) {
      debugPrint('ROUTE: tier=tier1 action=getBatteryLevel');
      final level = await phoneBrain.getBatteryLevel();
      debugPrint('ACTION_EXECUTED: getBatteryLevel=\$level');
      return StepRouteOutput(tier: 'tier1', spokenResponse: 'Battery is at \$level percent.');
    }

    // Tier 1: Local device time & today's date
    if (RegExp(r'\\b(whats\\s+(?:the\\s+)?(?:current\\s+)?time|what\\s+is\\s+(?:the\\s+)?(?:current\\s+)?time|time is it|tell me the time|current time|time now|what time)\\b').hasMatch(norm) || norm == 'time') {
      final now = DateTime.now();
      final hour12 = now.hour % 12 == 0 ? 12 : now.hour % 12;
      final minute = now.minute.toString().padLeft(2, '0');
      final suffix = now.hour >= 12 ? 'PM' : 'AM';
      debugPrint('ROUTE: tier=tier1 action=get_time');
      debugPrint('ACTION_EXECUTED: get_time()');
      return StepRouteOutput(tier: 'tier1', spokenResponse: 'It is \$hour12:\$minute \$suffix.');
    }
    if (RegExp(r'\\b(whats\\s+(?:todays\\s+|the\\s+|current\\s+)?(?:date|day)|what\\s+is\\s+(?:todays\\s+|the\\s+|current\\s+)?(?:date|day)|what\\s+(?:day|date)\\s+is\\s+it|todays\\s+date|today\\s+date|date today|day today|tell me the date|what day is today|current date|date is it)\\b').hasMatch(norm) || norm == 'date' || norm == 'today') {
      final now = DateTime.now();
      const weekdays = <String>['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
      const months = <String>['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
      final formatted = '\${weekdays[now.weekday - 1]}, \${months[now.month - 1]} \${now.day}, \${now.year}';
      debugPrint('ROUTE: tier=tier1 action=get_date');
      debugPrint('ACTION_EXECUTED: get_date()');
      return StepRouteOutput(tier: 'tier1', spokenResponse: 'Today is \$formatted.');
    }

    // Tier 1: Wait pacing for multi-commands
    final waitMatch = RegExp(r'\\bwait\\s+(\\d+)\\s*(?:second|seconds|sec|s)?\\b').firstMatch(norm);
    if (waitMatch != null) {
      final secs = int.tryParse(waitMatch.group(1)!) ?? 1;
      return StepRouteOutput(
        tier: 'tier1',
        spokenResponse: 'Waiting \$secs seconds.',
        waitDuration: Duration(seconds: secs.clamp(1, 10)),
      );
    }

    // Tier 1: Global actions
    if (norm.contains('go home') || norm == 'home') {
      await phoneBrain.globalAction('HOME');
      debugPrint('ACTION_EXECUTED: globalAction(HOME)');
      return const StepRouteOutput(tier: 'tier1', spokenResponse: 'Going home.');
    }
    if (norm.contains('go back') || norm == 'back') {
      await phoneBrain.globalAction('BACK');
      debugPrint('ACTION_EXECUTED: globalAction(BACK)');
      return const StepRouteOutput(tier: 'tier1', spokenResponse: 'Going back.');
    }
    if (norm.contains('screenshot')) {
      await phoneBrain.performGlobal('screenshot');
      debugPrint('ACTION_EXECUTED: performGlobal(screenshot)');
      return const StepRouteOutput(tier: 'tier1', spokenResponse: 'Screenshot captured.');
    }
    if (norm.contains('notification')) {
      await phoneBrain.performGlobal('notifications');
      debugPrint('ACTION_EXECUTED: performGlobal(notifications)');
      return const StepRouteOutput(tier: 'tier1', spokenResponse: 'Opening notifications.');
    }
    if (norm.contains('quick settings')) {
      await phoneBrain.performGlobal('quick_settings');
      debugPrint('ACTION_EXECUTED: performGlobal(quick_settings)');
      return const StepRouteOutput(tier: 'tier1', spokenResponse: 'Opening quick settings.');
    }
    if (norm.contains('recent apps') || norm == 'recents') {
      await phoneBrain.performGlobal('recents');
      debugPrint('ACTION_EXECUTED: performGlobal(recents)');
      return const StepRouteOutput(tier: 'tier1', spokenResponse: 'Opening recent apps.');
    }
    if (norm.contains('enable accessibility') ||
        norm.contains('turn on accessibility') ||
        norm.contains('phone control settings') ||
        norm.contains('turn on phone control')) {
      final opened = await phoneBrain.openAccessibilitySettings();
      debugPrint('ACTION_EXECUTED: openAccessibilitySettings()=\$opened');
      return StepRouteOutput(
        tier: 'tier1',
        spokenResponse: opened
            ? 'Opening Accessibility Settings. Turn on JARVIS Accessibility Control.'
            : 'Could not open Accessibility Settings.',
      );
    }

    // Tier 1: Voice kill switch to immediately abort pending toggles & active Skydive session
    if (norm == 'stop' || norm == 'cancel' || norm == 'abort' || norm == 'stop now') {
      phoneBrain.requestAbortToggle();
      if (onStopSkydive != null) {
        await onStopSkydive!();
      }
      debugPrint('ACTION_EXECUTED: abortToggle()');
      return const StepRouteOutput(tier: 'skydive', spokenResponse: 'Stopped.');
    }

    // Tier 1: JARVIS Skydive real-time screen control & overlay color customization
    if (RegExp(r'\\b(start skydive|skydive mode|watch my screen|share my screen)\\b').hasMatch(norm) ||
        norm == 'skydive') {
      if (onStartSkydive != null) {
        final msg = await onStartSkydive!();
        return StepRouteOutput(tier: 'skydive', spokenResponse: msg);
      }
    }
    if (RegExp(r'\\b(stop skydive|stop watching screen|stop watching)\\b').hasMatch(norm)) {
      if (onStopSkydive != null) {
        final msg = await onStopSkydive!();
        return StepRouteOutput(tier: 'skydive', spokenResponse: msg);
      }
    }
    if (RegExp(r'\\b(change overlay color|switch overlay color|next overlay color)\\b').hasMatch(norm) ||
        RegExp(r'\\boverlay color\\b').hasMatch(norm)) {
      if (onCycleSkydiveColor != null) {
        final msg = await onCycleSkydiveColor!(norm);
        return StepRouteOutput(tier: 'skydive', spokenResponse: msg);
      }
    }

    // Tier 1: Automatic multi-step settings toggle (100% offline: openAnySetting -> 600ms -> inspect -> tapText -> verify)
    final toggleMatch = RegExp(
      r'^(turn on|turn off|enable|disable|switch on|switch off)\\s+(?:the\\s+)?(.+)$',
    ).firstMatch(norm);
    if (toggleMatch != null) {
      final verb = toggleMatch.group(1)!;
      final turnOn = verb == 'turn on' || verb == 'enable' || verb == 'switch on';
      final rawTarget = toggleMatch.group(2)!.trim();
      final labelMap = <String, List<String>>{
        'dark mode': const <String>['dark theme', 'dark mode', 'night mode'],
        'dark theme': const <String>['dark theme', 'dark mode', 'night mode'],
        'hotspot': const <String>['mobile hotspot', 'wi-fi hotspot', 'hotspot', 'tethering'],
        'tethering': const <String>['mobile hotspot', 'wi-fi hotspot', 'tethering', 'hotspot'],
        'wi-fi': const <String>['wi-fi', 'wifi', 'use wi-fi'],
        'wifi': const <String>['wi-fi', 'wifi', 'use wi-fi'],
        'bluetooth': const <String>['bluetooth', 'use bluetooth'],
        'airplane mode': const <String>['airplane mode', 'flight mode'],
        'flight mode': const <String>['flight mode', 'airplane mode'],
        'mobile data': const <String>['mobile data', 'cellular data', 'data'],
        'battery saver': const <String>['battery saver', 'power saver', 'use battery saver'],
        'power saver': const <String>['power saver', 'battery saver'],
        'location': const <String>['use location', 'location', 'gps'],
        'do not disturb': const <String>['do not disturb', 'dnd'],
        'vibration': const <String>['vibrate', 'vibration'],
      };
      String? matchedKey;
      for (final entry in labelMap.entries) {
        if (rawTarget.contains(entry.key)) {
          matchedKey = entry.key;
          break;
        }
      }
      if (matchedKey != null) {
        debugPrint('ROUTE: tier=tier1 action=autoToggleSetting(\$matchedKey, on=\$turnOn)');
        final toggleResult = await phoneBrain.autoToggleSetting(
          settingQuery: matchedKey,
          labelCandidates: labelMap[matchedKey]!,
          turnOn: turnOn,
        );
        return StepRouteOutput(tier: 'tier1', spokenResponse: toggleResult.message);
      }
    }

    // Tier 1: Direct Android Settings Intents via dynamic openAnySetting (100% offline)
    final isExplicitSettingIntent = RegExp(
      r'^(?:open|show|go to|launch|set)\\s+',
    ).hasMatch(norm);
    final isExactSettingPhrase = RegExp(
      r'^(?:wi[\\s-]?fi|internet panel|internet|bluetooth|hotspot|tethering|mobile data|cellular|network|airplane mode|flight mode|display|brightness|dark mode|battery|power saver|storage|sound|volume|vibration|do not disturb|dnd|apps|permissions|privacy|accessibility|location|security|biometrics|date and time|date|time settings|language|developer options|notifications|about phone|settings)(?:\\s+settings)?$',
    ).hasMatch(norm);
    final settingMatch = isExplicitSettingIntent
        ? RegExp(
            r'\\b(wi[\\s-]?fi|internet panel|internet|bluetooth|hotspot|tethering|mobile data|cellular|network|airplane mode|flight mode|display|brightness|dark mode|battery saver|power saver|battery|storage|sound settings|sound|vibration|do not disturb|dnd|apps settings|app settings|permissions|privacy|accessibility|location|security|biometrics|date and time|language|developer options|notifications|about phone|settings)\\b',
          ).firstMatch(norm)
        : (isExactSettingPhrase ? RegExp(r'^(.+)$').firstMatch(norm) : null);
    if (settingMatch != null) {
      final settingQuery = settingMatch.group(1)!.trim();
      final healer = selfHealer;
      if (healer != null) {
        final healed = await healer.healOpenSetting(settingQuery);
        if (healed.success) {
          await JarvisDatabase.incrementPhoneSkillSuccess('open_\${settingQuery.replaceAll(' ', '_')}_settings');
        } else if (healed.suggestedQuestion != null && !healed.aborted) {
          onHealingFollowup?.call(rawStep, healed.suggestedQuestion!, healed.missingPermission);
        }
        debugPrint('ACTION_EXECUTED: healOpenSetting(\$settingQuery)=\${healed.output}');
        return StepRouteOutput(tier: 'healed', spokenResponse: healed.spokenMessage);
      }
      final openResult = await phoneBrain.openAnySetting(settingQuery);
      final opened = openResult.startsWith('OPENED:');
      if (opened) {
        await JarvisDatabase.incrementPhoneSkillSuccess('open_\${settingQuery.replaceAll(' ', '_')}_settings');
      }
      debugPrint('ACTION_EXECUTED: openAnySetting(\$settingQuery)=\$openResult');
      return StepRouteOutput(
        tier: 'tier1',
        spokenResponse: opened
            ? 'Opening \$settingQuery settings.'
            : 'Could not open \$settingQuery settings.',
      );
    }

    // Tier 1: Atomic UI controls (scroll / tap / type)
    if (norm == 'scroll down' || norm == 'swipe down') {
      await phoneBrain.scroll('down');
      return const StepRouteOutput(tier: 'tier1', spokenResponse: 'Scrolling down.');
    }
    if (norm == 'scroll up' || norm == 'swipe up') {
      await phoneBrain.scroll('up');
      return const StepRouteOutput(tier: 'tier1', spokenResponse: 'Scrolling up.');
    }
    if (norm == 'scroll left' || norm == 'swipe left') {
      await phoneBrain.scroll('left');
      return const StepRouteOutput(tier: 'tier1', spokenResponse: 'Swiping left.');
    }
    if (norm == 'scroll right' || norm == 'swipe right') {
      await phoneBrain.scroll('right');
      return const StepRouteOutput(tier: 'tier1', spokenResponse: 'Swiping right.');
    }
    final tapMatch = RegExp(r'^(?:tap|click|press)\\s+(.+)$').firstMatch(norm);
    if (tapMatch != null) {
      final label = tapMatch.group(1)!.trim();
      final healer = selfHealer;
      if (healer != null) {
        final healed = await healer.healTapText(label);
        if (!healed.success && healed.suggestedQuestion != null && !healed.aborted) {
          onHealingFollowup?.call(rawStep, healed.suggestedQuestion!, healed.missingPermission);
        }
        return StepRouteOutput(tier: 'healed', spokenResponse: healed.spokenMessage);
      }
      final tapped = await phoneBrain.tapText(label);
      return StepRouteOutput(
        tier: 'tier1',
        spokenResponse: tapped ? 'Tapped \$label.' : 'Could not find \$label on screen.',
      );
    }
    final typeMatch = RegExp(r'^type\\s+(.+)$').firstMatch(norm);
    if (typeMatch != null) {
      final text = typeMatch.group(1)!.trim();
      final healer = selfHealer;
      if (healer != null) {
        final healed = await healer.healTypeText(text);
        if (!healed.success && healed.suggestedQuestion != null && !healed.aborted) {
          onHealingFollowup?.call(rawStep, healed.suggestedQuestion!, healed.missingPermission);
        }
        return StepRouteOutput(tier: 'healed', spokenResponse: healed.spokenMessage);
      }
      final typed = await phoneBrain.typeText(text);
      return StepRouteOutput(
        tier: 'tier1',
        spokenResponse: typed ? 'Typed \$text.' : 'No editable input field found.',
      );
    }

    // Tier 1: Dynamic App Launching (zero hardcoded app lists — queries PackageManager)
    final openMatch = RegExp(r'^(?:open|launch|start)\\s+(.+)$').firstMatch(norm);
    if (openMatch != null) {
      final appQuery = openMatch
          .group(1)!
          .trim()
          .replaceFirst(RegExp(r'^(?:the|my)\\s+'), '')
          .replaceFirst(RegExp(r'\\s+app$'), '')
          .trim();
      debugPrint('ROUTE: tier=tier1 action=openAnyApp(\$appQuery)');
      final healer = selfHealer;
      if (healer != null) {
        final healed = await healer.healOpenApp(appQuery);
        if (healed.success && healed.output.startsWith('OPENED:')) {
          final payload = healed.output.substring('OPENED:'.length);
          final parts = payload.split('|');
          if (parts.length > 1 && parts[1].trim().isNotEmpty && parts[1].trim() != 'accessibility_drawer') {
            await socialBridge.waitForPackage(parts[1].trim(), timeoutMs: 4000);
          }
        } else if (!healed.success && healed.suggestedQuestion != null && !healed.aborted) {
          onHealingFollowup?.call(rawStep, healed.suggestedQuestion!, healed.missingPermission);
        }
        debugPrint('ACTION_EXECUTED: healOpenApp(\$appQuery)=\${healed.output}');
        return StepRouteOutput(tier: 'healed', spokenResponse: healed.spokenMessage);
      }
      final openResult = await phoneBrain.openAnyApp(appQuery);
      final launched = openResult.startsWith('OPENED:');
      var displayName = appQuery;
      if (launched) {
        final payload = openResult.substring('OPENED:'.length);
        final parts = payload.split('|');
        if (parts.isNotEmpty && parts.first.trim().isNotEmpty) {
          displayName = parts.first.trim();
        }
        if (parts.length > 1 && parts[1].trim().isNotEmpty) {
          await socialBridge.waitForPackage(parts[1].trim(), timeoutMs: 4000);
        }
      }
      debugPrint('ACTION_EXECUTED: openAnyApp(\$appQuery)=\$openResult');
      return StepRouteOutput(
        tier: 'tier1',
        spokenResponse: launched
            ? 'Opening \$displayName.'
            : 'Could not find \$appQuery on this device.',
      );
    }

    // Tier 1: Social & Accessibility bridge
    final social = await _socialRouter.tryHandle(
      norm,
      rawStep,
      remainingSteps: remainingSteps,
    );
    if (social.handled) {
      debugPrint('ROUTE: tier=tier1 action=social_router');
      return StepRouteOutput(
        tier: 'tier1',
        spokenResponse: social.response,
        pausedForConfirmation: social.pausedForConfirmation,
      );
    }

    // Layer 1 Offline Memory: "remember that ...", "forget ...", "what do you remember about ..."
    final memoryReply = await brainContext.tryHandleOfflineMemory(rawStep);
    if (memoryReply != null) {
      debugPrint('ROUTE: tier=memory action=offline_user_memory');
      await brain.logEpisode(
        transcript: rawStep,
        response: memoryReply,
        routeTier: 'memory',
      );
      return StepRouteOutput(tier: 'memory', spokenResponse: memoryReply);
    }

    // Tier 2 / Tier 3: Question-aware recall, live extraction, and "refresh <query>" cache bypass
    final skill = skillBrain;
    if (skill != null) {
      final answer = await skill.resolveOrLearn(rawStep);
      if (answer.text.isNotEmpty) {
        await brain.logEpisode(
          transcript: rawStep,
          response: answer.text,
          routeTier: answer.route,
        );
        return StepRouteOutput(tier: answer.route, spokenResponse: answer.text);
      }
    }

    // Fallback offline SQLite knowledge recall
    final cached = await brain.recallKnowledge(norm);
    if (cached != null) {
      debugPrint('ROUTE: tier=tier2 action=knowledge_recall hits=\${cached.hitCount}');
      await brain.logEpisode(
        transcript: rawStep,
        response: cached.preferredAnswer,
        routeTier: 'tier2',
      );
      return StepRouteOutput(tier: 'tier2', spokenResponse: cached.preferredAnswer);
    }

    // Tier 3: Autonomous WebLearner fallback (persists to SQLite or queues when offline)
    debugPrint('ROUTE: tier=tier3 action=web_learner');
    final learned = await webLearner.learnTopic(norm);
    await brain.logEpisode(
      transcript: rawStep,
      response: learned.summary,
      routeTier: 'tier3',
    );
    return StepRouteOutput(tier: 'tier3', spokenResponse: learned.summary);
  }
}`,
  },
  {
    id: 'p5-orb-ui',
    path: 'lib/ui/jarvis_orb_screen.dart',
    phase: 5,
    language: 'dart',
    title: 'JarvisOrbScreen',
    summary: 'Pure #131314 dark canvas, animated blue-purple-pink SweepGradient orb reactive to voice state & RMS amplitude, single-line status label, and a subtle top-right key icon button for saving an optional Gemini API key in Android Keystore.',
    content: `import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../brain/jarvis_mind.dart';
import '../voice/sherpa_jarvis_controller.dart';

class JarvisOrbScreen extends StatefulWidget {
  final SherpaJarvisController controller;
  final JarvisMind? mind;
  final String geminiKeySource;
  final String engineMode;
  final bool liveActive;
  final String liveStatusLabel;
  final bool skydiveActive;
  final String skydiveStatusLabel;
  final bool accessibilityEnabled;
  final Future<void> Function()? onOpenAccessibilitySettings;
  final Future<void> Function(BuildContext context)? onOpenPermissionsSheet;
  final Future<void> Function()? onToggleLive;
  final Future<void> Function()? onToggleSkydive;
  final Future<void> Function()? onCycleSkydiveColor;
  final Future<void> Function(String apiKey)? onSaveGeminiKey;
  final Future<void> Function()? onClearGeminiKey;

  const JarvisOrbScreen({
    super.key,
    required this.controller,
    this.mind,
    this.geminiKeySource = 'none',
    this.engineMode = 'LOCAL',
    this.liveActive = false,
    this.liveStatusLabel = '',
    this.skydiveActive = false,
    this.skydiveStatusLabel = '',
    this.accessibilityEnabled = false,
    this.onOpenAccessibilitySettings,
    this.onOpenPermissionsSheet,
    this.onToggleLive,
    this.onToggleSkydive,
    this.onCycleSkydiveColor,
    this.onSaveGeminiKey,
    this.onClearGeminiKey,
  });

  @override
  State<JarvisOrbScreen> createState() => _JarvisOrbScreenState();
}

class _JarvisOrbScreenState extends State<JarvisOrbScreen>
    with SingleTickerProviderStateMixin {
  late final AnimationController _rotation;
  bool _thoughtExpanded = false;

  @override
  void initState() {
    super.initState();
    _rotation = AnimationController(
      vsync: this,
      duration: const Duration(seconds: 6),
    )..repeat();
  }

  @override
  void dispose() {
    _rotation.dispose();
    super.dispose();
  }

  String get _keyStatusLabel {
    switch (widget.geminiKeySource) {
      case 'saved':
        return 'Using saved key from Android Keystore.';
      case 'build':
        return 'Using build-time key (--dart-define).';
      default:
        return 'Not set — using free web search fallback.';
    }
  }

  Future<void> _openGeminiKeySheet() async {
    final onSave = widget.onSaveGeminiKey;
    final onClear = widget.onClearGeminiKey;
    if (onSave == null || onClear == null) return;

    final textController = TextEditingController();
    var busy = false;

    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: const Color(0xFF1E1F20),
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (sheetContext) {
        return StatefulBuilder(
          builder: (context, setModalState) {
            return Padding(
              padding: EdgeInsets.only(
                left: 20,
                right: 20,
                top: 20,
                bottom: MediaQuery.of(context).viewInsets.bottom + 24,
              ),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: <Widget>[
                  const Text(
                    'Gemini API Key',
                    style: TextStyle(
                      color: Color(0xFFE3E3E3),
                      fontSize: 18,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  const SizedBox(height: 6),
                  Text(
                    _keyStatusLabel,
                    style: const TextStyle(
                      color: Color(0xFF9AA0A6),
                      fontSize: 13,
                    ),
                  ),
                  const SizedBox(height: 16),
                  TextField(
                    controller: textController,
                    obscureText: true,
                    enableSuggestions: false,
                    autocorrect: false,
                    style: const TextStyle(color: Color(0xFFE3E3E3)),
                    decoration: InputDecoration(
                      hintText: 'Paste AIza... key',
                      hintStyle: const TextStyle(color: Color(0xFF70757A)),
                      filled: true,
                      fillColor: const Color(0xFF131314),
                      border: OutlineInputBorder(
                        borderRadius: BorderRadius.circular(12),
                        borderSide: const BorderSide(color: Color(0xFF3C4043)),
                      ),
                      enabledBorder: OutlineInputBorder(
                        borderRadius: BorderRadius.circular(12),
                        borderSide: const BorderSide(color: Color(0xFF3C4043)),
                      ),
                    ),
                  ),
                  const SizedBox(height: 16),
                  Row(
                    children: <Widget>[
                      Expanded(
                        child: OutlinedButton(
                          onPressed: busy || widget.geminiKeySource != 'saved'
                              ? null
                              : () async {
                                  setModalState(() => busy = true);
                                  await onClear();
                                  if (sheetContext.mounted) {
                                    Navigator.of(sheetContext).pop();
                                  }
                                },
                          child: const Text('Clear saved'),
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: FilledButton(
                          onPressed: busy
                              ? null
                              : () async {
                                  final key = textController.text.trim();
                                  if (key.isEmpty) return;
                                  setModalState(() => busy = true);
                                  await onSave(key);
                                  if (sheetContext.mounted) {
                                    Navigator.of(sheetContext).pop();
                                  }
                                },
                          child: const Text('Save key'),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            );
          },
        );
      },
    );

    textController.dispose();
  }

  Future<void> _openAccessibilitySheet() async {
    final onOpen = widget.onOpenAccessibilitySettings;
    if (onOpen == null) return;

    await showModalBottomSheet<void>(
      context: context,
      backgroundColor: const Color(0xFF1E1F20),
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (sheetContext) {
        final active = widget.accessibilityEnabled;
        return Padding(
          padding: const EdgeInsets.fromLTRB(20, 20, 20, 28),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              Text(
                active ? 'Phone Control Active' : 'Enable Phone Control',
                style: const TextStyle(
                  color: Color(0xFFE3E3E3),
                  fontSize: 18,
                  fontWeight: FontWeight.w600,
                ),
              ),
              const SizedBox(height: 8),
              Text(
                active
                    ? 'JARVIS Accessibility Control is on. JARVIS can open apps, read screens, tap buttons, type text, and toggle Android settings.'
                    : 'Open Android Accessibility Settings and enable "JARVIS Accessibility Control" so JARVIS can control apps and system settings across your phone.',
                style: const TextStyle(
                  color: Color(0xFF9AA0A6),
                  fontSize: 13,
                  height: 1.4,
                ),
              ),
              const SizedBox(height: 18),
              FilledButton(
                onPressed: () async {
                  Navigator.of(sheetContext).pop();
                  await onOpen();
                },
                child: Text(
                  active ? 'Manage Accessibility Settings' : 'Open Accessibility Settings',
                ),
              ),
            ],
          ),
        );
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFF131314),
      body: SafeArea(
        child: AnimatedBuilder(
          animation: Listenable.merge(<Listenable>[
            _rotation,
            widget.controller,
            if (widget.mind != null) widget.mind!,
          ]),
          builder: (context, _) {
            final state = widget.controller.state;
            final rms = widget.controller.rms;
            final baseSize = switch (state) {
              JarvisVoiceState.wakeIdle => 156.0,
              JarvisVoiceState.commandCapture => 176.0,
              JarvisVoiceState.localTranscribe => 164.0,
              JarvisVoiceState.speakingLocked => 182.0,
            };
            final pulse = (rms * 42.0) + math.sin(_rotation.value * 2 * math.pi) * 6.0;
            final orbSize = (baseSize + pulse).clamp(140.0, 238.0);

            final hasKey = widget.geminiKeySource != 'none';
            final canEditKey =
                widget.onSaveGeminiKey != null && widget.onClearGeminiKey != null;

            return Stack(
              children: <Widget>[
                Center(
                  child: Column(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: <Widget>[
                      GestureDetector(
                        onTap: (!widget.controller.isInitialized &&
                                widget.onOpenPermissionsSheet != null)
                            ? () => widget.onOpenPermissionsSheet!(context)
                            : null,
                        onLongPress: canEditKey ? _openGeminiKeySheet : null,
                        child: SizedBox(
                          width: 260,
                          height: 260,
                          child: Center(
                            child: Container(
                              width: orbSize,
                              height: orbSize,
                              decoration: BoxDecoration(
                                shape: BoxShape.circle,
                                gradient: SweepGradient(
                                  transform: GradientRotation(_rotation.value * 2 * math.pi),
                                  colors: const <Color>[
                                    Color(0xFF4285F4),
                                    Color(0xFF7B61FF),
                                    Color(0xFFE066A6),
                                    Color(0xFF4285F4),
                                  ],
                                ),
                                boxShadow: <BoxShadow>[
                                  BoxShadow(
                                    color: const Color(0xFF7B61FF).withValues(alpha: 0.42),
                                    blurRadius: 56 + (rms * 40),
                                    spreadRadius: 6 + (rms * 14),
                                  ),
                                  BoxShadow(
                                    color: const Color(0xFF4285F4).withValues(alpha: 0.28),
                                    blurRadius: 84,
                                    spreadRadius: 2,
                                  ),
                                ],
                              ),
                            ),
                          ),
                        ),
                      ),
                      const SizedBox(height: 28),
                      Text(
                        widget.liveActive && widget.liveStatusLabel.isNotEmpty
                            ? widget.liveStatusLabel
                            : widget.controller.statusLabel,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                          color: Color(0xFFE3E3E3),
                          fontSize: 16,
                          fontWeight: FontWeight.w500,
                          letterSpacing: 0.2,
                        ),
                      ),
                      const SizedBox(height: 12),
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 3),
                        decoration: BoxDecoration(
                          borderRadius: BorderRadius.circular(999),
                          border: Border.all(
                            color: widget.engineMode == 'LIVE'
                                ? const Color(0xFF8AB4F8).withValues(alpha: 0.55)
                                : const Color(0xFF81C995).withValues(alpha: 0.45),
                          ),
                          color: widget.engineMode == 'LIVE'
                              ? const Color(0xFF8AB4F8).withValues(alpha: 0.12)
                              : const Color(0xFF81C995).withValues(alpha: 0.10),
                        ),
                        child: Text(
                          widget.engineMode == 'LIVE' ? 'LIVE' : 'LOCAL',
                          style: TextStyle(
                            color: widget.engineMode == 'LIVE'
                                ? const Color(0xFF8AB4F8)
                                : const Color(0xFF81C995),
                            fontSize: 10,
                            fontWeight: FontWeight.w600,
                            letterSpacing: 1.4,
                          ),
                        ),
                      ),
                      if (widget.mind != null &&
                          (widget.mind!.isThinking || widget.mind!.lastThought.isNotEmpty)) ...<Widget>[
                        const SizedBox(height: 14),
                        GestureDetector(
                          onTap: () => setState(() => _thoughtExpanded = !_thoughtExpanded),
                          child: AnimatedContainer(
                            duration: const Duration(milliseconds: 220),
                            constraints: const BoxConstraints(maxWidth: 300),
                            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
                            decoration: BoxDecoration(
                              borderRadius: BorderRadius.circular(_thoughtExpanded ? 14 : 999),
                              color: const Color(0xFF1E1F20),
                              border: Border.all(
                                color: widget.mind!.isThinking
                                    ? const Color(0xFF8AB4F8).withValues(alpha: 0.45)
                                    : const Color(0xFF3C4043),
                              ),
                            ),
                            child: Column(
                              mainAxisSize: MainAxisSize.min,
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: <Widget>[
                                Row(
                                  mainAxisSize: MainAxisSize.min,
                                  children: <Widget>[
                                    Icon(
                                      widget.mind!.isThinking
                                          ? Icons.psychology_rounded
                                          : Icons.lightbulb_outline_rounded,
                                      size: 13,
                                      color: widget.mind!.isThinking
                                          ? const Color(0xFF8AB4F8)
                                          : const Color(0xFF9AA0A6),
                                    ),
                                    const SizedBox(width: 6),
                                    Flexible(
                                      child: Text(
                                        widget.mind!.isThinking
                                            ? 'Thinking...'
                                            : widget.mind!.lastThought,
                                        maxLines: _thoughtExpanded ? 3 : 1,
                                        overflow: TextOverflow.ellipsis,
                                        style: const TextStyle(
                                          color: Color(0xFFBDC1C6),
                                          fontSize: 11,
                                          fontWeight: FontWeight.w500,
                                        ),
                                      ),
                                    ),
                                    const SizedBox(width: 4),
                                    Icon(
                                      _thoughtExpanded
                                          ? Icons.expand_less_rounded
                                          : Icons.expand_more_rounded,
                                      size: 14,
                                      color: const Color(0xFF70757A),
                                    ),
                                  ],
                                ),
                                if (_thoughtExpanded) ...<Widget>[
                                  const SizedBox(height: 8),
                                  ...widget.mind!.thoughtHistory.take(4).map(
                                        (entry) => Padding(
                                          padding: const EdgeInsets.only(bottom: 4),
                                          child: Text(
                                            '• \$entry',
                                            maxLines: 2,
                                            overflow: TextOverflow.ellipsis,
                                            style: const TextStyle(
                                              color: Color(0xFF9AA0A6),
                                              fontSize: 10.5,
                                              height: 1.3,
                                            ),
                                          ),
                                        ),
                                      ),
                                  const SizedBox(height: 4),
                                  Row(
                                    mainAxisAlignment: MainAxisAlignment.end,
                                    children: <Widget>[
                                      TextButton.icon(
                                        style: TextButton.styleFrom(
                                          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                                          minimumSize: Size.zero,
                                          tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                                        ),
                                        onPressed: widget.mind!.toggleQuietMode,
                                        icon: Icon(
                                          widget.mind!.quietMode
                                              ? Icons.notifications_off_outlined
                                              : Icons.notifications_active_outlined,
                                          size: 13,
                                          color: const Color(0xFF9AA0A6),
                                        ),
                                        label: Text(
                                          widget.mind!.quietMode ? 'Quiet on' : 'Quiet',
                                          style: const TextStyle(fontSize: 10.5, color: Color(0xFF9AA0A6)),
                                        ),
                                      ),
                                      const SizedBox(width: 8),
                                      TextButton.icon(
                                        style: TextButton.styleFrom(
                                          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                                          minimumSize: Size.zero,
                                          tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                                        ),
                                        onPressed: widget.mind!.stopAll,
                                        icon: const Icon(
                                          Icons.stop_circle_outlined,
                                          size: 13,
                                          color: Color(0xFFF28B82),
                                        ),
                                        label: const Text(
                                          'Stop',
                                          style: TextStyle(fontSize: 10.5, color: Color(0xFFF28B82)),
                                        ),
                                      ),
                                    ],
                                  ),
                                ],
                              ],
                            ),
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
                if ((widget.onToggleLive != null && hasKey) || widget.onToggleSkydive != null)
                  Positioned(
                    top: 12,
                    left: 12,
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: <Widget>[
                        if (widget.onToggleLive != null && hasKey)
                          IconButton(
                            tooltip: widget.liveActive ? 'Switch to offline voice' : 'Start Gemini Live voice',
                            onPressed: widget.onToggleLive,
                            icon: Icon(
                              widget.liveActive ? Icons.graphic_eq_rounded : Icons.mic_none_rounded,
                              size: 22,
                              color: widget.liveActive
                                  ? const Color(0xFF8AB4F8)
                                  : const Color(0xFF9AA0A6),
                            ),
                          ),
                        if (widget.onToggleSkydive != null)
                          IconButton(
                            tooltip: widget.skydiveActive
                                ? 'Stop Skydive screen control'
                                : 'Start Skydive screen control',
                            onPressed: widget.onToggleSkydive,
                            icon: Icon(
                              widget.skydiveActive
                                  ? Icons.stop_screen_share_rounded
                                  : Icons.screen_share_rounded,
                              size: 22,
                              color: widget.skydiveActive
                                  ? const Color(0xFF4FC3F7)
                                  : const Color(0xFF9AA0A6),
                            ),
                          ),
                        if (widget.skydiveActive && widget.onCycleSkydiveColor != null)
                          IconButton(
                            tooltip: 'Change overlay color',
                            onPressed: widget.onCycleSkydiveColor,
                            icon: const Icon(
                              Icons.palette_outlined,
                              size: 20,
                              color: Color(0xFF4FC3F7),
                            ),
                          ),
                      ],
                    ),
                  ),
                if (canEditKey || widget.onOpenAccessibilitySettings != null)
                  Positioned(
                    top: 12,
                    right: 12,
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: <Widget>[
                        if (widget.onOpenPermissionsSheet != null ||
                            widget.onOpenAccessibilitySettings != null)
                          IconButton(
                            tooltip: widget.accessibilityEnabled
                                ? 'Permissions & phone control active'
                                : 'Open permissions checklist',
                            onPressed: () {
                              if (widget.onOpenPermissionsSheet != null) {
                                widget.onOpenPermissionsSheet!(context);
                              } else {
                                _openAccessibilitySheet();
                              }
                            },
                            icon: Icon(
                              Icons.accessibility_new_rounded,
                              size: 22,
                              color: widget.accessibilityEnabled
                                  ? const Color(0xFF81C995)
                                  : const Color(0xFF9AA0A6),
                            ),
                          ),
                        if (canEditKey)
                          IconButton(
                            tooltip: 'Gemini API key',
                            onPressed: _openGeminiKeySheet,
                            icon: Icon(
                              Icons.key_rounded,
                              size: 22,
                              color: hasKey
                                  ? const Color(0xFF8AB4F8)
                                  : const Color(0xFF9AA0A6),
                            ),
                          ),
                      ],
                    ),
                  ),
              ],
            );
          },
        ),
      ),
    );
  }
}`,
  },
  {
    id: 'p5-main',
    path: 'lib/main.dart',
    phase: 5,
    language: 'dart',
    title: 'main.dart',
    summary: 'Wires JarvisCoreBrain (Observe → Think → Act → Verify), JarvisResponseEngine, TtsPlaybackQueue, SherpaJarvisController, NotificationListener EventChannel, BrainScheduler, and zero-button JarvisOrbScreen.',
    content: `import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import 'brain/autonomous_skill_brain.dart';
import 'brain/autonomous_web_learner.dart';
import 'brain/brain_scheduler.dart';
import 'brain/gemini_live_bridge.dart';
import 'brain/gemini_web_brain.dart';
import 'brain/jarvis_brain_engine.dart';
import 'brain/jarvis_core_brain.dart';
import 'brain/jarvis_mind.dart';
import 'brain/phone_playbook.dart';
import 'brain/self_healer.dart';
import 'phone/phone_brain.dart';
import 'response/jarvis_response_engine.dart';
import 'router/hybrid_command_router.dart';
import 'services/confirmation_gate.dart';
import 'services/permissions_service.dart';
import 'skydive/skydive_controller.dart';
import 'social/universal_app_bridge.dart';
import 'ui/jarvis_orb_screen.dart';
import 'voice/sherpa_jarvis_controller.dart';

const String _geminiApiKey = String.fromEnvironment('GEMINI_API_KEY');

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  SystemChrome.setSystemUIOverlayStyle(
    const SystemUiOverlayStyle(
      statusBarColor: Color(0xFF131314),
      statusBarIconBrightness: Brightness.light,
      systemNavigationBarColor: Color(0xFF131314),
      systemNavigationBarIconBrightness: Brightness.light,
    ),
  );
  runApp(const JarvisApp());
}

class JarvisApp extends StatefulWidget {
  const JarvisApp({super.key});

  @override
  State<JarvisApp> createState() => _JarvisAppState();
}

class _JarvisAppState extends State<JarvisApp> with WidgetsBindingObserver {
  static const EventChannel _notifChannel =
      EventChannel('com.jarvis.app/notifications');

  final GlobalKey<NavigatorState> _navigatorKey = GlobalKey<NavigatorState>();

  late final JarvisBrainEngine _brain;
  late final JarvisResponseEngine _responseEngine;
  late final PhoneBrain _phoneBrain;
  late final PhonePlaybook _phonePlaybook;
  late final UniversalAppBridge _socialBridge;
  late final ConfirmationGate _gate;
  late final GeminiKeyStore _keyStore;
  late final GeminiWebBrain _geminiBrain;
  late final AutonomousSkillBrain _skillBrain;
  late final AutonomousWebLearner _webLearner;
  late final BrainScheduler _scheduler;
  late final SelfHealer _selfHealer;
  late final JarvisMind _mind;
  late final HybridCommandRouter _hybridRouter;
  late final JarvisCoreBrain _coreBrain;
  late final SherpaJarvisController _controller;
  late final GeminiLiveBridge _liveBridge;
  late final SkydiveController _skydive;
  late final PermissionsService _permissionsService;
  StreamSubscription<dynamic>? _notifSub;
  String _geminiKeySource = _geminiApiKey.trim().isNotEmpty ? 'build' : 'none';
  String _activeEngineMode = 'LOCAL';
  bool _accessibilityEnabled = false;
  bool _didRunPermissionOnboarding = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _brain = JarvisBrainEngine();
    _responseEngine = JarvisResponseEngine(brain: _brain, enableHaptics: true);
    _phoneBrain = PhoneBrain();
    _phonePlaybook = const PhonePlaybook();
    _socialBridge = UniversalAppBridge();
    _gate = ConfirmationGate();
    _keyStore = GeminiKeyStore();
    _geminiBrain = GeminiWebBrain(apiKey: _geminiApiKey);
    _skillBrain = AutonomousSkillBrain(
      brain: _brain,
      geminiBrain: _geminiBrain,
    );
    _webLearner = AutonomousWebLearner(brain: _brain);

    _selfHealer = SelfHealer(
      phoneBrain: _phoneBrain,
      onThought: (thought) => _mind.recordThought(thought),
    );
    _mind = JarvisMind(
      phoneBrain: _phoneBrain,
      selfHealer: _selfHealer,
      onProactiveSpeak: (text) async {
        if (_liveBridge.isRunning) {
          _liveBridge.sendText('Briefly speak this to the user verbatim: \$text');
          return;
        }
        await _controller.speakProactive(text);
      },
      onStopSpeech: () {
        _controller.stopSpeaking();
        if (_liveBridge.isRunning) {
          _liveBridge.interruptCurrentTurn();
        }
        if (_skydive.isActive) {
          unawaited(_skydive.stopSkydive(haltLiveTurn: false));
        }
      },
    );

    _scheduler = BrainScheduler(
      skillBrain: _skillBrain,
      onItemLearned: (topic, summary) => _mind.notifyCuriosityLearned(topic, summary),
    )..start();

    _hybridRouter = HybridCommandRouter(
      phoneBrain: _phoneBrain,
      brain: _brain,
      webLearner: _webLearner,
      skillBrain: _skillBrain,
      socialBridge: _socialBridge,
      gate: _gate,
      phonePlaybook: _phonePlaybook,
      selfHealer: _selfHealer,
      onHealingFollowup: (cmd, question, perm) => _mind.registerHealingFollowup(
        originalCommand: cmd,
        question: question,
        missingPermission: perm,
      ),
      onStartSkydive: () async {
        final started = await _skydive.startSkydive();
        return started
            ? 'Skydive is active. I can see your screen now.'
            : (_skydive.statusCaption.isNotEmpty
                ? _skydive.statusCaption
                : 'Could not start Skydive.');
      },
      onStopSkydive: () async {
        final wasActive = _skydive.isActive;
        await _skydive.stopSkydive(haltLiveTurn: true);
        return wasActive ? 'Skydive stopped.' : 'Stopped.';
      },
      onCycleSkydiveColor: (requestedColor) async {
        final label = await _skydive.cycleOverlayColor(requestedColor);
        return 'Overlay color switched to \$label.';
      },
    );

    _coreBrain = JarvisCoreBrain.create(
      phoneBrain: _phoneBrain,
      socialBridge: _socialBridge,
      brainEngine: _brain,
      webLearner: _webLearner,
      skillBrain: _skillBrain,
      gate: _gate,
      responseEngine: _responseEngine,
    );

    _permissionsService = PermissionsService(phoneBrain: _phoneBrain);
    _controller = SherpaJarvisController(
      responseEngine: _responseEngine,
      onTranscript: _handleLocalFirstUtterance,
      requestMicPermission: _permissionsService.requestMicrophonePermission,
    );
    _mind.startHeartbeat();

    // Real-time Gemini Live voice bridge that executes local Android tasks via HybridCommandRouter.
    // Automatically falls back to offline SherpaJarvisController when offline or toggled off.
    _liveBridge = GeminiLiveBridge(
      hybridRouter: _hybridRouter,
      phoneBrain: _phoneBrain,
      phonePlaybook: _phonePlaybook,
      gate: _gate,
      selfHealer: _selfHealer,
      apiKeyProvider: () => _geminiBrain.apiKey,
      onLocalSpeak: _controller.speakExternalConfirmation,
      onFallbackToOffline: () {
        if (_skydive.isActive) {
          unawaited(_skydive.stopSkydive(haltLiveTurn: false));
        }
        unawaited(_controller.resumeFromExternalLive());
        if (mounted) setState(() {});
      },
    )..addListener(() {
        if (mounted) setState(() {});
      });

    _skydive = SkydiveController(
      phoneBrain: _phoneBrain,
      selfHealer: _selfHealer,
      ensureLiveSession: () async {
        if (_geminiBrain.apiKey.trim().isEmpty) return false;
        if (_liveBridge.isRunning) return true;
        await _controller.pauseForExternalLive();
        final ok = await _liveBridge.start();
        if (ok) {
          if (mounted) setState(() => _activeEngineMode = 'LIVE');
          return true;
        }
        await _controller.resumeFromExternalLive();
        if (mounted) setState(() => _activeEngineMode = 'LOCAL');
        return false;
      },
      onForwardScreenFrame: (base64Jpeg) async {
        _liveBridge.sendScreenFrameBase64(base64Jpeg);
      },
      onInstantStop: () {
        _mind.stopAll();
        if (_liveBridge.isRunning) {
          _liveBridge.interruptCurrentTurn();
        }
        if (mounted) setState(() {});
      },
      onSpeakStatus: (message) async {
        if (_liveBridge.isRunning) {
          _liveBridge.sendText('Briefly speak this to the user verbatim: \$message');
        } else {
          await _controller.speakExternalConfirmation(message);
        }
      },
    )..addListener(() {
        if (mounted) setState(() {});
      });

    _liveBridge.onHighlightElement = (xNorm, yNorm, label) =>
        _skydive.drawHighlight(xNorm: xNorm, yNorm: yNorm, label: label);
    _liveBridge.onClearAnnotations = _skydive.clearHighlights;
    _liveBridge.onSkydiveCaption = (caption) => unawaited(_skydive.updateCaption(caption));
    _liveBridge.onStopRequested = () => unawaited(_skydive.stopSkydive(haltLiveTurn: true));

    _notifSub = _notifChannel.receiveBroadcastStream().listen((dynamic event) {
      if (event is Map<dynamic, dynamic>) {
        unawaited(
          _brain.upsertSocialNotification(
            appName: event['app'] as String? ?? 'App',
            packageName: event['package'] as String? ?? '',
            sender: event['sender'] as String? ?? 'Unknown',
            text: event['text'] as String? ?? '',
            timestamp: event['timestamp'] as String? ?? DateTime.now().toIso8601String(),
          ),
        );
      }
    });

    unawaited(_phonePlaybook.seedDefaults());
    unawaited(_refreshAccessibilityStatus());
    unawaited(_loadSavedGeminiKey());
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!_didRunPermissionOnboarding && mounted) {
        _didRunPermissionOnboarding = true;
        unawaited(_runStartupPermissionOnboarding());
      }
    });
  }

  Future<void> _runStartupPermissionOnboarding() async {
    // Allow Android Activity & Navigator to finish attaching before requesting permissions.
    await Future<void>.delayed(const Duration(milliseconds: 200));
    if (!mounted) return;

    await _permissionsService.requestAllStandardPermissions();
    if (!mounted) return;

    unawaited(_controller.initialize());

    final navContext = _navigatorKey.currentContext;
    if (navContext != null && navContext.mounted) {
      await _permissionsService.showChecklistIfAnyMissing(
        navContext,
        onPermissionsChanged: _onPermissionsUpdated,
      );
    }
  }

  Future<void> _onPermissionsUpdated() async {
    await _refreshAccessibilityStatus();
    if (!_controller.isInitialized) {
      await _controller.initialize();
    }
  }

  /// Local-First Smart Router entry point with JarvisMind planning, self-questioning,
  /// self-healing execution, and kill switch. Commands execute locally; info/chat goes to Live.
  Future<JarvisResponsePayload> _handleLocalFirstUtterance(
    String transcript, {
    void Function(JarvisStatusCue cue)? onCueChanged,
  }) async {
    _mind.setThinking(true, 'Evaluating: "\$transcript"');
    final decision = await _mind.evaluateTurn(transcript);
    if (decision.handledDirectly) {
      _mind.setThinking(false);
      if (mounted) setState(() => _activeEngineMode = 'LOCAL');
      final spoken = decision.spokenResponse.trim();
      return JarvisResponsePayload(
        spokenText: spoken,
        chunks: spoken.isEmpty ? const <String>[] : _responseEngine.chunkForFastTts(spoken),
        statusLabel: decision.needsClarification
            ? 'Waiting for details'
            : (decision.isKillSwitch ? 'Stopped' : 'Done locally'),
        route: 'jarvis_mind',
        outcome: decision.needsClarification
            ? JarvisResponseOutcome.confirmationRequired
            : JarvisResponseOutcome.executed,
        isDestructiveConfirm: decision.needsClarification,
        triggerHaptic: true,
      );
    }

    final effectiveTranscript = decision.rewrittenCommand ?? transcript;
    final result = await _hybridRouter.classifyAndRoute(effectiveTranscript);
    if (result.target == SmartRouteTarget.localTask && result.localOutput != null) {
      _mind.setThinking(false);
      if (mounted) setState(() => _activeEngineMode = 'LOCAL');
      final spoken = result.localOutput!.spokenResponse.trim().isNotEmpty
          ? result.localOutput!.spokenResponse.trim()
          : 'Done.';
      return JarvisResponsePayload(
        spokenText: spoken,
        chunks: _responseEngine.chunkForFastTts(spoken),
        statusLabel: 'Done locally',
        route: result.localOutput!.tier,
        outcome: result.localOutput!.pausedForConfirmation
            ? JarvisResponseOutcome.confirmationRequired
            : JarvisResponseOutcome.executed,
        isDestructiveConfirm: result.localOutput!.pausedForConfirmation,
        triggerHaptic: true,
      );
    }

    // Information / open conversation: switch to Gemini Live if online & key configured.
    if (_geminiBrain.apiKey.trim().isNotEmpty) {
      _mind.setThinking(false);
      if (mounted) setState(() => _activeEngineMode = 'LIVE');
      var liveReady = _liveBridge.isRunning;
      if (!liveReady) {
        await _controller.pauseForExternalLive();
        liveReady = await _liveBridge.start();
        if (!liveReady) {
          await _controller.resumeFromExternalLive();
        }
      }
      if (liveReady) {
        _liveBridge.sendText(effectiveTranscript);
        return const JarvisResponsePayload(
          spokenText: '',
          chunks: <String>[],
          statusLabel: 'Answering live...',
          route: 'gemini_live',
          outcome: JarvisResponseOutcome.answered,
        );
      }
    }

    // Offline fallback: local SQLite knowledge_base or curiosity_queue via JarvisCoreBrain.
    _mind.setThinking(false);
    if (mounted) setState(() => _activeEngineMode = 'LOCAL');
    return _coreBrain.handleUtterance(effectiveTranscript, onCueChanged: onCueChanged);
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    final isForeground = state == AppLifecycleState.resumed;
    _mind.setForeground(isForeground);
    if (isForeground) {
      unawaited(_refreshAccessibilityStatus());
      if (_didRunPermissionOnboarding && !_controller.isInitialized) {
        unawaited(_controller.initialize());
      }
    }
  }

  Future<void> _refreshAccessibilityStatus() async {
    final enabled = await _phoneBrain.isAccessibilityEnabled();
    if (mounted && enabled != _accessibilityEnabled) {
      setState(() => _accessibilityEnabled = enabled);
    }
  }

  Future<void> _openAccessibilitySettings() async {
    await _phoneBrain.openAccessibilitySettings();
  }

  Future<void> _openPermissionsSheet(BuildContext sheetContext) async {
    final targetContext = _navigatorKey.currentContext ?? sheetContext;
    await _permissionsService.showPermissionChecklistSheet(
      targetContext,
      onPermissionsChanged: _onPermissionsUpdated,
    );
    await _onPermissionsUpdated();
  }

  Future<void> _toggleLiveVoice() async {
    if (_liveBridge.isRunning) {
      if (_skydive.isActive) {
        await _skydive.stopSkydive(haltLiveTurn: false);
      }
      await _liveBridge.stop(notifyOfflineFallback: true);
      if (mounted) setState(() => _activeEngineMode = 'LOCAL');
      return;
    }
    await _controller.pauseForExternalLive();
    final started = await _liveBridge.start();
    if (!started) {
      await _controller.resumeFromExternalLive();
      if (mounted) setState(() => _activeEngineMode = 'LOCAL');
    } else if (mounted) {
      setState(() => _activeEngineMode = 'LIVE');
    }
  }

  Future<void> _toggleSkydive() async {
    await _skydive.toggleSkydive();
    if (mounted) setState(() {});
  }

  Future<void> _cycleSkydiveColor() async {
    await _skydive.cycleOverlayColor();
    if (mounted) setState(() {});
  }

  Future<void> _loadSavedGeminiKey() async {
    final saved = await _keyStore.loadKey();
    _geminiBrain.updateKey(saved);
    if (mounted) {
      setState(() => _geminiKeySource = _geminiBrain.keySource);
    }
  }

  Future<void> _saveGeminiKey(String apiKey) async {
    await _keyStore.saveKey(apiKey);
    _geminiBrain.updateKey(apiKey);
    if (mounted) {
      setState(() => _geminiKeySource = _geminiBrain.keySource);
    }
  }

  Future<void> _clearGeminiKey() async {
    await _keyStore.clearKey();
    _geminiBrain.updateKey(null);
    if (_skydive.isActive) {
      await _skydive.stopSkydive(haltLiveTurn: false);
    }
    if (_liveBridge.isRunning) {
      await _liveBridge.stop(notifyOfflineFallback: true);
    }
    if (mounted) {
      setState(() => _geminiKeySource = _geminiBrain.keySource);
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _notifSub?.cancel();
    _scheduler.stop();
    unawaited(_skydive.stopSkydive(haltLiveTurn: false));
    _skydive.dispose();
    _mind.dispose();
    _liveBridge.dispose();
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      navigatorKey: _navigatorKey,
      title: 'JARVIS',
      debugShowCheckedModeBanner: false,
      theme: ThemeData.dark().copyWith(
        scaffoldBackgroundColor: const Color(0xFF131314),
      ),
      home: JarvisOrbScreen(
        controller: _controller,
        mind: _mind,
        geminiKeySource: _geminiKeySource,
        engineMode: _activeEngineMode,
        liveActive: _liveBridge.isRunning,
        liveStatusLabel: _liveBridge.statusLabel,
        skydiveActive: _skydive.isActive,
        skydiveStatusLabel: _skydive.statusCaption,
        accessibilityEnabled: _accessibilityEnabled,
        onOpenAccessibilitySettings: _openAccessibilitySettings,
        onOpenPermissionsSheet: _openPermissionsSheet,
        onToggleLive: _toggleLiveVoice,
        onToggleSkydive: _toggleSkydive,
        onCycleSkydiveColor: _cycleSkydiveColor,
        onSaveGeminiKey: _saveGeminiKey,
        onClearGeminiKey: _clearGeminiKey,
      ),
    );
  }
}`,
  },
  {
    id: 'p5-permissions-service',
    path: 'lib/services/permissions_service.dart',
    phase: 5,
    language: 'dart',
    title: 'PermissionsService',
    summary:
      'All-in-one Android 11+ / Samsung Galaxy A16 permissions onboarding manager covering 6 standard runtime permissions and 4 special system-settings permissions with a Granted / Tap to Enable checklist sheet.',
    content: `import 'dart:async';

import 'package:flutter/material.dart';
import 'package:permission_handler/permission_handler.dart';

import '../phone/phone_brain.dart';

class PermissionChecklistItem {
  final String id;
  final String title;
  final String description;
  final bool granted;
  final bool isSpecial;

  const PermissionChecklistItem({
    required this.id,
    required this.title,
    required this.description,
    required this.granted,
    required this.isSpecial,
  });
}

class PermissionsService {
  final PhoneBrain phoneBrain;
  Future<void> _requestQueue = Future<void>.value();

  PermissionsService({
    required this.phoneBrain,
  });

  static const List<Permission> _standardPermissions = <Permission>[
    Permission.microphone,
    Permission.camera,
    Permission.bluetoothConnect,
    Permission.notification,
    Permission.contacts,
    Permission.phone,
  ];

  Future<T> _serialized<T>(Future<T> Function() action) {
    final completer = Completer<T>();
    _requestQueue = _requestQueue.then((_) async {
      try {
        completer.complete(await action());
      } catch (err, st) {
        completer.completeError(err, st);
      }
    });
    return completer.future;
  }

  Permission? _standardPermissionForId(String id) {
    switch (id) {
      case 'microphone':
        return Permission.microphone;
      case 'camera':
        return Permission.camera;
      case 'bluetoothConnect':
        return Permission.bluetoothConnect;
      case 'notification':
        return Permission.notification;
      case 'contacts':
        return Permission.contacts;
      case 'phone':
        return Permission.phone;
      default:
        return null;
    }
  }

  /// Requests microphone permission safely through the shared request queue.
  Future<bool> requestMicrophonePermission() {
    return _serialized<bool>(() async {
      if (await Permission.microphone.isGranted) {
        return true;
      }
      final status = await Permission.microphone.request();
      return status.isGranted;
    });
  }

  /// Requests all ungranted Android runtime permissions safely without overlapping calls.
  Future<void> requestAllStandardPermissions() {
    return _serialized<void>(() async {
      final toRequest = <Permission>[];
      for (final perm in _standardPermissions) {
        try {
          if (!await perm.isGranted) {
            toRequest.add(perm);
          }
        } catch (_) {}
      }
      if (toRequest.isEmpty) return;

      try {
        await toRequest.request();
      } catch (_) {
        // Fallback: prompt individually so one unsupported ROM permission never blocks Microphone.
        for (final perm in toRequest) {
          try {
            if (!await perm.isGranted) {
              await perm.request();
            }
          } catch (_) {}
        }
      }
    });
  }

  /// Checks both runtime and special Android permissions for the checklist UI.
  Future<List<PermissionChecklistItem>> checkAllPermissions() async {
    final special = await phoneBrain.getSpecialPermissionStatus();
    final mic = await Permission.microphone.isGranted;
    final cam = await Permission.camera.isGranted;
    final bt = await Permission.bluetoothConnect.isGranted;
    final notif = await Permission.notification.isGranted;
    final contacts = await Permission.contacts.isGranted;
    final phone = await Permission.phone.isGranted;

    return <PermissionChecklistItem>[
      PermissionChecklistItem(
        id: 'microphone',
        title: 'Microphone',
        description: 'Offline wake word, speech recognition, and Live Voice.',
        granted: mic,
        isSpecial: false,
      ),
      PermissionChecklistItem(
        id: 'accessibility',
        title: 'Accessibility Service',
        description: 'Tap, scroll, type, and read screen controls across apps.',
        granted: special['accessibility'] == true,
        isSpecial: true,
      ),
      PermissionChecklistItem(
        id: 'writeSettings',
        title: 'Modify System Settings',
        description: 'Adjust brightness and device sound settings directly.',
        granted: special['writeSettings'] == true,
        isSpecial: true,
      ),
      PermissionChecklistItem(
        id: 'overlay',
        title: 'Display Over Other Apps',
        description: 'Show the floating JARVIS overlay while using other apps.',
        granted: special['overlay'] == true,
        isSpecial: true,
      ),
      PermissionChecklistItem(
        id: 'batteryOptimization',
        title: 'Ignore Battery Optimizations',
        description: 'Keep JARVIS awake reliably in the background.',
        granted: special['batteryOptimization'] == true,
        isSpecial: true,
      ),
      PermissionChecklistItem(
        id: 'camera',
        title: 'Camera & Flashlight',
        description: 'Toggle the rear torch and open camera tasks.',
        granted: cam,
        isSpecial: false,
      ),
      PermissionChecklistItem(
        id: 'bluetoothConnect',
        title: 'Bluetooth Devices',
        description: 'Control Bluetooth headset and accessory settings.',
        granted: bt,
        isSpecial: false,
      ),
      PermissionChecklistItem(
        id: 'notification',
        title: 'Notifications',
        description: 'Background status and reminder notifications.',
        granted: notif,
        isSpecial: false,
      ),
      PermissionChecklistItem(
        id: 'contacts',
        title: 'Contacts',
        description: 'Resolve contact names for calls and drafts.',
        granted: contacts,
        isSpecial: false,
      ),
      PermissionChecklistItem(
        id: 'phone',
        title: 'Phone Calls',
        description: 'Place hands-free phone calls when confirmed.',
        granted: phone,
        isSpecial: false,
      ),
    ];
  }

  /// Requests a standard runtime permission or opens the exact Android Settings screen for a special permission.
  Future<void> openPermissionSetting(String id) async {
    final standardPerm = _standardPermissionForId(id);
    if (standardPerm != null) {
      final status = await _serialized<PermissionStatus>(
        () => standardPerm.request(),
      );
      if (status.isPermanentlyDenied || status.isRestricted) {
        await openAppSettings();
      }
      return;
    }

    switch (id) {
      case 'accessibility':
        await phoneBrain.openAccessibilitySettings();
        return;
      case 'writeSettings':
        await phoneBrain.openWriteSettings();
        return;
      case 'overlay':
        await phoneBrain.openOverlaySettings();
        return;
      case 'batteryOptimization':
        await phoneBrain.requestIgnoreBatteryOptimizations();
        return;
      default:
        await openAppSettings();
        return;
    }
  }

  /// Opens the checklist sheet when any runtime or special permission is still missing.
  Future<void> showChecklistIfAnyMissing(
    BuildContext context, {
    Future<void> Function()? onPermissionsChanged,
  }) async {
    final items = await checkAllPermissions();
    final hasMissing = items.any((item) => !item.granted);
    if (hasMissing && context.mounted) {
      await showPermissionChecklistSheet(
        context,
        onPermissionsChanged: onPermissionsChanged,
      );
    }
  }

  /// Runs on first launch: prompts runtime permissions, then shows checklist if any permission is missing.
  Future<void> requestAllOnFirstLaunch(
    BuildContext context, {
    Future<void> Function()? onPermissionsChanged,
  }) async {
    await requestAllStandardPermissions();
    if (onPermissionsChanged != null) {
      await onPermissionsChanged();
    }
    if (!context.mounted) return;
    await showChecklistIfAnyMissing(
      context,
      onPermissionsChanged: onPermissionsChanged,
    );
  }

  /// Displays a clean Granted / Tap to Enable checklist bottom sheet that auto-refreshes on resume.
  Future<void> showPermissionChecklistSheet(
    BuildContext context, {
    Future<void> Function()? onPermissionsChanged,
  }) async {
    final initialItems = await checkAllPermissions();
    if (!context.mounted) return;

    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: const Color(0xFF1E1F20),
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (sheetContext) {
        return _PermissionChecklistSheet(
          service: this,
          initialItems: initialItems,
          onPermissionsChanged: onPermissionsChanged,
        );
      },
    );
  }
}

class _PermissionChecklistSheet extends StatefulWidget {
  final PermissionsService service;
  final List<PermissionChecklistItem> initialItems;
  final Future<void> Function()? onPermissionsChanged;

  const _PermissionChecklistSheet({
    required this.service,
    required this.initialItems,
    this.onPermissionsChanged,
  });

  @override
  State<_PermissionChecklistSheet> createState() =>
      _PermissionChecklistSheetState();
}

class _PermissionChecklistSheetState extends State<_PermissionChecklistSheet>
    with WidgetsBindingObserver {
  late List<PermissionChecklistItem> _items;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _items = widget.initialItems;
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      unawaited(_refresh());
    }
  }

  Future<void> _refresh() async {
    final next = await widget.service.checkAllPermissions();
    if (mounted) {
      setState(() => _items = next);
    }
    if (widget.onPermissionsChanged != null) {
      await widget.onPermissionsChanged!();
    }
  }

  @override
  Widget build(BuildContext context) {
    return SafeArea(
      child: ConstrainedBox(
        constraints: BoxConstraints(
          maxHeight: MediaQuery.of(context).size.height * 0.78,
        ),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(20, 18, 20, 18),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              Row(
                children: <Widget>[
                  const Expanded(
                    child: Text(
                      'Android Permissions',
                      style: TextStyle(
                        color: Color(0xFFE3E3E3),
                        fontSize: 18,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                  TextButton(
                    onPressed: () async {
                      await widget.service.requestAllStandardPermissions();
                      await _refresh();
                    },
                    child: const Text('Grant All'),
                  ),
                ],
              ),
              const SizedBox(height: 6),
              Flexible(
                child: ListView.separated(
                  shrinkWrap: true,
                  itemCount: _items.length,
                  separatorBuilder: (_, __) => const Divider(
                    color: Color(0xFF2D2E30),
                    height: 1,
                  ),
                  itemBuilder: (_, index) {
                    final item = _items[index];
                    return ListTile(
                      contentPadding: const EdgeInsets.symmetric(vertical: 4),
                      title: Text(
                        item.title,
                        style: const TextStyle(
                          color: Color(0xFFE3E3E3),
                          fontSize: 14,
                          fontWeight: FontWeight.w500,
                        ),
                      ),
                      subtitle: Text(
                        item.description,
                        style: const TextStyle(
                          color: Color(0xFF9AA0A6),
                          fontSize: 12,
                        ),
                      ),
                      trailing: TextButton(
                        onPressed: () async {
                          await widget.service.openPermissionSetting(item.id);
                          await Future<void>.delayed(
                            const Duration(milliseconds: 350),
                          );
                          await _refresh();
                        },
                        child: Text(
                          item.granted ? 'Granted' : 'Tap to Enable',
                          style: TextStyle(
                            color: item.granted
                                ? const Color(0xFF81C995)
                                : const Color(0xFF8AB4F8),
                            fontSize: 12,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                    );
                  },
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}`,
  },
  {
    id: 'p6-manifest',
    path: 'android/app/src/main/AndroidManifest.xml',
    phase: 6,
    language: 'xml',
    title: 'AndroidManifest.xml',
    summary: 'Declares microphone, camera, internet, query-all-packages, Accessibility Service, and Notification Listener Service.',
    content: `<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />
    <uses-permission android:name="android.permission.RECORD_AUDIO" />
    <uses-permission android:name="android.permission.CAMERA" />
    <uses-permission android:name="android.permission.BLUETOOTH_CONNECT" />
    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />
    <uses-permission android:name="android.permission.VIBRATE" />
    <uses-permission android:name="android.permission.WAKE_LOCK" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_MICROPHONE" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_MEDIA_PROJECTION" />
    <uses-permission android:name="android.permission.SYSTEM_ALERT_WINDOW" />
    <uses-permission android:name="android.permission.WRITE_SETTINGS" />
    <uses-permission android:name="android.permission.CALL_PHONE" />
    <uses-permission android:name="android.permission.READ_CONTACTS" />
    <uses-permission android:name="com.android.alarm.permission.SET_ALARM" />
    <uses-permission android:name="android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS" />
    <uses-permission android:name="android.permission.QUERY_ALL_PACKAGES" />

    <queries>
        <intent>
            <action android:name="android.intent.action.MAIN" />
            <category android:name="android.intent.category.LAUNCHER" />
        </intent>
    </queries>

    <application
        android:label="JARVIS"
        android:name="\${applicationName}"
        android:icon="@mipmap/ic_launcher"
        android:allowBackup="false">

        <activity
            android:name=".MainActivity"
            android:exported="true"
            android:launchMode="singleTop"
            android:theme="@style/LaunchTheme"
            android:configChanges="orientation|keyboardHidden|keyboard|screenSize|smallestScreenSize|locale|layoutDirection|fontScale|screenLayout|density|uiMode"
            android:hardwareAccelerated="true"
            android:windowSoftInputMode="adjustResize">
            <meta-data
                android:name="io.flutter.embedding.android.NormalTheme"
                android:resource="@style/NormalTheme" />
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>

        <service
            android:name=".JarvisAccessibilityService"
            android:exported="true"
            android:label="JARVIS Accessibility Control"
            android:permission="android.permission.BIND_ACCESSIBILITY_SERVICE">
            <intent-filter>
                <action android:name="android.accessibilityservice.AccessibilityService" />
            </intent-filter>
            <meta-data
                android:name="android.accessibilityservice"
                android:resource="@xml/accessibility_service_config" />
        </service>

        <service
            android:name=".JarvisNotificationListener"
            android:exported="true"
            android:label="JARVIS Notification Reader"
            android:permission="android.permission.BIND_NOTIFICATION_LISTENER_SERVICE">
            <intent-filter>
                <action android:name="android.service.notification.NotificationListenerService" />
            </intent-filter>
        </service>

        <service
            android:name=".SkydiveScreenService"
            android:exported="false"
            android:foregroundServiceType="mediaProjection" />

        <service
            android:name=".SkydiveOverlayService"
            android:exported="false" />

        <meta-data
            android:name="flutterEmbedding"
            android:value="2" />
    </application>
</manifest>`,
  },
  {
    id: 'p6-a11y-xml',
    path: 'android/app/src/main/res/xml/accessibility_service_config.xml',
    phase: 6,
    language: 'xml',
    title: 'accessibility_service_config.xml',
    summary: 'Grants window-content retrieval, gesture dispatch, and view click/scroll/text hooks safely across launcher apps.',
    content: `<?xml version="1.0" encoding="utf-8"?>
<accessibility-service xmlns:android="http://schemas.android.com/apk/res/android"
    android:accessibilityEventTypes="typeWindowStateChanged|typeWindowContentChanged"
    android:accessibilityFeedbackType="feedbackGeneric"
    android:accessibilityFlags="flagReportViewIds|flagRetrieveInteractiveWindows|flagIncludeNotImportantViews"
    android:canPerformGestures="true"
    android:canRetrieveWindowContent="true"
    android:notificationTimeout="100" />`,
  },
  {
    id: 'p6-main-activity',
    path: 'android/app/src/main/kotlin/com/jarvis/app/MainActivity.kt',
    phase: 6,
    language: 'kotlin',
    title: 'MainActivity.kt',
    summary: 'Registers com.jarvis.app/system, com.jarvis.app/notifications EventChannel, and SocialBridgePlugin.',
    content: `package com.jarvis.app

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraManager
import android.media.AudioManager
import android.media.projection.MediaProjectionManager
import android.net.Uri
import android.os.BatteryManager
import android.os.Build
import android.os.PowerManager
import android.provider.AlarmClock
import android.provider.Settings
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.EventChannel
import io.flutter.plugin.common.MethodChannel
import kotlin.math.max
import kotlin.math.min

class MainActivity : FlutterActivity() {
    companion object {
        private const val SYSTEM_CHANNEL = "com.jarvis.app/system"
        private const val SKYDIVE_CHANNEL = "com.jarvis.app/skydive"
        private const val NOTIF_CHANNEL = "com.jarvis.app/notifications"
        private const val SKYDIVE_PROJECTION_REQ = 4201
    }

    private var skydiveChannel: MethodChannel? = null
    private var pendingSkydiveResult: MethodChannel.Result? = null
    private var pendingSkydiveColor: String = "obsidian"
    private var pendingSkydiveCaption: String = "Watching screen..."

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)

        SocialBridgePlugin.register(flutterEngine.dartExecutor.binaryMessenger, applicationContext)

        EventChannel(flutterEngine.dartExecutor.binaryMessenger, NOTIF_CHANNEL)
            .setStreamHandler(object : EventChannel.StreamHandler {
                override fun onListen(arguments: Any?, events: EventChannel.EventSink?) {
                    JarvisNotificationListener.eventSink = events
                }

                override fun onCancel(arguments: Any?) {
                    JarvisNotificationListener.eventSink = null
                }
            })

        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, SYSTEM_CHANNEL)
            .setMethodCallHandler { call, result ->
                when (call.method) {
                    "setTorch" -> {
                        val enabled = call.argument<Boolean>("enabled") ?: false
                        result.success(setTorch(enabled))
                    }
                    "adjustVolume" -> {
                        val delta = call.argument<Int>("delta") ?: 0
                        val mute = call.argument<Boolean>("mute") ?: false
                        result.success(adjustVolume(delta, mute))
                    }
                    "getBatteryLevel" -> result.success(getBatteryLevel())
                    "getBatteryStatus" -> result.success(getBatteryStatus())
                    "setAlarm" -> {
                        val hour = call.argument<Int>("hour") ?: 0
                        val minute = call.argument<Int>("minute") ?: 0
                        val label = call.argument<String>("label") ?: "JARVIS Alarm"
                        result.success(setAlarm(hour, minute, label))
                    }
                    "globalAction" -> {
                        val action = call.argument<String>("action") ?: ""
                        result.success(JarvisAccessibilityService.instance?.performNamedGlobalAction(action) ?: false)
                    }
                    "performGlobal" -> {
                        val action = call.argument<String>("action") ?: ""
                        result.success(JarvisAccessibilityService.instance?.performGlobalAlias(action) ?: false)
                    }
                    "getScreenSnapshot" -> {
                        result.success(JarvisAccessibilityService.instance?.getScreenSnapshotJson(60) ?: "[]")
                    }
                    "tapText" -> {
                        val query = call.argument<String>("query") ?: ""
                        result.success(JarvisAccessibilityService.instance?.clickByText(query) ?: false)
                    }
                    "tapPoint" -> {
                        val x = call.argument<Double>("x") ?: -1.0
                        val y = call.argument<Double>("y") ?: -1.0
                        result.success(JarvisAccessibilityService.instance?.tapNormalized(x, y) ?: false)
                    }
                    "typeText" -> {
                        val text = call.argument<String>("text") ?: ""
                        result.success(JarvisAccessibilityService.instance?.setTextOnEditable(text) ?: false)
                    }
                    "scroll" -> {
                        val direction = call.argument<String>("direction") ?: "down"
                        result.success(JarvisAccessibilityService.instance?.scroll(direction) ?: false)
                    }
                    "openSystemSetting" -> {
                        val settingKey = call.argument<String>("settingKey") ?: ""
                        result.success(openAnySetting(settingKey).startsWith("OPENED:"))
                    }
                    "openAnySetting" -> {
                        val query = call.argument<String>("query") ?: ""
                        result.success(openAnySetting(query))
                    }
                    "openApp" -> {
                        val query = call.argument<String>("query") ?: ""
                        Thread {
                            val opened = openAnyApp(query).startsWith("OPENED:")
                            runOnUiThread { result.success(opened) }
                        }.start()
                    }
                    "openAnyApp" -> {
                        val query = call.argument<String>("query") ?: ""
                        Thread {
                            val res = openAnyApp(query)
                            runOnUiThread { result.success(res) }
                        }.start()
                    }
                    "listInstalledApps" -> {
                        result.success(listInstalledApps())
                    }
                    "isAccessibilityEnabled" -> {
                        result.success(isAccessibilityEnabled())
                    }
                    "openAccessibilitySettings" -> {
                        result.success(openAccessibilitySettings())
                    }
                    "submitInput" -> {
                        result.success(JarvisAccessibilityService.instance?.submitEditable() ?: false)
                    }
                    "getSpecialPermissionStatus" -> {
                        result.success(getSpecialPermissionStatus())
                    }
                    "openWriteSettings" -> {
                        result.success(openWriteSettings())
                    }
                    "openOverlaySettings" -> {
                        result.success(openOverlaySettings())
                    }
                    "requestIgnoreBatteryOptimizations" -> {
                        result.success(requestIgnoreBatteryOptimizations())
                    }
                    else -> result.notImplemented()
                }
            }

        skydiveChannel = MethodChannel(flutterEngine.dartExecutor.binaryMessenger, SKYDIVE_CHANNEL)
        skydiveChannel?.setMethodCallHandler { call, result ->
            when (call.method) {
                "startSkydive" -> {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(this)) {
                        result.success(false)
                        return@setMethodCallHandler
                    }
                    if (pendingSkydiveResult != null) {
                        result.success(false)
                        return@setMethodCallHandler
                    }
                    pendingSkydiveColor = call.argument<String>("colorKey") ?: "obsidian"
                    pendingSkydiveCaption = call.argument<String>("caption") ?: "Watching screen..."
                    pendingSkydiveResult = result
                    val mgr = getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
                    @Suppress("DEPRECATION")
                    startActivityForResult(mgr.createScreenCaptureIntent(), SKYDIVE_PROJECTION_REQ)
                }
                "stopSkydive" -> {
                    stopSkydiveNative()
                    result.success(true)
                }
                "drawHighlight" -> {
                    val x = (call.argument<Double>("x") ?: 0.5).toFloat()
                    val y = (call.argument<Double>("y") ?: 0.5).toFloat()
                    val radius = (call.argument<Double>("radius") ?: 0.08).toFloat()
                    val label = call.argument<String>("label") ?: ""
                    result.success(SkydiveOverlayService.drawHighlight(x, y, radius, label))
                }
                "clearHighlights" -> {
                    SkydiveOverlayService.clearHighlights()
                    result.success(true)
                }
                "updateCaption" -> {
                    val caption = call.argument<String>("caption") ?: ""
                    SkydiveOverlayService.updateCaption(caption)
                    result.success(true)
                }
                "setOverlayColor" -> {
                    val colorKey = call.argument<String>("colorKey") ?: "obsidian"
                    result.success(SkydiveOverlayService.setThemeColor(colorKey))
                }
                "cycleOverlayColor" -> {
                    result.success(SkydiveOverlayService.cycleThemeColor())
                }
                "isSkydiveActive" -> {
                    result.success(SkydiveScreenService.isRunning)
                }
                else -> result.notImplemented()
            }
        }
    }

    @Suppress("DEPRECATION")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode == SKYDIVE_PROJECTION_REQ) {
            val pending = pendingSkydiveResult
            pendingSkydiveResult = null
            if (resultCode != Activity.RESULT_OK || data == null) {
                runOnUiThread {
                    skydiveChannel?.invokeMethod("onProjectionDenied", null)
                }
                pending?.success(false)
                return
            }

            SkydiveScreenService.frameListener = { base64Jpeg ->
                runOnUiThread {
                    skydiveChannel?.invokeMethod("onScreenFrame", base64Jpeg)
                }
            }
            SkydiveScreenService.stopListener = {
                runOnUiThread {
                    stopSkydiveNative()
                    skydiveChannel?.invokeMethod("onSkydiveStopPressed", null)
                }
            }
            SkydiveOverlayService.onStopButtonListener = {
                runOnUiThread {
                    stopSkydiveNative()
                    skydiveChannel?.invokeMethod("onSkydiveStopPressed", null)
                }
            }
            SkydiveOverlayService.onColorChangedListener = { nextKey ->
                runOnUiThread {
                    skydiveChannel?.invokeMethod("onSkydiveColorCycled", nextKey)
                }
            }

            val overlayIntent = Intent(this, SkydiveOverlayService::class.java).apply {
                putExtra("colorKey", pendingSkydiveColor)
                putExtra("caption", pendingSkydiveCaption)
            }
            startService(overlayIntent)

            val screenIntent = Intent(this, SkydiveScreenService::class.java).apply {
                putExtra(SkydiveScreenService.EXTRA_RESULT_CODE, resultCode)
                putExtra(SkydiveScreenService.EXTRA_RESULT_DATA, data)
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                startForegroundService(screenIntent)
            } else {
                startService(screenIntent)
            }
            pending?.success(true)
            return
        }
        super.onActivityResult(requestCode, resultCode, data)
    }

    private fun stopSkydiveNative() {
        SkydiveScreenService.frameListener = null
        SkydiveScreenService.stopListener = null
        SkydiveOverlayService.onStopButtonListener = null
        SkydiveOverlayService.onColorChangedListener = null
        stopService(Intent(this, SkydiveScreenService::class.java))
        stopService(Intent(this, SkydiveOverlayService::class.java))
    }

    override fun onDestroy() {
        stopSkydiveNative()
        super.onDestroy()
    }

    private fun getSpecialPermissionStatus(): Map<String, Boolean> {
        val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
        val writeSettings = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            Settings.System.canWrite(this)
        } else {
            true
        }
        val overlay = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            Settings.canDrawOverlays(this)
        } else {
            true
        }
        val ignoringBattery = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            pm.isIgnoringBatteryOptimizations(packageName)
        } else {
            true
        }
        return mapOf(
            "accessibility" to isAccessibilityEnabled(),
            "writeSettings" to writeSettings,
            "overlay" to overlay,
            "batteryOptimization" to ignoringBattery,
        )
    }

    private fun openWriteSettings(): Boolean {
        return try {
            val intent = Intent(
                Settings.ACTION_MANAGE_WRITE_SETTINGS,
                Uri.parse("package:\$packageName"),
            ).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            startActivity(intent)
            true
        } catch (_: Exception) {
            openAnySetting("settings").startsWith("OPENED:")
        }
    }

    private fun openOverlaySettings(): Boolean {
        return try {
            val intent = Intent(
                Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                Uri.parse("package:\$packageName"),
            ).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            startActivity(intent)
            true
        } catch (_: Exception) {
            openAnySetting("settings").startsWith("OPENED:")
        }
    }

    private fun requestIgnoreBatteryOptimizations(): Boolean {
        return try {
            val intent = Intent(
                Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                Uri.parse("package:\$packageName"),
            ).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            startActivity(intent)
            true
        } catch (_: Exception) {
            try {
                val fallback = Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                startActivity(fallback)
                true
            } catch (_: Exception) {
                false
            }
        }
    }

    private fun isAccessibilityEnabled(): Boolean {
        if (JarvisAccessibilityService.instance != null) return true
        return try {
            val enabled = Settings.Secure.getString(
                contentResolver,
                Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES,
            ) ?: return false
            val serviceId = "\$packageName/\${JarvisAccessibilityService::class.java.name}"
            enabled.split(':').any { entry ->
                entry.equals(serviceId, ignoreCase = true) ||
                    entry.startsWith("\$packageName/", ignoreCase = true)
            }
        } catch (_: Exception) {
            false
        }
    }

    private fun openAccessibilitySettings(): Boolean {
        return try {
            val intent = Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            startActivity(intent)
            true
        } catch (_: Exception) {
            openAnySetting("settings").startsWith("OPENED:")
        }
    }

    private fun openAnySetting(query: String): String {
        val q = query.lowercase().trim()
        val internetPanelAction = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            Settings.Panel.ACTION_INTERNET_CONNECTIVITY
        } else {
            Settings.ACTION_WIFI_SETTINGS
        }

        val (canonical, candidates) = when {
            q.contains("internet panel") || q == "internet" ->
                "internet_panel" to listOf(internetPanelAction, Settings.ACTION_WIFI_SETTINGS)
            q.contains("wi-fi") || q.contains("wifi") || q.contains("wireless") ->
                "wifi" to listOf(Settings.ACTION_WIFI_SETTINGS, internetPanelAction)
            q.contains("bluetooth") ->
                "bluetooth" to listOf(Settings.ACTION_BLUETOOTH_SETTINGS)
            q.contains("hotspot") || q.contains("tether") ->
                "hotspot" to listOf("android.settings.TETHER_SETTINGS", Settings.ACTION_WIRELESS_SETTINGS)
            q.contains("mobile data") || q.contains("cellular") || q.contains("data") || q.contains("network") ->
                "mobile_data" to listOf(Settings.ACTION_DATA_ROAMING_SETTINGS, Settings.ACTION_NETWORK_OPERATOR_SETTINGS, Settings.ACTION_WIRELESS_SETTINGS)
            q.contains("airplane") || q.contains("flight") ->
                "airplane_mode" to listOf(Settings.ACTION_AIRPLANE_MODE_SETTINGS)
            q.contains("dark mode") || q.contains("dark theme") || q.contains("display") || q.contains("brightness") ->
                "display" to listOf(Settings.ACTION_DISPLAY_SETTINGS)
            q.contains("do not disturb") || q.contains("dnd") || q.contains("vibration") || q.contains("vibrate") ->
                "dnd" to listOf(Settings.ACTION_ZEN_MODE_PRIORITY_SETTINGS, Settings.ACTION_SOUND_SETTINGS)
            q.contains("sound") || q.contains("volume") || q.contains("ring") ->
                "sound" to listOf(Settings.ACTION_SOUND_SETTINGS)
            q.contains("battery saver") || q.contains("power saver") ->
                "battery_saver" to listOf(Settings.ACTION_BATTERY_SAVER_SETTINGS, Intent.ACTION_POWER_USAGE_SUMMARY)
            q.contains("battery") || q.contains("power") ->
                "battery" to listOf(Intent.ACTION_POWER_USAGE_SUMMARY, Settings.ACTION_BATTERY_SAVER_SETTINGS)
            q.contains("storage") || q.contains("memory") ->
                "storage" to listOf(Settings.ACTION_INTERNAL_STORAGE_SETTINGS)
            q.contains("permission") || q.contains("privacy") ->
                "privacy" to listOf(Settings.ACTION_PRIVACY_SETTINGS)
            q.contains("accessibility") ->
                "accessibility" to listOf(Settings.ACTION_ACCESSIBILITY_SETTINGS)
            q.contains("location") || q.contains("gps") ->
                "location" to listOf(Settings.ACTION_LOCATION_SOURCE_SETTINGS)
            q.contains("security") || q.contains("biometric") || q.contains("fingerprint") || q.contains("face lock") ->
                "security" to listOf(Settings.ACTION_SECURITY_SETTINGS)
            q.contains("date") || q.contains("time zone") || q.contains("timezone") || q == "time settings" ->
                "date_time" to listOf(Settings.ACTION_DATE_SETTINGS)
            q.contains("language") || q.contains("locale") ->
                "language" to listOf(Settings.ACTION_LOCALE_SETTINGS)
            q.contains("developer") || q.contains("usb debug") ->
                "developer_options" to listOf(Settings.ACTION_APPLICATION_DEVELOPMENT_SETTINGS)
            q.contains("notification") ->
                "notifications" to listOf(Settings.ACTION_ALL_APPS_NOTIFICATION_SETTINGS, Settings.ACTION_SETTINGS)
            q.contains("about") || q.contains("device info") ->
                "about_phone" to listOf(Settings.ACTION_DEVICE_INFO_SETTINGS)
            q.contains("app") ->
                "apps" to listOf(Settings.ACTION_APPLICATION_SETTINGS)
            q.contains("alarm") ->
                "alarm" to listOf(AlarmClock.ACTION_SHOW_ALARMS, Settings.ACTION_SETTINGS)
            else ->
                "settings" to listOf(Settings.ACTION_SETTINGS)
        }

        val pm = packageManager
        val orderedActions = candidates + Settings.ACTION_SETTINGS
        for (action in orderedActions) {
            try {
                val intent = Intent(action).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                if (intent.resolveActivity(pm) != null) {
                    startActivity(intent)
                    return "OPENED:\$canonical|\$action"
                }
            } catch (_: Exception) {
                continue
            }
        }
        return "ERROR:No settings activity resolved for \$query"
    }

    private fun setTorch(enabled: Boolean): Boolean {
        return try {
            val cm = getSystemService(Context.CAMERA_SERVICE) as CameraManager
            val cameraId = cm.cameraIdList.firstOrNull { id ->
                cm.getCameraCharacteristics(id)
                    .get(CameraCharacteristics.FLASH_INFO_AVAILABLE) == true
            } ?: return false
            cm.setTorchMode(cameraId, enabled)
            true
        } catch (_: Exception) {
            false
        }
    }

    private fun adjustVolume(delta: Int, mute: Boolean = false): Int {
        val am = getSystemService(Context.AUDIO_SERVICE) as AudioManager
        if (mute) {
            am.setStreamVolume(AudioManager.STREAM_MUSIC, 0, 0)
            return am.getStreamVolume(AudioManager.STREAM_MUSIC)
        }
        val direction = when {
            delta > 0 -> AudioManager.ADJUST_RAISE
            delta < 0 -> AudioManager.ADJUST_LOWER
            else -> AudioManager.ADJUST_SAME
        }
        am.adjustStreamVolume(AudioManager.STREAM_MUSIC, direction, 0)
        return am.getStreamVolume(AudioManager.STREAM_MUSIC)
    }

    private fun getBatteryLevel(): Int {
        val bm = getSystemService(Context.BATTERY_SERVICE) as BatteryManager
        return bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)
    }

    private fun getBatteryStatus(): Map<String, Any> {
        val bm = getSystemService(Context.BATTERY_SERVICE) as BatteryManager
        val level = bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)
        val batteryIntent = registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val status = batteryIntent?.getIntExtra(BatteryManager.EXTRA_STATUS, -1) ?: -1
        val isCharging = status == BatteryManager.BATTERY_STATUS_CHARGING ||
            status == BatteryManager.BATTERY_STATUS_FULL ||
            (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && bm.isCharging)
        return mapOf(
            "level" to level,
            "isCharging" to isCharging,
        )
    }

    private fun setAlarm(hour: Int, minute: Int, label: String): Boolean {
        return try {
            val intent = Intent(AlarmClock.ACTION_SET_ALARM).apply {
                putExtra(AlarmClock.EXTRA_HOUR, hour.coerceIn(0, 23))
                putExtra(AlarmClock.EXTRA_MINUTES, minute.coerceIn(0, 59))
                putExtra(AlarmClock.EXTRA_MESSAGE, label)
                putExtra(AlarmClock.EXTRA_SKIP_UI, true)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            if (intent.resolveActivity(packageManager) != null) {
                startActivity(intent)
                true
            } else {
                false
            }
        } catch (_: Exception) {
            false
        }
    }

    private fun listInstalledApps(): List<Map<String, String>> {
        val pm = packageManager
        val launcherIntent = Intent(Intent.ACTION_MAIN, null).apply {
            addCategory(Intent.CATEGORY_LAUNCHER)
        }
        val activities = pm.queryIntentActivities(launcherIntent, 0)
        val seenPackages = mutableSetOf<String>()
        val result = mutableListOf<Map<String, String>>()
        for (info in activities) {
            val pkg = info.activityInfo.packageName ?: continue
            if (!seenPackages.add(pkg)) continue
            val label = info.loadLabel(pm).toString().trim()
            if (label.isEmpty()) continue
            result.add(mapOf("label" to label, "package" to pkg))
        }
        return result.sortedBy { it["label"]?.lowercase().orEmpty() }
    }

    private fun openAnyApp(query: String): String {
        val cleaned = query.lowercase()
            .replace(Regex("^(the|my)\\\\s+"), "")
            .replace(Regex("\\\\s+app\$"), "")
            .replace(Regex("['’]"), "")
            .trim()
        if (cleaned.isEmpty()) return "NOT_FOUND:\$query"
        val compactQuery = cleaned.replace(Regex("[^a-z0-9]"), "")
        val queryTokens = cleaned.split(Regex("\\\\s+")).filter { it.isNotEmpty() }

        val pm = packageManager
        val launcherIntent = Intent(Intent.ACTION_MAIN, null).apply {
            addCategory(Intent.CATEGORY_LAUNCHER)
        }
        val apps = pm.queryIntentActivities(launcherIntent, 0)

        data class Candidate(
            val label: String,
            val pkg: String,
            val labelLower: String,
            val labelCompact: String,
            val pkgLower: String,
            val initials: String,
        )
        val candidates = apps.mapNotNull { info ->
            val pkg = info.activityInfo.packageName ?: return@mapNotNull null
            val label = info.loadLabel(pm).toString().trim()
            if (label.isEmpty()) return@mapNotNull null
            val labelLower = label.lowercase().replace(Regex("['’]"), "")
            Candidate(
                label = label,
                pkg = pkg,
                labelLower = labelLower,
                labelCompact = labelLower.replace(Regex("[^a-z0-9]"), ""),
                pkgLower = pkg.lowercase(),
                initials = extractInitials(label),
            )
        }

        // 1. Exact match (case-insensitive & compact normalized)
        val exactMatch = candidates.firstOrNull {
            it.labelLower == cleaned || it.labelCompact == compactQuery || it.pkgLower == cleaned
        }

        // 2. Exact CamelCase / word-boundary initials match (e.g., "yt" -> "YouTube", "wa" -> "WhatsApp", "gm" -> "Google Maps")
        val initialsMatch = exactMatch ?: if (compactQuery.length in 2..5) {
            candidates
                .filter { it.initials == compactQuery }
                .minByOrNull { it.labelCompact.length }
        } else {
            null
        }

        // 3. Starts-with / contains match (label or package name)
        val partialMatch = initialsMatch ?: candidates.firstOrNull {
            it.labelLower.startsWith(cleaned) || it.labelCompact.startsWith(compactQuery)
        } ?: candidates.firstOrNull {
            it.labelLower.contains(cleaned) ||
                it.labelCompact.contains(compactQuery) ||
                it.pkgLower.contains(compactQuery)
        }

        // 4. Ordered-abbreviation subsequence match (e.g., "ig" -> "Instagram", "fb" -> "Facebook", "tg" -> "Telegram")
        val abbreviationMatch = partialMatch ?: candidates.map { c ->
            c to orderedAbbreviationScore(compactQuery, c.label, c.labelCompact)
        }
            .filter { it.second >= 0.42 }
            .sortedWith(compareByDescending<Pair<Candidate, Double>> { it.second }.thenBy { it.first.labelCompact.length })
            .firstOrNull()
            ?.first

        // 5. Fuzzy token + edit-similarity match (handles voice typos like "what's app" -> "WhatsApp")
        val matched = abbreviationMatch ?: candidates.map { c ->
            val labelTokens = c.labelLower.split(Regex("[^a-z0-9]+")).filter { it.isNotEmpty() }
            val tokenOverlap = if (queryTokens.isEmpty()) 0.0 else {
                queryTokens.count { qt -> labelTokens.any { lt -> lt.startsWith(qt) || qt.startsWith(lt) } }.toDouble() / queryTokens.size
            }
            val sim = normalizedSimilarity(compactQuery, c.labelCompact)
            val score = max(sim, tokenOverlap * 0.92)
            c to score
        }.filter { it.second >= 0.58 }.maxByOrNull { it.second }?.first

        if (matched == null) {
            val viaA11y = JarvisAccessibilityService.instance?.openAppViaDrawer(cleaned) ?: false
            return if (viaA11y) {
                "OPENED:\$query|accessibility_drawer"
            } else {
                "NOT_FOUND:\$query"
            }
        }

        return try {
            val launchIntent = pm.getLaunchIntentForPackage(matched.pkg)
                ?: return "ERROR:No launch intent for \${matched.pkg}"
            launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            startActivity(launchIntent)
            "OPENED:\${matched.label}|\${matched.pkg}"
        } catch (err: Exception) {
            "ERROR:\${err.message ?: "Failed to launch \${matched.label}"}"
        }
    }

    private fun extractInitials(label: String): String {
        val normalized = label
            .replace(Regex("['’]"), "")
            .replace(Regex("(?<=[a-z0-9])(?=[A-Z])"), " ")
        val tokens = normalized.split(Regex("[^a-zA-Z0-9]+")).filter { it.isNotEmpty() }
        if (tokens.isEmpty()) return ""
        return tokens.joinToString("") { it.first().lowercaseChar().toString() }
    }

    private fun orderedAbbreviationScore(query: String, label: String, labelCompact: String): Double {
        if (query.length !in 2..4 || labelCompact.isEmpty()) return 0.0
        if (labelCompact[0] != query[0]) return 0.0

        val normalized = label
            .replace(Regex("['’]"), "")
            .replace(Regex("(?<=[a-z0-9])(?=[A-Z])"), " ")
        val wordStarts = mutableSetOf<Int>()
        var compactIdx = 0
        var prevIsBoundary = true
        for (ch in normalized) {
            if (ch.isLetterOrDigit()) {
                if (prevIsBoundary) {
                    wordStarts.add(compactIdx)
                }
                compactIdx++
                prevIsBoundary = false
            } else {
                prevIsBoundary = true
            }
        }

        var qi = 0
        var lastIdx = -1
        var wordStartHits = 0
        for (ci in labelCompact.indices) {
            if (labelCompact[ci] == query[qi]) {
                if (wordStarts.contains(ci)) {
                    wordStartHits++
                }
                lastIdx = ci
                qi++
                if (qi == query.length) break
            }
        }
        if (qi < query.length) return 0.0
        if (query.length >= 3 && wordStartHits < 2) return 0.0

        val compactness = query.length.toDouble() / (lastIdx + 1).toDouble()
        val boundaryBonus = wordStartHits.toDouble() / query.length.toDouble()
        return (0.55 * boundaryBonus + 0.45 * compactness).coerceIn(0.0, 1.0)
    }

    private fun normalizedSimilarity(a: String, b: String): Double {
        if (a.isEmpty() || b.isEmpty()) return 0.0
        if (a == b) return 1.0
        val dist = levenshtein(a, b)
        val maxLen = max(a.length, b.length)
        return (1.0 - dist.toDouble() / maxLen.toDouble()).coerceIn(0.0, 1.0)
    }

    private fun levenshtein(a: String, b: String): Int {
        val prev = IntArray(b.length + 1) { it }
        val curr = IntArray(b.length + 1)
        for (i in 1..a.length) {
            curr[0] = i
            for (j in 1..b.length) {
                val cost = if (a[i - 1] == b[j - 1]) 0 else 1
                curr[j] = min(min(curr[j - 1] + 1, prev[j] + 1), prev[j - 1] + cost)
            }
            System.arraycopy(curr, 0, prev, 0, prev.size)
        }
        return prev[b.length]
    }
}`,
  },
  {
    id: 'p6-a11y-svc',
    path: 'android/app/src/main/kotlin/com/jarvis/app/JarvisAccessibilityService.kt',
    phase: 6,
    language: 'kotlin',
    title: 'JarvisAccessibilityService.kt',
    summary: 'Global actions (HOME, BACK, RECENTS, NOTIFICATIONS, QUICK_SETTINGS, TAKE_SCREENSHOT, LOCK_SCREEN), UI tree dump, ACTION_SET_TEXT, and swipe scrolling.',
    content: `package com.jarvis.app

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.content.Context
import android.graphics.Path
import android.os.Build
import android.os.Bundle
import android.util.DisplayMetrics
import android.view.WindowManager
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.max

class JarvisAccessibilityService : AccessibilityService() {
    companion object {
        @Volatile
        var instance: JarvisAccessibilityService? = null

        @Volatile
        var activePackage: String = ""
    }

    override fun onServiceConnected() {
        super.onServiceConnected()
        instance = this
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        val pkg = event?.packageName?.toString()
        if (!pkg.isNullOrBlank()) {
            activePackage = pkg
        }
    }

    override fun onInterrupt() {}

    override fun onDestroy() {
        if (instance === this) instance = null
        super.onDestroy()
    }

    fun performGlobalAlias(action: String): Boolean {
        val normalized = when (action.lowercase().trim()) {
            "back" -> "BACK"
            "home" -> "HOME"
            "recents" -> "RECENTS"
            "notifications" -> "NOTIFICATIONS"
            "quick_settings" -> "QUICK_SETTINGS"
            "screenshot", "take_screenshot" -> "TAKE_SCREENSHOT"
            "lock", "lock_screen" -> "LOCK_SCREEN"
            else -> action.uppercase().trim()
        }
        return performNamedGlobalAction(normalized)
    }

    fun performNamedGlobalAction(name: String): Boolean {
        val code = when (name.uppercase()) {
            "HOME" -> GLOBAL_ACTION_HOME
            "BACK" -> GLOBAL_ACTION_BACK
            "RECENTS" -> GLOBAL_ACTION_RECENTS
            "NOTIFICATIONS" -> GLOBAL_ACTION_NOTIFICATIONS
            "QUICK_SETTINGS" -> GLOBAL_ACTION_QUICK_SETTINGS
            "TAKE_SCREENSHOT" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) GLOBAL_ACTION_TAKE_SCREENSHOT else return false
            "LOCK_SCREEN" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) GLOBAL_ACTION_LOCK_SCREEN else return false
            else -> return false
        }
        return performGlobalAction(code)
    }

    fun getScreenSnapshotJson(limit: Int = 60): String {
        val root = rootInActiveWindow ?: return "[]"
        val array = JSONArray()
        collectSnapshotNodes(root, array, limit)
        return array.toString()
    }

    private fun collectSnapshotNodes(
        node: AccessibilityNodeInfo?,
        out: JSONArray,
        limit: Int
    ) {
        if (node == null || out.length() >= limit || !node.isVisibleToUser) return
        val text = node.text?.toString()?.trim().orEmpty()
        val desc = node.contentDescription?.toString()?.trim().orEmpty()
        val viewId = node.viewIdResourceName?.substringAfterLast("/")?.trim().orEmpty()
        val pkg = node.packageName?.toString().orEmpty()
        val isMeaningful = text.isNotEmpty() ||
            desc.isNotEmpty() ||
            node.isClickable ||
            node.isEditable ||
            node.isScrollable

        if (isMeaningful) {
            val obj = JSONObject()
                .put("text", text)
                .put("desc", desc)
                .put("id", viewId)
                .put("clickable", node.isClickable)
                .put("checkable", node.isCheckable)
                .put("checked", node.isChecked)
                .put("editable", node.isEditable)
                .put("scrollable", node.isScrollable)
                .put("pkg", pkg)
            out.put(obj)
        }
        for (i in 0 until node.childCount) {
            if (out.length() >= limit) break
            collectSnapshotNodes(node.getChild(i), out, limit)
        }
    }

    fun dumpNodes(limit: Int = 80): List<Map<String, Any>> {
        val root = rootInActiveWindow ?: return emptyList()
        val out = mutableListOf<Map<String, Any>>()
        collectNodes(root, out, limit)
        return out
    }

    private fun collectNodes(
        node: AccessibilityNodeInfo?,
        out: MutableList<Map<String, Any>>,
        limit: Int
    ) {
        if (node == null || out.size >= limit) return
        val label = node.text?.toString() ?: node.contentDescription?.toString() ?: ""
        if (label.isNotBlank() || node.isClickable || node.isEditable) {
            out.add(
                mapOf(
                    "text" to label,
                    "className" to (node.className?.toString() ?: ""),
                    "clickable" to node.isClickable,
                    "editable" to node.isEditable,
                    "package" to (node.packageName?.toString() ?: "")
                )
            )
        }
        for (i in 0 until node.childCount) {
            collectNodes(node.getChild(i), out, limit)
        }
    }

    fun clickByText(query: String): Boolean {
        val root = rootInActiveWindow ?: return false
        val target = query.lowercase().trim()
        if (target.isEmpty()) return false
        val matched = findNode(root) { n ->
            if (!n.isVisibleToUser) return@findNode false
            val text = (n.text?.toString() ?: "").lowercase()
            val desc = (n.contentDescription?.toString() ?: "").lowercase()
            val viewId = (n.viewIdResourceName?.substringAfterLast("/") ?: "").lowercase()
            text.contains(target) || desc.contains(target) || viewId.contains(target)
        } ?: return false

        var current: AccessibilityNodeInfo? = matched
        var depth = 0
        while (current != null && depth <= 4) {
            if (current.isClickable) {
                return current.performAction(AccessibilityNodeInfo.ACTION_CLICK)
            }
            current = current.parent
            depth++
        }
        return matched.performAction(AccessibilityNodeInfo.ACTION_CLICK)
    }

    fun submitEditable(): Boolean {
        val root = rootInActiveWindow ?: return false
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            val editable = findNode(root) { n -> n.isEditable && n.isFocused }
                ?: findNode(root) { n -> n.isEditable }
            if (editable != null && editable.performAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_IME_ENTER.id)) {
                return true
            }
        }
        val candidates = listOf("search", "go", "done", "send", "submit")
        for (label in candidates) {
            if (clickByText(label)) return true
        }
        return false
    }

    fun openAppViaDrawer(query: String): Boolean {
        val cleaned = query.lowercase().trim()
        if (cleaned.isEmpty()) return false
        performGlobalAction(GLOBAL_ACTION_HOME)
        Thread.sleep(450)
        if (clickByText(cleaned)) return true
        scroll("down")
        Thread.sleep(350)
        return clickByText(cleaned)
    }

    fun setTextOnEditable(text: String): Boolean {
        val root = rootInActiveWindow ?: return false
        val editable = findNode(root) { n -> n.isEditable && n.isFocused }
            ?: findNode(root) { n -> n.isEditable }
            ?: return false
        val args = Bundle().apply {
            putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text)
        }
        return editable.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)
    }

    private fun realScreenSize(): Pair<Float, Float> {
        val wm = getSystemService(Context.WINDOW_SERVICE) as WindowManager
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            val bounds = wm.currentWindowMetrics.bounds
            max(1, bounds.width()).toFloat() to max(1, bounds.height()).toFloat()
        } else {
            @Suppress("DEPRECATION")
            val display = wm.defaultDisplay
            val realMetrics = DisplayMetrics()
            @Suppress("DEPRECATION")
            display.getRealMetrics(realMetrics)
            max(1, realMetrics.widthPixels).toFloat() to max(1, realMetrics.heightPixels).toFloat()
        }
    }

    fun tapNormalized(xNorm: Double, yNorm: Double): Boolean {
        val (w, h) = realScreenSize()
        val px = (xNorm.coerceIn(0.0, 1.0).toFloat() * w).coerceIn(1f, w - 1f)
        val py = (yNorm.coerceIn(0.0, 1.0).toFloat() * h).coerceIn(1f, h - 1f)
        val path = Path().apply {
            moveTo(px, py)
        }
        val gesture = GestureDescription.Builder()
            .addStroke(GestureDescription.StrokeDescription(path, 0, 50))
            .build()
        return dispatchGesture(gesture, null, null)
    }

    fun scroll(direction: String): Boolean {
        val (w, h) = realScreenSize()
        val path = Path()
        when (direction.lowercase().trim()) {
            "up" -> {
                path.moveTo(w * 0.5f, h * 0.30f)
                path.lineTo(w * 0.5f, h * 0.75f)
            }
            "left" -> {
                path.moveTo(w * 0.80f, h * 0.5f)
                path.lineTo(w * 0.20f, h * 0.5f)
            }
            "right" -> {
                path.moveTo(w * 0.20f, h * 0.5f)
                path.lineTo(w * 0.80f, h * 0.5f)
            }
            else -> {
                path.moveTo(w * 0.5f, h * 0.72f)
                path.lineTo(w * 0.5f, h * 0.25f)
            }
        }
        val gesture = GestureDescription.Builder()
            .addStroke(GestureDescription.StrokeDescription(path, 0, 320))
            .build()
        return dispatchGesture(gesture, null, null)
    }

    private fun findNode(
        node: AccessibilityNodeInfo?,
        predicate: (AccessibilityNodeInfo) -> Boolean
    ): AccessibilityNodeInfo? {
        if (node == null) return null
        if (predicate(node)) return node
        for (i in 0 until node.childCount) {
            val found = findNode(node.getChild(i), predicate)
            if (found != null) return found
        }
        return null
    }
}`,
  },
  {
    id: 'p6-notif',
    path: 'android/app/src/main/kotlin/com/jarvis/app/JarvisNotificationListener.kt',
    phase: 6,
    language: 'kotlin',
    title: 'JarvisNotificationListener.kt',
    summary: 'Streams incoming social notifications (sender/app/text/timestamp) over EventChannel("com.jarvis.app/notifications") to SQLite social_inbox.',
    content: `package com.jarvis.app

import android.app.Notification
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import io.flutter.plugin.common.EventChannel
import java.text.SimpleDateFormat
import java.time.Instant
import java.util.Date
import java.util.Locale
import java.util.TimeZone

class JarvisNotificationListener : NotificationListenerService() {
    companion object {
        @Volatile
        var eventSink: EventChannel.EventSink? = null

        private val mainHandler = Handler(Looper.getMainLooper())
        private val appLabels = mapOf(
            "com.whatsapp" to "WhatsApp",
            "com.instagram.android" to "Instagram",
            "com.facebook.katana" to "Facebook",
            "com.facebook.orca" to "Messenger",
            "com.zhiliaoapp.musically" to "TikTok",
            "com.discord" to "Discord",
            "com.twitter.android" to "X"
        )
    }

    private fun formatIsoTimestamp(epochMillis: Long): String {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            return Instant.ofEpochMilli(epochMillis).toString()
        }
        val sdf = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
        sdf.timeZone = TimeZone.getTimeZone("UTC")
        return sdf.format(Date(epochMillis))
    }

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        val notification = sbn?.notification ?: return
        val pkg = sbn.packageName ?: return
        if (pkg == applicationContext.packageName) return

        val extras = notification.extras ?: return
        val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()?.trim().orEmpty()
        val text = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString()?.trim().orEmpty()
        if (text.isEmpty()) return

        val payload = mapOf(
            "app" to (appLabels[pkg] ?: pkg.substringAfterLast('.')),
            "package" to pkg,
            "sender" to title.ifEmpty { "Notification" },
            "text" to text,
            "timestamp" to formatIsoTimestamp(sbn.postTime)
        )

        mainHandler.post {
            eventSink?.success(payload)
        }
    }
}`,
  },
  {
    id: 'p6-social-plugin',
    path: 'android/app/src/main/kotlin/com/jarvis/app/SocialBridgePlugin.kt',
    phase: 6,
    language: 'kotlin',
    title: 'SocialBridgePlugin.kt',
    summary: 'MethodChannel("com.jarvis.app/social") providing openPackage, dumpUiNodes, clickNodeByText, typeText, scrollScreen, and waitForPackage.',
    content: `package com.jarvis.app

import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.Looper
import io.flutter.plugin.common.BinaryMessenger
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel

class SocialBridgePlugin(private val context: Context) : MethodChannel.MethodCallHandler {
    companion object {
        private const val CHANNEL = "com.jarvis.app/social"

        fun register(messenger: BinaryMessenger, context: Context) {
            MethodChannel(messenger, CHANNEL).setMethodCallHandler(SocialBridgePlugin(context))
        }
    }

    private val handler = Handler(Looper.getMainLooper())

    override fun onMethodCall(call: MethodCall, result: MethodChannel.Result) {
        when (call.method) {
            "openPackage" -> {
                val pkg = call.argument<String>("packageName") ?: ""
                val intent = context.packageManager.getLaunchIntentForPackage(pkg)
                if (intent == null) {
                    result.success(false)
                } else {
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    context.startActivity(intent)
                    result.success(true)
                }
            }
            "dumpUiNodes" -> {
                val nodes = JarvisAccessibilityService.instance?.dumpNodes() ?: emptyList()
                result.success(nodes)
            }
            "clickNodeByText" -> {
                val text = call.argument<String>("text") ?: ""
                result.success(JarvisAccessibilityService.instance?.clickByText(text) ?: false)
            }
            "typeText" -> {
                val text = call.argument<String>("text") ?: ""
                result.success(JarvisAccessibilityService.instance?.setTextOnEditable(text) ?: false)
            }
            "scrollScreen" -> {
                val direction = call.argument<String>("direction") ?: "down"
                result.success(JarvisAccessibilityService.instance?.scroll(direction) ?: false)
            }
            "waitForPackage" -> {
                val targetPkg = call.argument<String>("packageName") ?: ""
                val timeoutMs = (call.argument<Int>("timeoutMs") ?: 4000).toLong()
                waitForPackageAsync(targetPkg, timeoutMs, result)
            }
            else -> result.notImplemented()
        }
    }

    private fun waitForPackageAsync(
        targetPkg: String,
        timeoutMs: Long,
        result: MethodChannel.Result
    ) {
        val deadline = System.currentTimeMillis() + timeoutMs
        val poller = object : Runnable {
            override fun run() {
                if (JarvisAccessibilityService.activePackage == targetPkg) {
                    result.success(true)
                } else if (System.currentTimeMillis() >= deadline) {
                    result.success(false)
                } else {
                    handler.postDelayed(this, 180)
                }
            }
        }
        handler.post(poller)
    }
}`,
  },
  {
    id: 'p7-setup',
    path: 'SETUP_AND_CLOUD_APPENDIX.md',
    phase: 7,
    language: 'markdown',
    title: 'Setup, Permissions & Optional Cloud Appendix',
    summary: 'Phone permission checklist, GitHub Actions APK sideload guide, and optional future WebSocket/WebRTC speech-to-speech swap architecture.',
    content: `# JARVIS — Setup, Permissions, APK Sideload & Optional Cloud Appendix

## 1. GitHub Actions APK Build & Sideload Guide
1. Push all files from Phases 1–6 (plus your downloaded ONNX models under \`assets/models/\`) to your GitHub repository.
2. Open the **Actions** tab and run **Build JARVIS Release APK** (or push to \`main\`).
3. Wait for the workflow to complete and download the \`jarvis-full-release-apk\` artifact zip.
4. Unzip \`app-release.apk\` on your Android phone.
5. On Android, enable **Install unknown apps** for your Files/Browser app when prompted, then tap **Install**.

## 2. First-Launch Android Permission Checklist
1. **Microphone**: Grant when prompted on launch so the 16 kHz PCM background isolate can listen hands-free for "Jarvis".
2. **Camera**: Grant (required by Android Camera2 for flashlight/torch toggling via \`setTorch\`).
3. **Accessibility Service**: Open *Settings → Accessibility → Installed apps → JARVIS Accessibility Control* and enable it. Required for HOME/BACK/RECENTS/LOCK_SCREEN, scrolling, UI inspection, and \`ACTION_SET_TEXT\` message drafting.
4. **Notification Listener**: Open *Settings → Notifications → Device & app notifications (or Notification Access) → JARVIS Notification Reader* and enable it so WhatsApp, Instagram, Facebook, Messenger, TikTok, Discord, and X notifications populate SQLite \`social_inbox\`.
5. **Unrestricted Battery** *(recommended)*: Set JARVIS battery usage to Unrestricted so Android does not sleep the background voice isolate.

## 3. Verification Logs Checklist
Filter \`adb logcat\` by these exact tokens:
- \`MISSING_MODELS\` — verifies every ONNX model + \`espeak-ng-data/\` file on disk
- \`MIC_RMS\` — printed every 1s with live microphone RMS energy
- \`WAKE_HIT\` — triggered by KWS or fuzzy ASR wake fallback
- \`VAD_START\` / \`VAD_END\` — Silero VAD utterance boundaries
- \`LOCAL_TRANSCRIPT\` — Parakeet TDT or multilingual Whisper transcript
- \`ROUTE\` / \`ACTION_EXECUTED\` — Tier 1 / Tier 2 / Tier 3 routing & Kotlin execution
- \`MULTI_CMD_STEPS\` / \`MULTI_CMD_RUN\` / \`MULTI_CMD_PAUSED\` / \`MULTI_CMD_DONE\` — multi-command lifecycle

## 4. Optional Gemini API Key Setup (3 Ways)
JARVIS works 100% offline-first (plus free multi-source web search when online) even with no key. To enable live **Gemini 2.5 Flash + Google Search grounding**, pick any one option:
1. **On your Android phone (recommended):** Tap the **key icon** in the top-right corner (or long-press the orb) to open the **Gemini API Key** sheet, paste your key, and tap **Save key**. It is stored encrypted in the Android Keystore via \`flutter_secure_storage\`. The icon tints soft blue when a key is active.
2. **Local APK build flag:** \`flutter build apk --release --dart-define=GEMINI_API_KEY=YOUR_KEY\`
3. **GitHub Actions secret:** Add \`GEMINI_API_KEY\` under **Settings → Secrets and variables → Actions**; \`.github/workflows/build-apk.yml\` passes it automatically when set.

## 5. 3-Layer Local Brain + Phone-Control Brain + Gemini Live
- **Layer 1 (SQLite \`jarvis_autonomous_brain.db\` v4)**: Stores \`knowledge_base\`, \`curiosity_queue\`, \`user_memory\`, \`conversation_log\`, and \`phone_skills\` via safe additive \`onUpgrade\` migrations.
- **Layer 2 (\`lib/brain/jarvis_brain_context.dart\` + \`lib/brain/phone_playbook.dart\`)**: Injects \`user_memory\`, recent turns, and top Android \`phone_skills\` recipes (direct Settings Intents + global actions + UI primitives) into \`systemInstruction\`, and runs *"remember/forget/recall"* and direct Settings commands **100% offline**.
- **Layer 3 (\`lib/brain/gemini_live_bridge.dart\` + Kotlin \`AccessibilityService\`)**: Exposes \`getScreenSnapshot\`, \`tapText\`, \`typeText\`, \`scroll\`, \`performGlobal\`, and \`openSystemSetting\` over \`com.jarvis.app/system\`, plus Gemini Live tools \`execute_phone_command\`, \`save_memory\`, \`recall_memory\`, \`inspect_screen\`, \`run_phone_action\`, and \`learn_phone_skill\`.
- **Verification log tags**: \`PLAYBOOK_SEEDED\`, \`PHONE_SKILL_SAVED\`, \`PHONE_ACTION\`, \`MEM_SAVE\`, \`MEM_DELETE\`, \`LIVE_SETUP_OK\`, \`LIVE_TOOL_CALL\`, \`LIVE_TOOL_RESULT\`, \`LIVE_TOOL_ERR\`, \`LIVE_FALLBACK_OFFLINE\`.`,
  },
];
