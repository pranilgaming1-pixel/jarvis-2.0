import 'package:flutter/foundation.dart';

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
      r'^(?:what is|whats a|who is|who invented|why is|why does|how does|how do|explain|define|tell me about)\b',
    ).hasMatch(norm);
    if (isInfoQuestion &&
        !RegExp(r'\b(time is it|current time|the date|todays date|date today|battery)\b')
            .hasMatch(norm)) {
      return false;
    }

    if (norm == 'stop' || norm == 'cancel' || norm == 'abort' || norm == 'stop now') {
      return true;
    }
    if (RegExp(
      r'\b(start skydive|skydive mode|watch my screen|share my screen|stop skydive|stop watching screen|stop watching|change overlay color|switch overlay color|next overlay color)\b',
    ).hasMatch(norm) ||
        RegExp(r'\boverlay color\b').hasMatch(norm)) {
      return true;
    }
    if (brainContext.parseOfflineIntent(norm) != null) {
      return true;
    }
    if (RegExp(r'^(?:open|launch|start|tap|click|press|type|send|reply|message|dm|call|dial|set\s+(?:an?\s+)?(?:alarm|timer|brightness|volume|screen timeout))\b').hasMatch(norm)) {
      return true;
    }
    if (RegExp(
      r'^(?:turn on|turn off|enable|disable|switch on|switch off)\s+(?:the\s+)?(?:flashlight|torch|light|wi[\s-]?fi|bluetooth|hotspot|tethering|mobile data|cellular|airplane mode|flight mode|dark mode|dark theme|brightness|auto[\s-]?brightness|auto[\s-]?rotate|rotation|battery saver|power saver|location|do not disturb|dnd|vibration|sound|volume|accessibility|phone control|nfc|night light)\b',
    ).hasMatch(norm)) {
      return true;
    }
    if (RegExp(
      r'\b(volume up|volume down|louder|quieter|mute|unmute|silence|silent mode|vibrate mode|normal mode|ring mode|brightness up|brightness down|battery level|battery percent|how much battery|screenshot|lock screen|lock the phone|go home|go back|recent apps|recents|notifications|quick settings|scroll down|scroll up|scroll left|scroll right|swipe down|swipe up|swipe left|swipe right|enable accessibility|turn on accessibility|phone control settings|what time is it|current time|whats the date|todays date|what day is today|date today)\b',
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
      debugPrint('SMART_ROUTE: LOCAL_TASK -> "$rawCommand"');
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
    debugPrint('SMART_ROUTE: GEMINI_LIVE_INFO -> "$rawCommand"');
    return const SmartRouteResult(
      target: SmartRouteTarget.geminiLiveInfo,
      isInfoQuery: true,
    );
  }

  String normalize(String raw) {
    var out = raw
        .trim()
        .toLowerCase()
        .replaceAll(RegExp(r"['’`]+"), '')
        .replaceAll(RegExp(r'[.!?,;:]+'), ' ')
        .replaceAll(RegExp(r'\s+'), ' ');

    final prefixes = <RegExp>[
      RegExp(r'^(hey|hi|ok|okay)\s+jarvis\s*'),
      RegExp(r'^jarvis\s*'),
      RegExp(r'^(jar\s+vis|chavis|service)\s*'),
      RegExp(r'^(please|kindly)\s+'),
      RegExp(r'^(can|could|would|will)\s+you\s+'),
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
        debugPrint('ACTION_EXECUTED: gate_confirmed=${pending.label}');
        return StepRouteOutput(tier: 'gate', spokenResponse: result);
      }
      if (decision == GateDecision.cancel || decision == GateDecision.cancelAll) {
        final pending = gate.takePending()!;
        debugPrint('ACTION_EXECUTED: gate_cancelled=${pending.label}');
        return StepRouteOutput(
          tier: 'gate',
          spokenResponse: 'Cancelled ${pending.label}.',
        );
      }
      if (decision == GateDecision.skip) {
        final pending = gate.takePending()!;
        return StepRouteOutput(
          tier: 'gate',
          spokenResponse: 'Skipped ${pending.label}.',
        );
      }
      final pending = gate.pending!;
      return StepRouteOutput(
        tier: 'gate',
        spokenResponse: 'Confirm: ${pending.label}. Say yes or no.',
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
    if (RegExp(r'\block\s+(the\s+)?(screen|phone)\b').hasMatch(norm)) {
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
    if (RegExp(r'\b(turn on|enable)\s+(the\s+)?(flashlight|torch|light)\b').hasMatch(norm)) {
      debugPrint('ROUTE: tier=tier1 action=setTorch(true)');
      await phoneBrain.setTorch(true);
      debugPrint('ACTION_EXECUTED: setTorch(true)');
      return const StepRouteOutput(tier: 'tier1', spokenResponse: 'Flashlight turned on.');
    }
    if (RegExp(r'\b(turn off|disable)\s+(the\s+)?(flashlight|torch|light)\b').hasMatch(norm)) {
      debugPrint('ROUTE: tier=tier1 action=setTorch(false)');
      await phoneBrain.setTorch(false);
      debugPrint('ACTION_EXECUTED: setTorch(false)');
      return const StepRouteOutput(tier: 'tier1', spokenResponse: 'Flashlight turned off.');
    }

    // Tier 1: Volume percent / stream, ringer mode, brightness, auto-rotate, timeout, timer, dial, battery
    final volumePercentMatch = RegExp(
      r'\bset\s+(?:(media|music|ring|ringer|ringtone|alarm|notification|notifications|call)\s+)?volume\s+(?:to\s+)?(\d{1,3})\s*%?\b',
    ).firstMatch(norm);
    if (volumePercentMatch != null) {
      final stream = (volumePercentMatch.group(1) ?? 'music').trim();
      final pct = int.parse(volumePercentMatch.group(2)!).clamp(0, 100);
      await phoneBrain.setStreamVolume(stream, pct);
      return StepRouteOutput(tier: 'tier1', spokenResponse: 'Set $stream volume to $pct percent.');
    }
    if (RegExp(r'\b(silent mode|set (?:phone|ringer) to silent)\b').hasMatch(norm)) {
      final res = await phoneBrain.setRingerMode('silent');
      return StepRouteOutput(
        tier: 'tier1',
        spokenResponse: res == 'NEEDS_DND_PERMISSION'
            ? 'Please allow Do Not Disturb access so I can enable silent mode.'
            : 'Phone set to silent mode.',
      );
    }
    if (RegExp(r'\b(vibrate mode|set (?:phone|ringer) to vibrate)\b').hasMatch(norm)) {
      await phoneBrain.setRingerMode('vibrate');
      return const StepRouteOutput(tier: 'tier1', spokenResponse: 'Phone set to vibrate mode.');
    }
    if (RegExp(r'\b(normal mode|ring mode|unmute|sound on)\b').hasMatch(norm)) {
      await phoneBrain.setRingerMode('normal');
      return const StepRouteOutput(tier: 'tier1', spokenResponse: 'Phone set to normal ring mode.');
    }
    final brightnessMatch = RegExp(
      r'\b(?:set\s+)?brightness\s+(?:to\s+)?(\d{1,3})\s*%?\b',
    ).firstMatch(norm);
    if (brightnessMatch != null) {
      final pct = int.parse(brightnessMatch.group(1)!).clamp(0, 100);
      final res = await phoneBrain.setBrightness(pct);
      return StepRouteOutput(
        tier: 'tier1',
        spokenResponse: res == 'NEEDS_WRITE_SETTINGS'
            ? 'Please enable Modify System Settings for JARVIS so I can adjust brightness.'
            : (res.startsWith('OK:')
                ? 'Brightness set to $pct percent.'
                : 'Could not change brightness.'),
      );
    }
    if (RegExp(r'\b(brightness up|increase brightness|brighter)\b').hasMatch(norm)) {
      final current = await phoneBrain.getBrightness();
      final next = ((current >= 0 ? current : 50) + 20).clamp(5, 100);
      final res = await phoneBrain.setBrightness(next);
      return StepRouteOutput(
        tier: 'tier1',
        spokenResponse: res == 'NEEDS_WRITE_SETTINGS'
            ? 'Please enable Modify System Settings for JARVIS to change brightness.'
            : 'Brightness set to $next percent.',
      );
    }
    if (RegExp(r'\b(brightness down|decrease brightness|dim screen|dimmer)\b').hasMatch(norm)) {
      final current = await phoneBrain.getBrightness();
      final next = ((current >= 0 ? current : 50) - 20).clamp(5, 100);
      final res = await phoneBrain.setBrightness(next);
      return StepRouteOutput(
        tier: 'tier1',
        spokenResponse: res == 'NEEDS_WRITE_SETTINGS'
            ? 'Please enable Modify System Settings for JARVIS to change brightness.'
            : 'Brightness set to $next percent.',
      );
    }
    if (RegExp(r'\b(turn on|enable)\s+(?:the\s+)?auto[\s-]?brightness\b').hasMatch(norm)) {
      final res = await phoneBrain.setAutoBrightness(true);
      return StepRouteOutput(
        tier: 'tier1',
        spokenResponse: res == 'NEEDS_WRITE_SETTINGS'
            ? 'Please enable Modify System Settings for JARVIS.'
            : 'Auto-brightness turned on.',
      );
    }
    if (RegExp(r'\b(turn off|disable)\s+(?:the\s+)?auto[\s-]?brightness\b').hasMatch(norm)) {
      final res = await phoneBrain.setAutoBrightness(false);
      return StepRouteOutput(
        tier: 'tier1',
        spokenResponse: res == 'NEEDS_WRITE_SETTINGS'
            ? 'Please enable Modify System Settings for JARVIS.'
            : 'Auto-brightness turned off.',
      );
    }
    if (RegExp(r'\b(turn on|enable)\s+(?:the\s+)?(?:auto[\s-]?rotate|rotation)\b').hasMatch(norm)) {
      final res = await phoneBrain.setAutoRotate(true);
      return StepRouteOutput(
        tier: 'tier1',
        spokenResponse: res == 'NEEDS_WRITE_SETTINGS'
            ? 'Please enable Modify System Settings for JARVIS.'
            : 'Auto-rotate turned on.',
      );
    }
    if (RegExp(r'\b(turn off|disable)\s+(?:the\s+)?(?:auto[\s-]?rotate|rotation)\b').hasMatch(norm)) {
      final res = await phoneBrain.setAutoRotate(false);
      return StepRouteOutput(
        tier: 'tier1',
        spokenResponse: res == 'NEEDS_WRITE_SETTINGS'
            ? 'Please enable Modify System Settings for JARVIS.'
            : 'Auto-rotate turned off.',
      );
    }
    final timeoutMatch = RegExp(
      r'\bset\s+screen\s+timeout\s+(?:to\s+)?(\d+)\s*(seconds?|secs?|s|minutes?|mins?|m)?\b',
    ).firstMatch(norm);
    if (timeoutMatch != null) {
      final amount = int.parse(timeoutMatch.group(1)!);
      final unit = (timeoutMatch.group(2) ?? 's').toLowerCase();
      final seconds = unit.startsWith('m') ? amount * 60 : amount;
      final res = await phoneBrain.setScreenTimeout(seconds);
      return StepRouteOutput(
        tier: 'tier1',
        spokenResponse: res == 'NEEDS_WRITE_SETTINGS'
            ? 'Please enable Modify System Settings for JARVIS.'
            : 'Screen timeout updated.',
      );
    }
    final timerMatch = RegExp(
      r'\bset\s+(?:a\s+)?timer\s+(?:for\s+)?(\d+)\s*(seconds?|secs?|s|minutes?|mins?|m|hours?|hrs?|h)\b',
    ).firstMatch(norm);
    if (timerMatch != null) {
      final amount = int.parse(timerMatch.group(1)!);
      final unit = timerMatch.group(2)!.toLowerCase();
      final seconds = unit.startsWith('h')
          ? amount * 3600
          : (unit.startsWith('m') ? amount * 60 : amount);
      final ok = await phoneBrain.setTimer(seconds: seconds);
      return StepRouteOutput(
        tier: 'tier1',
        spokenResponse: ok ? 'Timer set for $amount $unit.' : 'Could not set timer.',
      );
    }
    final dialMatch = RegExp(r'^(?:call|dial)\s+([0-9+*#\s-]{3,})$').firstMatch(norm);
    if (dialMatch != null) {
      final numStr = dialMatch.group(1)!.trim();
      final ok = await phoneBrain.dialNumber(numStr);
      return StepRouteOutput(
        tier: 'tier1',
        spokenResponse: ok ? 'Opening dialer for $numStr.' : 'Could not open dialer.',
      );
    }
    if (RegExp(r'\bvolume\s+up\b|\blouder\b').hasMatch(norm)) {
      debugPrint('ROUTE: tier=tier1 action=adjustVolume(+1)');
      await phoneBrain.adjustVolume(1);
      debugPrint('ACTION_EXECUTED: adjustVolume(+1)');
      return const StepRouteOutput(tier: 'tier1', spokenResponse: 'Volume up.');
    }
    if (RegExp(r'\b(mute|silence|volume zero)\b').hasMatch(norm)) {
      debugPrint('ROUTE: tier=tier1 action=muteVolume');
      await phoneBrain.muteVolume();
      debugPrint('ACTION_EXECUTED: muteVolume()');
      return const StepRouteOutput(tier: 'tier1', spokenResponse: 'Volume muted.');
    }
    if (RegExp(r'\bvolume\s+down\b|\bquieter\b').hasMatch(norm)) {
      debugPrint('ROUTE: tier=tier1 action=adjustVolume(-1)');
      await phoneBrain.adjustVolume(-1);
      debugPrint('ACTION_EXECUTED: adjustVolume(-1)');
      return const StepRouteOutput(tier: 'tier1', spokenResponse: 'Volume down.');
    }
    if (norm.contains('battery')) {
      debugPrint('ROUTE: tier=tier1 action=getBatteryLevel');
      final level = await phoneBrain.getBatteryLevel();
      debugPrint('ACTION_EXECUTED: getBatteryLevel=$level');
      return StepRouteOutput(tier: 'tier1', spokenResponse: 'Battery is at $level percent.');
    }

    // Tier 1: Local device time & today's date
    if (RegExp(r'\b(whats\s+(?:the\s+)?(?:current\s+)?time|what\s+is\s+(?:the\s+)?(?:current\s+)?time|time is it|tell me the time|current time|time now|what time)\b').hasMatch(norm) || norm == 'time') {
      final now = DateTime.now();
      final hour12 = now.hour % 12 == 0 ? 12 : now.hour % 12;
      final minute = now.minute.toString().padLeft(2, '0');
      final suffix = now.hour >= 12 ? 'PM' : 'AM';
      debugPrint('ROUTE: tier=tier1 action=get_time');
      debugPrint('ACTION_EXECUTED: get_time()');
      return StepRouteOutput(tier: 'tier1', spokenResponse: 'It is $hour12:$minute $suffix.');
    }
    if (RegExp(r'\b(whats\s+(?:todays\s+|the\s+|current\s+)?(?:date|day)|what\s+is\s+(?:todays\s+|the\s+|current\s+)?(?:date|day)|what\s+(?:day|date)\s+is\s+it|todays\s+date|today\s+date|date today|day today|tell me the date|what day is today|current date|date is it)\b').hasMatch(norm) || norm == 'date' || norm == 'today') {
      final now = DateTime.now();
      const weekdays = <String>['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
      const months = <String>['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
      final formatted = '${weekdays[now.weekday - 1]}, ${months[now.month - 1]} ${now.day}, ${now.year}';
      debugPrint('ROUTE: tier=tier1 action=get_date');
      debugPrint('ACTION_EXECUTED: get_date()');
      return StepRouteOutput(tier: 'tier1', spokenResponse: 'Today is $formatted.');
    }

    // Tier 1: Wait pacing for multi-commands
    final waitMatch = RegExp(r'\bwait\s+(\d+)\s*(?:second|seconds|sec|s)?\b').firstMatch(norm);
    if (waitMatch != null) {
      final secs = int.tryParse(waitMatch.group(1)!) ?? 1;
      return StepRouteOutput(
        tier: 'tier1',
        spokenResponse: 'Waiting $secs seconds.',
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
      debugPrint('ACTION_EXECUTED: openAccessibilitySettings()=$opened');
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
    if (RegExp(r'\b(start skydive|skydive mode|watch my screen|share my screen)\b').hasMatch(norm) ||
        norm == 'skydive') {
      if (onStartSkydive != null) {
        final msg = await onStartSkydive!();
        return StepRouteOutput(tier: 'skydive', spokenResponse: msg);
      }
    }
    if (RegExp(r'\b(stop skydive|stop watching screen|stop watching)\b').hasMatch(norm)) {
      if (onStopSkydive != null) {
        final msg = await onStopSkydive!();
        return StepRouteOutput(tier: 'skydive', spokenResponse: msg);
      }
    }
    if (RegExp(r'\b(change overlay color|switch overlay color|next overlay color)\b').hasMatch(norm) ||
        RegExp(r'\boverlay color\b').hasMatch(norm)) {
      if (onCycleSkydiveColor != null) {
        final msg = await onCycleSkydiveColor!(norm);
        return StepRouteOutput(tier: 'skydive', spokenResponse: msg);
      }
    }

    // Tier 1: Automatic multi-step settings toggle (100% offline: openAnySetting -> 600ms -> inspect -> tapText -> verify)
    final toggleMatch = RegExp(
      r'^(turn on|turn off|enable|disable|switch on|switch off)\s+(?:the\s+)?(.+)$',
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
        debugPrint('ROUTE: tier=tier1 action=autoToggleSetting($matchedKey, on=$turnOn)');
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
      r'^(?:open|show|go to|launch|set)\s+',
    ).hasMatch(norm);
    final isExactSettingPhrase = RegExp(
      r'^(?:wi[\s-]?fi|wifi panel|internet panel|internet|volume panel|sound panel|nfc panel|nfc|cast|screen mirror|vpn|night light|eye comfort|bluetooth|hotspot|tethering|mobile data|cellular|network|airplane mode|flight mode|display|brightness|auto rotate|screen timeout|dark mode|battery|power saver|storage|sound|volume|vibration|do not disturb|dnd|apps|permissions|privacy|accessibility|captions|location|security|biometrics|date and time|date|time settings|language|keyboard|default apps|accounts|wallpaper|developer options|notifications|about phone|settings)(?:\s+settings)?$',
    ).hasMatch(norm);
    final settingMatch = isExplicitSettingIntent
        ? RegExp(
            r'\b(wifi panel|wi[\s-]?fi|internet panel|internet|volume panel|sound panel|nfc panel|nfc|cast|screen mirror|vpn|night light|eye comfort|bluetooth|hotspot|tethering|mobile data|cellular|network|airplane mode|flight mode|display|brightness|auto rotate|screen timeout|dark mode|battery saver|power saver|battery|storage|sound settings|sound|vibration|do not disturb|dnd|apps settings|app settings|permissions|privacy|accessibility|captions|location|security|biometrics|date and time|language|keyboard|default apps|accounts|wallpaper|developer options|notifications|about phone|settings)\b',
          ).firstMatch(norm)
        : (isExactSettingPhrase ? RegExp(r'^(.+)$').firstMatch(norm) : null);
    if (settingMatch != null) {
      final settingQuery = settingMatch.group(1)!.trim();
      final healer = selfHealer;
      if (healer != null) {
        final healed = await healer.healOpenSetting(settingQuery);
        if (healed.success) {
          await JarvisDatabase.incrementPhoneSkillSuccess('open_${settingQuery.replaceAll(' ', '_')}_settings');
        } else if (healed.suggestedQuestion != null && !healed.aborted) {
          onHealingFollowup?.call(rawStep, healed.suggestedQuestion!, healed.missingPermission);
        }
        debugPrint('ACTION_EXECUTED: healOpenSetting($settingQuery)=${healed.output}');
        return StepRouteOutput(tier: 'healed', spokenResponse: healed.spokenMessage);
      }
      final openResult = await phoneBrain.openAnySetting(settingQuery);
      final opened = openResult.startsWith('OPENED:');
      if (opened) {
        await JarvisDatabase.incrementPhoneSkillSuccess('open_${settingQuery.replaceAll(' ', '_')}_settings');
      }
      debugPrint('ACTION_EXECUTED: openAnySetting($settingQuery)=$openResult');
      return StepRouteOutput(
        tier: 'tier1',
        spokenResponse: opened
            ? 'Opening $settingQuery settings.'
            : 'Could not open $settingQuery settings.',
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
    final tapMatch = RegExp(r'^(?:tap|click|press)\s+(.+)$').firstMatch(norm);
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
        spokenResponse: tapped ? 'Tapped $label.' : 'Could not find $label on screen.',
      );
    }
    final typeMatch = RegExp(r'^type\s+(.+)$').firstMatch(norm);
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
        spokenResponse: typed ? 'Typed $text.' : 'No editable input field found.',
      );
    }

    // Tier 1: Dynamic App Launching (zero hardcoded app lists — queries PackageManager)
    final openMatch = RegExp(r'^(?:open|launch|start)\s+(.+)$').firstMatch(norm);
    if (openMatch != null) {
      final appQuery = openMatch
          .group(1)!
          .trim()
          .replaceFirst(RegExp(r'^(?:the|my)\s+'), '')
          .replaceFirst(RegExp(r'\s+app$'), '')
          .trim();
      debugPrint('ROUTE: tier=tier1 action=openAnyApp($appQuery)');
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
        debugPrint('ACTION_EXECUTED: healOpenApp($appQuery)=${healed.output}');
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
      debugPrint('ACTION_EXECUTED: openAnyApp($appQuery)=$openResult');
      return StepRouteOutput(
        tier: 'tier1',
        spokenResponse: launched
            ? 'Opening $displayName.'
            : 'Could not find $appQuery on this device.',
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
      debugPrint('ROUTE: tier=tier2 action=knowledge_recall hits=${cached.hitCount}');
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
}