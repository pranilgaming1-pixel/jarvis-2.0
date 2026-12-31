import '../services/confirmation_gate.dart';
import 'agent_planner.dart';
import 'brain_memory_store.dart';
import 'tool_registry.dart';

class AgentTurnResult {
  final String spokenReply;
  final List<String> executedActions;
  final List<String> verifiedFailures;
  final WorkingContext updatedContext;
  final bool pausedForConfirmation;
  final String? confirmationLabel;
  final String route;

  const AgentTurnResult({
    required this.spokenReply,
    required this.executedActions,
    required this.verifiedFailures,
    required this.updatedContext,
    this.pausedForConfirmation = false,
    this.confirmationLabel,
    this.route = 'agent_loop',
  });
}

class AgentExecutor {
  final ToolRegistry tools;
  final BrainMemoryStore memoryStore;
  final ConfirmationGate gate;

  const AgentExecutor({
    required this.tools,
    required this.memoryStore,
    required this.gate,
  });

  Future<AgentTurnResult> executePlan({
    required AgentPlan plan,
    required WorkingContext currentContext,
  }) async {
    var nextCtx = currentContext.copyWith(
      lastApp: plan.updatedLastApp,
      lastRecipient: plan.updatedLastRecipient,
      lastTopic: plan.updatedLastTopic,
    );

    final executed = <String>[];
    final failures = <String>[];
    final spokenParts = <String>[];

    for (var i = 0; i < plan.steps.length; i++) {
      final call = plan.steps[i];
      final spec = tools.lookup(call.name);
      final needsConfirm = call.requiresConfirmation || (spec?.destructive ?? false);

      // Special case: non-destructive global actions (HOME, BACK, TAKE_SCREENSHOT) bypass lock gate.
      final isSafeGlobal = call.name == 'press_global' &&
          (call.args['action'] as String? ?? '').toUpperCase() != 'LOCK_SCREEN';

      if (needsConfirm && !isSafeGlobal) {
        final label = call.confirmationLabel ?? '${call.name} ${call.args}';
        final prompt = gate.requestConfirmation(
          actionLabel: label,
          onConfirmed: () async {
            final res = await tools.invoke(call);
            if (!res.ok) {
              await memoryStore.recordLesson(
                'tool_failure',
                'Confirmed ${call.name} failed: ${res.error ?? res.summary}',
              );
              return 'Could not complete $label: ${res.summary}';
            }
            return res.summary;
          },
        );
        nextCtx = nextCtx.copyWith(pendingConfirmation: label);
        await memoryStore.saveWorkingContext(nextCtx);
        return AgentTurnResult(
          spokenReply: prompt,
          executedActions: executed,
          verifiedFailures: failures,
          updatedContext: nextCtx,
          pausedForConfirmation: true,
          confirmationLabel: label,
          route: 'gate',
        );
      }

      // ACT
      var result = await tools.invoke(call);

      // VERIFY & SELF-CORRECT (retry once with alternative strategy)
      if (!result.ok && call.name == 'click_text') {
        await tools.invoke(const ToolCall(name: 'scroll', args: <String, dynamic>{'direction': 'down'}));
        result = await tools.invoke(call);
      }

      if (!result.ok && call.name == 'recall_knowledge') {
        final webResult = await tools.invoke(ToolCall(name: 'web_learn', args: call.args));
        result = webResult;
      }

      if (result.ok) {
        executed.add(call.name);
        spokenParts.add(result.summary);
        if (call.name == 'read_notifications') {
          final lastSender = result.data['lastSender'] as String?;
          final lastApp = result.data['lastApp'] as String?;
          nextCtx = nextCtx.copyWith(lastRecipient: lastSender, lastApp: lastApp);
        }
      } else {
        failures.add('${call.name}: ${result.error ?? result.summary}');
        await memoryStore.recordLesson(
          'execution_failure',
          'Step ${call.name}(${call.args}) failed (${result.error ?? "unknown"}). Avoid blind success reply.',
        );
        spokenParts.add(result.summary);
      }
    }

    nextCtx = nextCtx.copyWith(clearPending: true);
    await memoryStore.saveWorkingContext(nextCtx);

    final reply = spokenParts.isEmpty
        ? (plan.conversationalAnswer ?? 'Done.')
        : spokenParts.join(' ');

    return AgentTurnResult(
      spokenReply: reply,
      executedActions: executed,
      verifiedFailures: failures,
      updatedContext: nextCtx,
      route: failures.isEmpty ? 'agent_verified' : 'agent_partial_failure',
    );
  }
}