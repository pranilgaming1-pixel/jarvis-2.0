import '../phone/phone_brain.dart';
import '../response/jarvis_response_engine.dart';
import '../services/confirmation_gate.dart';
import '../social/universal_app_bridge.dart';
import 'agent_executor.dart';
import 'agent_planner.dart';
import 'autonomous_skill_brain.dart';
import 'autonomous_web_learner.dart';
import 'brain_memory_store.dart';
import 'jarvis_brain_engine.dart';
import 'tool_registry.dart';

class JarvisCoreBrain {
  final JarvisBrainEngine brainEngine;
  final BrainMemoryStore memoryStore;
  final ToolRegistry toolRegistry;
  final AgentPlanner planner;
  final AgentExecutor executor;
  final ConfirmationGate gate;
  final JarvisResponseEngine responseEngine;
  final UniversalAppBridge socialBridge;

  JarvisCoreBrain._({
    required this.brainEngine,
    required this.memoryStore,
    required this.toolRegistry,
    required this.planner,
    required this.executor,
    required this.gate,
    required this.responseEngine,
    required this.socialBridge,
  });

  factory JarvisCoreBrain.create({
    required PhoneBrain phoneBrain,
    required UniversalAppBridge socialBridge,
    required JarvisBrainEngine brainEngine,
    required AutonomousWebLearner webLearner,
    AutonomousSkillBrain? skillBrain,
    required ConfirmationGate gate,
    required JarvisResponseEngine responseEngine,
    BrainReasoner? customReasoner,
  }) {
    final memoryStore = BrainMemoryStore();
    final toolRegistry = ToolRegistry.createDefault(
      phoneBrain: phoneBrain,
      socialBridge: socialBridge,
      brainEngine: brainEngine,
      memoryStore: memoryStore,
      webLearner: webLearner,
      skillBrain: skillBrain,
    );
    final planner = AgentPlanner(reasoner: customReasoner);
    final executor = AgentExecutor(
      tools: toolRegistry,
      memoryStore: memoryStore,
      gate: gate,
    );

    return JarvisCoreBrain._(
      brainEngine: brainEngine,
      memoryStore: memoryStore,
      toolRegistry: toolRegistry,
      planner: planner,
      executor: executor,
      gate: gate,
      responseEngine: responseEngine,
      socialBridge: socialBridge,
    );
  }

  Future<JarvisResponsePayload> handleUtterance(
    String utterance, {
    void Function(JarvisStatusCue cue)? onCueChanged,
  }) async {
    final startedMs = DateTime.now().millisecondsSinceEpoch;
    final clean = utterance.trim();
    if (clean.isEmpty) {
      return responseEngine.emptyTranscript(silent: true);
    }

    await memoryStore.appendTurn(role: 'user', content: clean, route: 'input');

    // 1. Confirmation gate resolution takes top priority when awaiting verbal approval.
    if (gate.hasPending) {
      final decision = gate.classifyReply(clean);
      if (decision == GateDecision.unclear) {
        return responseEngine.confirmationPrompt(actionLabel: gate.pending!.label);
      }
      final pending = gate.takePending()!;
      final ctx = (await memoryStore.loadWorkingContext()).copyWith(clearPending: true);
      await memoryStore.saveWorkingContext(ctx);

      String text;
      JarvisResponseOutcome outcome;
      if (decision == GateDecision.confirm) {
        text = await pending.execute();
        outcome = JarvisResponseOutcome.executed;
      } else if (decision == GateDecision.skip) {
        text = 'Skipped ${pending.label}.';
        outcome = JarvisResponseOutcome.skipped;
      } else {
        text = 'Cancelled ${pending.label}.';
        outcome = JarvisResponseOutcome.cancelled;
      }

      await memoryStore.appendTurn(role: 'assistant', content: text, route: 'gate');
      return responseEngine.buildReply(
        text: text,
        route: 'gate',
        outcome: outcome,
        latencyMs: DateTime.now().millisecondsSinceEpoch - startedMs,
      );
    }

    // 2. OBSERVE: build compact context window (turns + screen nodes + unread + KB + lessons).
    onCueChanged?.call(JarvisStatusCue.runningLocally);
    List<String> screenNodes = const <String>[];
    try {
      final rawNodes = await socialBridge.dumpUiNodes();
      screenNodes = rawNodes
          .map((n) => (n['text'] as String? ?? '').trim())
          .where((t) => t.isNotEmpty)
          .take(20)
          .toList();
    } catch (_) {
      // Accessibility may be disabled; planner proceeds gracefully.
    }

    final context = await memoryStore.buildContextWindow(
      utterance: clean,
      activeScreenNodes: screenNodes,
    );

    // 3. THINK: plan typed tool calls with working_context follow-up support.
    final plan = await planner.buildPlan(utterance: clean, context: context);
    if (plan.isEmpty) {
      final fallback = await toolRegistry.invoke(
        ToolCall(name: 'web_learn', args: <String, dynamic>{'query': clean}),
      );
      await memoryStore.appendTurn(
        role: 'assistant',
        content: fallback.summary,
        route: fallback.ok ? 'tier3_web' : 'tier3_offline',
      );
      return responseEngine.buildReply(
        text: fallback.summary,
        route: fallback.ok ? 'tier3_web' : 'tier3_offline',
        outcome: fallback.ok
            ? JarvisResponseOutcome.answered
            : JarvisResponseOutcome.queuedOffline,
        latencyMs: DateTime.now().millisecondsSinceEpoch - startedMs,
      );
    }

    // 4. ACT & VERIFY: execute plan through closed loop with self-correction.
    final turnResult = await executor.executePlan(
      plan: plan,
      currentContext: context.workingContext,
    );

    final elapsedMs = DateTime.now().millisecondsSinceEpoch - startedMs;
    await memoryStore.appendTurn(
      role: 'assistant',
      content: turnResult.spokenReply,
      route: turnResult.route,
    );

    if (turnResult.pausedForConfirmation) {
      return responseEngine.confirmationPrompt(
        actionLabel: turnResult.confirmationLabel ?? 'action',
        latencyMs: elapsedMs,
      );
    }

    final spoken = turnResult.executedActions.length > 1 && turnResult.verifiedFailures.isEmpty
        ? responseEngine.summarizeMultiSteps(turnResult.spokenReply.split(RegExp(r'(?<=[.!?])\s+')))
        : turnResult.spokenReply;

    return responseEngine.buildReply(
      text: spoken,
      route: turnResult.route,
      outcome: turnResult.verifiedFailures.isEmpty
          ? JarvisResponseOutcome.executed
          : JarvisResponseOutcome.error,
      latencyMs: elapsedMs,
    );
  }
}