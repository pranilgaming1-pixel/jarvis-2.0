import 'package:flutter/foundation.dart';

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
        r'^(?:(?:hey|hi|ok|okay)\s+)?(?:jarvis|jar\s+vis|chavis|service)[\s,!.:;-]*',
        caseSensitive: false,
      ),
      '',
    );
    final quoted = <String>[];
    final masked = cleaned.replaceAllMapped(
      RegExp(r'"([^"]*)"' '|' r"'([^']*)'"),
      (match) {
        final token = '__JARVIS_Q${quoted.length}__';
        quoted.add(match.group(0) ?? '');
        return token;
      },
    );

    final parts = masked
        .split(RegExp(
          r'\s*(?:;|\band\s+then\b|\bafter\s+that\b|\bthen\b|\balso\b|\band\b|,)\s*',
          caseSensitive: false,
        ))
        .map((s) => s.trim())
        .where((s) => s.isNotEmpty)
        .toList();

    return parts.map((part) {
      return part.replaceAllMapped(
        RegExp(r'__JARVIS_Q(\d+)__'),
        (m) => quoted[int.parse(m.group(1)!)],
      );
    }).toList();
  }

  Future<List<String>> executeTranscript(String transcript) async {
    if (gate.hasPending) {
      return _handlePendingGate(transcript);
    }

    final steps = splitCommands(transcript);
    debugPrint('MULTI_CMD_STEPS: $steps');
    return _runStepQueue(steps);
  }

  Future<List<String>> _handlePendingGate(String reply) async {
    final decision = gate.classifyReply(reply);
    if (decision == GateDecision.unclear) {
      final pending = gate.pending!;
      debugPrint('MULTI_CMD_PAUSED: awaiting_reply=${pending.label}');
      return <String>[
        'Please say yes, no, skip, or cancel all for: ${pending.label}.',
      ];
    }

    final action = gate.takePending()!;
    final replies = <String>[];

    if (decision == GateDecision.cancelAll) {
      debugPrint('MULTI_CMD_DONE: cancelled_all');
      return <String>['Cancelled all queued actions.'];
    } else if (decision == GateDecision.cancel) {
      replies.add('Cancelled ${action.label}.');
    } else if (decision == GateDecision.skip) {
      replies.add('Skipped ${action.label}.');
    } else if (decision == GateDecision.confirm) {
      final outcome = await action.execute();
      debugPrint('ACTION_EXECUTED: confirmed=${action.label}');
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
      debugPrint('MULTI_CMD_RUN: ${i + 1}/${steps.length} "$step"');

      final result = await router.routeStep(
        step,
        remainingSteps: steps.sublist(i + 1),
      );

      replies.add(result.spokenResponse);
      if (result.pausedForConfirmation) {
        debugPrint('MULTI_CMD_PAUSED: step=${i + 1} remaining=${steps.length - i - 1}');
        return replies;
      }

      if (result.waitDuration != null) {
        await Future<void>.delayed(result.waitDuration!);
      }
    }

    debugPrint('MULTI_CMD_DONE: completed=${steps.length}');
    return replies;
  }
}