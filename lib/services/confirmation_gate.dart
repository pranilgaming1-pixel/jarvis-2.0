enum GateDecision {
  confirm,
  cancel,
  cancelAll,
  skip,
  unclear,
}

class PendingSensitiveAction {
  final String label;
  final Future<String> Function() execute;
  final List<String> remainingSteps;

  const PendingSensitiveAction({
    required this.label,
    required this.execute,
    this.remainingSteps = const <String>[],
  });
}

class ConfirmationGate {
  PendingSensitiveAction? _pending;

  bool get hasPending => _pending != null;
  PendingSensitiveAction? get pending => _pending;

  String requestConfirmation({
    required String actionLabel,
    required Future<String> Function() onConfirmed,
    List<String> remainingSteps = const <String>[],
  }) {
    _pending = PendingSensitiveAction(
      label: actionLabel,
      execute: onConfirmed,
      remainingSteps: remainingSteps,
    );
    return 'Confirm: $actionLabel. Say yes or no.';
  }

  GateDecision classifyReply(String transcript) {
    final norm = transcript
        .toLowerCase()
        .replaceAll(RegExp(r'[^a-z\s]'), ' ')
        .replaceAll(RegExp(r'\s+'), ' ')
        .trim();

    if (RegExp(r'^(cancel all|stop all|abort all|stop|abort)$').hasMatch(norm)) {
      return GateDecision.cancelAll;
    }
    if (RegExp(r'^(skip|skip it|skip this|next)$').hasMatch(norm)) {
      return GateDecision.skip;
    }
    if (RegExp(r'^(yes|yeah|yep|confirm|confirmed|okay|ok|do it|go ahead)$').hasMatch(norm)) {
      return GateDecision.confirm;
    }
    if (RegExp(r'^(no|nope|cancel|negative|dont)$').hasMatch(norm)) {
      return GateDecision.cancel;
    }
    return GateDecision.unclear;
  }

  PendingSensitiveAction? takePending() {
    final current = _pending;
    _pending = null;
    return current;
  }

  void clear() {
    _pending = null;
  }
}