import '../social/universal_app_bridge.dart';
import 'brain_memory_store.dart';
import 'tool_registry.dart';

class AgentPlan {
  final List<ToolCall> steps;
  final String? conversationalAnswer;
  final String? updatedLastApp;
  final String? updatedLastRecipient;
  final String? updatedLastTopic;

  const AgentPlan({
    required this.steps,
    this.conversationalAnswer,
    this.updatedLastApp,
    this.updatedLastRecipient,
    this.updatedLastTopic,
  });

  bool get isEmpty => steps.isEmpty && (conversationalAnswer == null || conversationalAnswer!.isEmpty);
}

/// Pluggable reasoner interface.
/// Ships with OfflineRuleReasoner (zero API keys). An optional on-device or
/// remote LLM adapter can implement this interface later without changing execution.
abstract class BrainReasoner {
  Future<AgentPlan> plan({
    required String utterance,
    required BrainContextWindow context,
  });
}

class OfflineRuleReasoner implements BrainReasoner {
  @override
  Future<AgentPlan> plan({
    required String utterance,
    required BrainContextWindow context,
  }) async {
    final segments = _splitSteps(utterance);
    final calls = <ToolCall>[];
    String? nextApp;
    String? nextRecipient;
    String? nextTopic;

    for (final rawStep in segments) {
      final norm = _normalize(rawStep);
      if (norm.isEmpty) continue;

      // Contextual follow-up: "reply to him/her/them" using working_context
      if (RegExp(r'^(reply|respond|text back|message back)').hasMatch(norm)) {
        final target = context.workingContext.lastRecipient ?? 'last sender';
        final app = context.workingContext.lastApp ?? 'WhatsApp';
        final quoted = RegExp(r'"([^"]*)"|'([^']*)'').firstMatch(rawStep);
        final body = quoted?.group(1) ?? quoted?.group(2) ?? rawStep.replaceFirst(RegExp(r'^(reply|respond)(s+tos+w+)?(s+saying)?s*', caseSensitive: false), '').trim();
        nextApp = app;
        nextRecipient = target;
        calls.add(ToolCall(name: 'open_app', args: <String, dynamic>{'app': app}));
        calls.add(ToolCall(
          name: 'wait_for_app',
          args: <String, dynamic>{
            'package': UniversalAppBridge.fuzzyAliases[app.toLowerCase()] ?? app,
          },
        ));
        calls.add(ToolCall(
          name: 'type_text',
          args: <String, dynamic>{'text': body.isEmpty ? 'On it.' : body},
          requiresConfirmation: true,
          confirmationLabel: 'Reply to $target on $app: "$body"',
        ));
        continue;
      }

      // Destructive send / DM / post
      if (RegExp(r'^(send|dm|post|message)').hasMatch(norm)) {
        final quoted = RegExp(r'"([^"]*)"|'([^']*)'').firstMatch(rawStep);
        final body = quoted?.group(1) ?? quoted?.group(2) ?? rawStep;
        calls.add(ToolCall(
          name: 'type_text',
          args: <String, dynamic>{'text': body},
          requiresConfirmation: true,
          confirmationLabel: 'Send message "$body"',
        ));
        continue;
      }

      // Hardware / System
      if (RegExp(r'(turn on|enable)s+(thes+)?(flashlight|torch|light)').hasMatch(norm) || norm == 'flashlight on') {
        calls.add(const ToolCall(name: 'set_torch', args: <String, dynamic>{'enabled': true}));
        continue;
      }
      if (RegExp(r'(turn off|disable)s+(thes+)?(flashlight|torch|light)').hasMatch(norm) || norm == 'flashlight off') {
        calls.add(const ToolCall(name: 'set_torch', args: <String, dynamic>{'enabled': false}));
        continue;
      }
      if (RegExp(r'(volume up|louder|turn up volume)').hasMatch(norm)) {
        calls.add(const ToolCall(name: 'set_volume', args: <String, dynamic>{'delta': 1}));
        continue;
      }
      if (RegExp(r'(mute|silence|volume zero)').hasMatch(norm)) {
        calls.add(const ToolCall(name: 'set_volume', args: <String, dynamic>{'mute': true}));
        continue;
      }
      if (RegExp(r'(volume down|quieter|turn down volume)').hasMatch(norm)) {
        calls.add(const ToolCall(name: 'set_volume', args: <String, dynamic>{'delta': -1}));
        continue;
      }
      if (norm.contains('battery')) {
        calls.add(const ToolCall(name: 'get_battery'));
        continue;
      }
      if (RegExp(r'(whatss+(?:thes+)?(?:currents+)?time|whats+iss+(?:thes+)?(?:currents+)?time|time is it|tell me the time|current time|time now|what time)').hasMatch(norm) || norm == 'time') {
        calls.add(const ToolCall(name: 'get_time'));
        continue;
      }
      if (RegExp(r'(whatss+(?:todayss+|thes+|currents+)?(?:date|day)|whats+iss+(?:todayss+|thes+|currents+)?(?:date|day)|whats+(?:day|date)s+iss+it|todayss+date|todays+date|date today|day today|tell me the date|what day is today|current date|date is it)').hasMatch(norm) || norm == 'date' || norm == 'today') {
        calls.add(const ToolCall(name: 'get_date'));
        continue;
      }
      if (RegExp(r'locks+(thes+)?(screen|phone)').hasMatch(norm)) {
        calls.add(const ToolCall(
          name: 'press_global',
          args: <String, dynamic>{'action': 'LOCK_SCREEN'},
          requiresConfirmation: true,
          confirmationLabel: 'Lock screen',
        ));
        continue;
      }
      if (norm.contains('screenshot')) {
        calls.add(const ToolCall(name: 'press_global', args: <String, dynamic>{'action': 'TAKE_SCREENSHOT'}));
        continue;
      }
      if (RegExp(r'(go home|home screen)').hasMatch(norm)) {
        calls.add(const ToolCall(name: 'press_global', args: <String, dynamic>{'action': 'HOME'}));
        continue;
      }
      if (RegExp(r'(go back|back)').hasMatch(norm)) {
        calls.add(const ToolCall(name: 'press_global', args: <String, dynamic>{'action': 'BACK'}));
        continue;
      }

      // Contextual scroll ("scroll down more", "keep scrolling")
      if (RegExp(r'scrolls+(down|up)|scrolls+more').hasMatch(norm)) {
        final dir = norm.contains('up') ? 'up' : 'down';
        calls.add(ToolCall(name: 'scroll', args: <String, dynamic>{'direction': dir}));
        continue;
      }

      // Social inbox
      if (RegExp(r'(unread|messages|notifications|inbox)').hasMatch(norm)) {
        calls.add(const ToolCall(name: 'read_notifications'));
        continue;
      }

      // Open / Launch any app (with wait_for_app pacing)
      final openMatch = RegExp(r'^(?:open|launch|start)s+(.+)$').firstMatch(norm);
      if (openMatch != null) {
        final requested = openMatch
            .group(1)!
            .trim()
            .replaceFirst(RegExp(r'^(?:the|my)s+'), '')
            .replaceFirst(RegExp(r's+app$'), '')
            .trim();
        final resolvedApp = requested == 'it' ? (context.workingContext.lastApp ?? requested) : requested;
        final compact = resolvedApp.toLowerCase().replaceAll(RegExp(r'[^a-z0-9]'), '');
        final pkg = UniversalAppBridge.fuzzyAliases[resolvedApp.toLowerCase()] ??
            UniversalAppBridge.fuzzyAliases[compact];
        nextApp = resolvedApp;
        calls.add(ToolCall(name: 'open_app', args: <String, dynamic>{'app': resolvedApp}));
        if (pkg != null) {
          calls.add(ToolCall(name: 'wait_for_app', args: <String, dynamic>{'package': pkg}));
        }
        continue;
      }

      // Click visible text on screen
      final clickMatch = RegExp(r'^(?:tap|click|press)s+(.+)$').firstMatch(norm);
      if (clickMatch != null) {
        calls.add(ToolCall(name: 'click_text', args: <String, dynamic>{'text': clickMatch.group(1)!.trim()}));
        continue;
      }

      // Conversational / knowledge question fallback
      nextTopic = norm;
      calls.add(ToolCall(name: 'recall_knowledge', args: <String, dynamic>{'query': norm}));
    }

    return AgentPlan(
      steps: calls,
      updatedLastApp: nextApp,
      updatedLastRecipient: nextRecipient,
      updatedLastTopic: nextTopic,
    );
  }

  List<String> _splitSteps(String raw) {
    final withoutWake = raw.trim().replaceFirst(
      RegExp(r'^(?:(?:hey|hi|ok|okay)s+)?(?:jarvis|jars+vis|chavis|service)[s,!.:;-]*', caseSensitive: false),
      '',
    );
    final quoted = <String>[];
    final masked = withoutWake.replaceAllMapped(RegExp(r'"([^"]*)"|'([^']*)''), (m) {
      final token = '__Q${quoted.length}__';
      quoted.add(m.group(0) ?? '');
      return token;
    });
    return masked
        .split(RegExp(r's*(?:;|ands+then|afters+that|then|also|and|,)s*', caseSensitive: false))
        .map((s) => s.trim())
        .where((s) => s.isNotEmpty)
        .map((s) => s.replaceAllMapped(RegExp(r'__Q(d+)__'), (m) => quoted[int.parse(m.group(1)!)]))
        .toList();
  }

  String _normalize(String input) {
    var out = input
        .toLowerCase()
        .replaceAll(RegExp(r"['’`]+"), '')
        .replaceAll(RegExp(r'[.!?,;:]+'), ' ')
        .replaceAll(RegExp(r's+'), ' ')
        .trim();
    final prefixes = <RegExp>[
      RegExp(r'^(hey|hi|ok|okay)s+jarviss*'),
      RegExp(r'^(jarvis|jars+vis|chavis|service)s*'),
      RegExp(r'^(please|kindly)s+'),
      RegExp(r'^(can|could|would|will)s+yous+'),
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
}

class AgentPlanner {
  final BrainReasoner reasoner;

  AgentPlanner({BrainReasoner? reasoner})
      : reasoner = reasoner ?? OfflineRuleReasoner();

  Future<AgentPlan> buildPlan({
    required String utterance,
    required BrainContextWindow context,
  }) {
    return reasoner.plan(utterance: utterance, context: context);
  }
}