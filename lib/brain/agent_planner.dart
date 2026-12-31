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
      if (RegExp(r'^(reply|respond|text back|message back)\b').hasMatch(norm)) {
        final target = context.workingContext.lastRecipient ?? 'last sender';
        final app = context.workingContext.lastApp ?? 'WhatsApp';
        final quoted = RegExp(r'"([^"]*)"' '|' r"'([^']*)'").firstMatch(rawStep);
        final body = quoted?.group(1) ?? quoted?.group(2) ?? rawStep.replaceFirst(RegExp(r'^(reply|respond)(\s+to\s+\w+)?(\s+saying)?\s*', caseSensitive: false), '').trim();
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
      if (RegExp(r'^(send|dm|post|message)\b').hasMatch(norm)) {
        final quoted = RegExp(r'"([^"]*)"' '|' r"'([^']*)'").firstMatch(rawStep);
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
      if (RegExp(r'\b(turn on|enable)\s+(the\s+)?(flashlight|torch|light)\b').hasMatch(norm) || norm == 'flashlight on') {
        calls.add(const ToolCall(name: 'set_torch', args: <String, dynamic>{'enabled': true}));
        continue;
      }
      if (RegExp(r'\b(turn off|disable)\s+(the\s+)?(flashlight|torch|light)\b').hasMatch(norm) || norm == 'flashlight off') {
        calls.add(const ToolCall(name: 'set_torch', args: <String, dynamic>{'enabled': false}));
        continue;
      }
      if (RegExp(r'\b(volume up|louder|turn up volume)\b').hasMatch(norm)) {
        calls.add(const ToolCall(name: 'set_volume', args: <String, dynamic>{'delta': 1}));
        continue;
      }
      if (RegExp(r'\b(mute|silence|volume zero)\b').hasMatch(norm)) {
        calls.add(const ToolCall(name: 'set_volume', args: <String, dynamic>{'mute': true}));
        continue;
      }
      if (RegExp(r'\b(volume down|quieter|turn down volume)\b').hasMatch(norm)) {
        calls.add(const ToolCall(name: 'set_volume', args: <String, dynamic>{'delta': -1}));
        continue;
      }
      if (norm.contains('battery')) {
        calls.add(const ToolCall(name: 'get_battery'));
        continue;
      }
      if (RegExp(r'\b(whats\s+(?:the\s+)?(?:current\s+)?time|what\s+is\s+(?:the\s+)?(?:current\s+)?time|time is it|tell me the time|current time|time now|what time)\b').hasMatch(norm) || norm == 'time') {
        calls.add(const ToolCall(name: 'get_time'));
        continue;
      }
      if (RegExp(r'\b(whats\s+(?:todays\s+|the\s+|current\s+)?(?:date|day)|what\s+is\s+(?:todays\s+|the\s+|current\s+)?(?:date|day)|what\s+(?:day|date)\s+is\s+it|todays\s+date|today\s+date|date today|day today|tell me the date|what day is today|current date|date is it)\b').hasMatch(norm) || norm == 'date' || norm == 'today') {
        calls.add(const ToolCall(name: 'get_date'));
        continue;
      }
      if (RegExp(r'\block\s+(the\s+)?(screen|phone)\b').hasMatch(norm)) {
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
      if (RegExp(r'\b(go home|home screen)\b').hasMatch(norm)) {
        calls.add(const ToolCall(name: 'press_global', args: <String, dynamic>{'action': 'HOME'}));
        continue;
      }
      if (RegExp(r'\b(go back|back)\b').hasMatch(norm)) {
        calls.add(const ToolCall(name: 'press_global', args: <String, dynamic>{'action': 'BACK'}));
        continue;
      }

      // Contextual scroll ("scroll down more", "keep scrolling")
      if (RegExp(r'\bscroll\s+(down|up)\b|\bscroll\s+more\b').hasMatch(norm)) {
        final dir = norm.contains('up') ? 'up' : 'down';
        calls.add(ToolCall(name: 'scroll', args: <String, dynamic>{'direction': dir}));
        continue;
      }

      // Social inbox
      if (RegExp(r'\b(unread|messages|notifications|inbox)\b').hasMatch(norm)) {
        calls.add(const ToolCall(name: 'read_notifications'));
        continue;
      }

      // Open / Launch any app (with wait_for_app pacing)
      final openMatch = RegExp(r'^(?:open|launch|start)\s+(.+)$').firstMatch(norm);
      if (openMatch != null) {
        final requested = openMatch
            .group(1)!
            .trim()
            .replaceFirst(RegExp(r'^(?:the|my)\s+'), '')
            .replaceFirst(RegExp(r'\s+app$'), '')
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
      final clickMatch = RegExp(r'^(?:tap|click|press)\s+(.+)$').firstMatch(norm);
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
      RegExp(r'^(?:(?:hey|hi|ok|okay)\s+)?(?:jarvis|jar\s+vis|chavis|service)[\s,!.:;-]*', caseSensitive: false),
      '',
    );
    final quoted = <String>[];
    final masked = withoutWake.replaceAllMapped(RegExp(r'"([^"]*)"' '|' r"'([^']*)'"), (m) {
      final token = '__Q${quoted.length}__';
      quoted.add(m.group(0) ?? '');
      return token;
    });
    return masked
        .split(RegExp(r'\s*(?:;|\band\s+then\b|\bafter\s+that\b|\bthen\b|\balso\b|\band\b|,)\s*', caseSensitive: false))
        .map((s) => s.trim())
        .where((s) => s.isNotEmpty)
        .map((s) => s.replaceAllMapped(RegExp(r'__Q(\d+)__'), (m) => quoted[int.parse(m.group(1)!)]))
        .toList();
  }

  String _normalize(String input) {
    var out = input
        .toLowerCase()
        .replaceAll(RegExp(r"['’`]+"), '')
        .replaceAll(RegExp(r'[.!?,;:]+'), ' ')
        .replaceAll(RegExp(r'\s+'), ' ')
        .trim();
    final prefixes = <RegExp>[
      RegExp(r'^(hey|hi|ok|okay)\s+jarvis\s*'),
      RegExp(r'^(jarvis|jar\s+vis|chavis|service)\s*'),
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