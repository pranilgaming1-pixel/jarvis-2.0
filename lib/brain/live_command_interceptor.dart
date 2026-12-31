import 'dart:async';

typedef LocalCommandCallback = Future<void> Function(String transcript);

class LiveCommandInterceptor {
  final Duration debounceDuration;

  Timer? _debounceTimer;
  String _buffer = '';
  bool _dispatchedCurrentTurn = false;

  LiveCommandInterceptor({
    this.debounceDuration = const Duration(milliseconds: 480),
  });

  String get currentBuffer => _buffer;

  /// Appends an incoming inputTranscription chunk and schedules a debounce check.
  void pushChunk(
    String chunk, {
    required LocalCommandCallback onCommandSettled,
  }) {
    final cleaned = chunk.trim();
    if (cleaned.isEmpty || _dispatchedCurrentTurn) return;

    _buffer = _buffer.isEmpty ? cleaned : '$_buffer $cleaned';
    _debounceTimer?.cancel();
    _debounceTimer = Timer(debounceDuration, () {
      _evaluateAndDispatch(onCommandSettled);
    });
  }

  /// Flushes any remaining buffered transcript immediately on Gemini turnComplete.
  void flushOnTurnComplete({
    required LocalCommandCallback onCommandSettled,
  }) {
    _debounceTimer?.cancel();
    _debounceTimer = null;
    if (!_dispatchedCurrentTurn && _buffer.isNotEmpty) {
      _evaluateAndDispatch(onCommandSettled);
    }
    resetTurn();
  }

  void _evaluateAndDispatch(LocalCommandCallback onCommandSettled) {
    final candidate = _buffer.trim();
    if (candidate.isEmpty || _dispatchedCurrentTurn) return;
    if (!isCommand(candidate)) return;

    _dispatchedCurrentTurn = true;
    _debounceTimer?.cancel();
    _debounceTimer = null;
    unawaited(onCommandSettled(candidate));
  }

  /// Clears turn-scoped transcript state between user utterances.
  void resetTurn() {
    _debounceTimer?.cancel();
    _debounceTimer = null;
    _buffer = '';
    _dispatchedCurrentTurn = false;
  }

  /// Fast deterministic check separating local Android commands from live conversation.
  bool isCommand(String transcript) {
    final norm = transcript
        .trim()
        .toLowerCase()
        .replaceAll(RegExp(r"['’`]+"), '')
        .replaceAll(RegExp(r'[.!?,;:]+'), ' ')
        .replaceAll(RegExp(r'\s+'), ' ')
        .trim();
    if (norm.isEmpty) return false;

    // Never intercept informational questions so Gemini Live answers conversationally.
    final isInfoQuestion = RegExp(
      r'^(?:what is|whats a|who is|who invented|why is|why does|how does|how do|explain|define|tell me about)\b',
    ).hasMatch(norm);
    if (isInfoQuestion &&
        !RegExp(r'\b(time is it|current time|the date|todays date|date today|battery)\b')
            .hasMatch(norm)) {
      return false;
    }

    // Skydive screen control & overlay customization
    if (RegExp(
      r'\b(start skydive|skydive mode|watch my screen|share my screen|stop skydive|stop watching screen|stop watching|change overlay color|switch overlay color|next overlay color)\b',
    ).hasMatch(norm)) {
      return true;
    }

    // Immediate abort kill switch
    if (norm == 'stop' || norm == 'cancel' || norm == 'abort' || norm == 'stop now') {
      return true;
    }

    // App launches: "open <app>", "launch <app>", "start <app>"
    if (RegExp(r'^(?:hey jarvis |jarvis |please )?(?:open|launch|start)\s+[a-z0-9]').hasMatch(norm)) {
      return true;
    }

    // Settings & toggles
    if (RegExp(
      r'\b(turn on|turn off|enable|disable|switch on|switch off)\s+(?:the\s+)?(flashlight|torch|light|wi[\s-]?fi|bluetooth|hotspot|tethering|mobile data|cellular|airplane mode|flight mode|dark mode|dark theme|brightness|battery saver|power saver|location|do not disturb|dnd|vibration|sound|volume)\b',
    ).hasMatch(norm)) {
      return true;
    }
    if (RegExp(r'\bopen\s+.+\s+settings\b').hasMatch(norm)) {
      return true;
    }
    if (RegExp(
      r'^(?:hey jarvis |jarvis )?(?:wi[\s-]?fi|bluetooth|flashlight|hotspot|dark mode|airplane mode|brightness|volume up|volume down|mute|unmute|louder|quieter)(?:\s+settings)?$',
    ).hasMatch(norm)) {
      return true;
    }

    // Device queries & global actions
    if (RegExp(
      r'\b(battery level|battery percent|how much battery|battery status|take a screenshot|take screenshot|screenshot|lock screen|lock the phone|go home|go back|recent apps|recents|notifications|quick settings|enable accessibility|turn on accessibility|phone control settings|what time is it|current time|whats the date|todays date|what day is today|date today)\b',
    ).hasMatch(norm)) {
      return true;
    }

    return false;
  }

  void dispose() {
    resetTurn();
  }
}