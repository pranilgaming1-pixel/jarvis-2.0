import '../brain/jarvis_brain_engine.dart';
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
    if (RegExp(r'\b(unread|messages|notifications|inbox)\b').hasMatch(normalized)) {
      final unread = await brain.readAndMarkUnreadSocial();
      if (unread.isEmpty) {
        return const SocialRouteResult(
          handled: true,
          response: 'You have no unread messages.',
        );
      }
      final summary = unread
          .map((m) => '${m.sender} on ${m.appName} says "${m.text}"')
          .join('. ');
      return SocialRouteResult(
        handled: true,
        response: 'You have ${unread.length} unread messages: $summary.',
      );
    }

    if (RegExp(r'\bscroll\s+(down|up)\b').hasMatch(normalized)) {
      final dir = normalized.contains('up') ? 'up' : 'down';
      final ok = await bridge.scrollScreen(direction: dir);
      return SocialRouteResult(
        handled: true,
        response: ok ? 'Scrolling $dir.' : 'Enable Accessibility Service to scroll.',
      );
    }

    if (RegExp(r'^(send|reply|post|dm|message)\b').hasMatch(normalized)) {
      final quotedMatch = RegExp(r'"([^"]*)"' '|' r"'([^']*)'").firstMatch(rawStep);
      final draft = quotedMatch?.group(1) ?? quotedMatch?.group(2) ?? rawStep;
      final prompt = gate.requestConfirmation(
        actionLabel: 'Send message "$draft"',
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
}