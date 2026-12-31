import 'dart:async';

import 'package:flutter/foundation.dart';

import '../phone/phone_brain.dart';
import 'jarvis_database.dart';
import 'self_healer.dart';

enum PendingIntentType {
  alarm,
  message,
  open,
  turnOn,
  turnOff,
  healingFollowup,
}

class PendingIntent {
  final PendingIntentType type;
  final Map<String, String> slots;
  final String originalCommand;
  final String questionAsked;
  final DateTime createdAt;

  const PendingIntent({
    required this.type,
    required this.slots,
    required this.originalCommand,
    required this.questionAsked,
    required this.createdAt,
  });

  bool isExpired({Duration maxAge = const Duration(seconds: 90)}) {
    return DateTime.now().difference(createdAt) > maxAge;
  }
}

class MindTurnDecision {
  final bool handledDirectly;
  final bool needsClarification;
  final bool isKillSwitch;
  final bool isQuietToggle;
  final String spokenResponse;
  final String? rewrittenCommand;
  final String thought;

  const MindTurnDecision({
    required this.handledDirectly,
    required this.spokenResponse,
    required this.thought,
    this.needsClarification = false,
    this.isKillSwitch = false,
    this.isQuietToggle = false,
    this.rewrittenCommand,
  });
}

class _LearnedAnnouncement {
  final String topic;
  final String summary;

  const _LearnedAnnouncement({
    required this.topic,
    required this.summary,
  });
}

class JarvisMind extends ChangeNotifier {
  final PhoneBrain phoneBrain;
  final SelfHealer selfHealer;
  final Future<void> Function(String text)? onProactiveSpeak;
  final VoidCallback? onStopSpeech;
  final Duration heartbeatInterval;
  final Duration proactiveCooldown;

  Timer? _heartbeatTimer;
  bool _isForeground = true;
  bool _isEvaluating = false;
  bool _isThinking = false;
  bool _quietMode = false;
  bool _abortRequested = false;

  String _currentThought = '';
  String _lastThought = '';
  final List<String> _thoughtHistory = <String>[];
  DateTime? _lastProactiveAt;
  final Set<String> _warnedKeys = <String>{};
  final List<_LearnedAnnouncement> _newlyLearnedQueue = <_LearnedAnnouncement>[];
  PendingIntent? _pendingIntent;

  JarvisMind({
    required this.phoneBrain,
    required this.selfHealer,
    this.onProactiveSpeak,
    this.onStopSpeech,
    this.heartbeatInterval = const Duration(minutes: 3),
    this.proactiveCooldown = const Duration(minutes: 15),
  });

  bool get isThinking => _isThinking;
  bool get quietMode => _quietMode;
  bool get hasPendingQuestion => _pendingIntent != null && !_pendingIntent!.isExpired();
  String get currentThought => _currentThought;
  String get lastThought => _lastThought;
  List<String> get thoughtHistory => List<String>.unmodifiable(_thoughtHistory);
  PendingIntent? get pendingIntent => _pendingIntent;

  /// Starts the battery-friendly foreground heartbeat timer (every 2-5 minutes).
  void startHeartbeat() {
    _heartbeatTimer?.cancel();
    _heartbeatTimer = Timer.periodic(heartbeatInterval, (_) {
      unawaited(evaluateProactiveCheck());
    });
    recordThought('Cognitive heartbeat started (every ${heartbeatInterval.inMinutes}m).');
  }

  void stopHeartbeat() {
    _heartbeatTimer?.cancel();
    _heartbeatTimer = null;
  }

  void setForeground(bool foreground) {
    _isForeground = foreground;
    if (foreground) {
      unawaited(evaluateProactiveCheck());
    }
  }

  void setQuietMode(bool enabled) {
    _quietMode = enabled;
    recordThought(enabled ? 'Quiet mode enabled. Proactive comments paused.' : 'Quiet mode disabled.');
    notifyListeners();
  }

  void toggleQuietMode() {
    setQuietMode(!_quietMode);
  }

  /// Immediate kill switch: halts any active thought cycle, self-heal retry loop, pending question, or speech.
  void stopAll() {
    _abortRequested = true;
    _isThinking = false;
    _pendingIntent = null;
    selfHealer.requestAbort();
    phoneBrain.requestAbortToggle();
    onStopSpeech?.call();
    recordThought('Kill switch triggered. Halted active reasoning and retries.');
    notifyListeners();
  }

  void recordThought(String reason) {
    final trimmed = reason.trim();
    if (trimmed.isEmpty) return;
    _currentThought = trimmed;
    _lastThought = trimmed;
    _thoughtHistory.insert(0, trimmed);
    if (_thoughtHistory.length > 12) {
      _thoughtHistory.removeLast();
    }
    debugPrint('MIND_THOUGHT: "$trimmed"');
    notifyListeners();
  }

  void setThinking(bool thinking, [String? thought]) {
    _isThinking = thinking;
    if (thought != null && thought.trim().isNotEmpty) {
      recordThought(thought);
    } else {
      notifyListeners();
    }
  }

  void clearLastThought() {
    _currentThought = '';
    _lastThought = '';
    notifyListeners();
  }

  /// Queues a freshly learned curiosity_queue answer so the next proactive tick can announce it.
  void notifyCuriosityLearned(String topic, String summary) {
    final cleanTopic = topic.trim();
    if (cleanTopic.isEmpty) return;
    _newlyLearnedQueue.add(
      _LearnedAnnouncement(
        topic: cleanTopic,
        summary: summary.trim(),
      ),
    );
    recordThought('Learned new fact about "$cleanTopic" in background.');
  }

  /// Stores a follow-up question produced by SelfHealer when all retries fail.
  void registerHealingFollowup({
    required String originalCommand,
    required String question,
    String? missingPermission,
  }) {
    _pendingIntent = PendingIntent(
      type: PendingIntentType.healingFollowup,
      slots: <String, String>{
        if (missingPermission != null && missingPermission.isNotEmpty)
          'missingPermission': missingPermission,
      },
      originalCommand: originalCommand,
      questionAsked: question,
      createdAt: DateTime.now(),
    );
    notifyListeners();
  }

  bool _canSpeakProactively() {
    if (_quietMode || !_isForeground || _abortRequested) return false;
    final last = _lastProactiveAt;
    if (last != null && DateTime.now().difference(last) < proactiveCooldown) {
      return false;
    }
    return true;
  }

  Future<void> _speakProactive(String message, String reasonKey) async {
    final text = message.trim();
    if (text.isEmpty || !_canSpeakProactively()) return;
    _lastProactiveAt = DateTime.now();
    _warnedKeys.add(reasonKey);
    debugPrint('MIND_PROACTIVE: "$text"');
    recordThought('Speaking proactively: $text');
    final speaker = onProactiveSpeak;
    if (speaker != null) {
      await speaker(text);
    }
  }

  /// Periodic foreground check evaluating device battery, special permissions,
  /// curiosity queue progress, and saved user_memory routines.
  Future<void> evaluateProactiveCheck() async {
    if (!_isForeground || _isEvaluating) return;
    _isEvaluating = true;
    _abortRequested = false;

    try {
      // 1. Device state: low battery warning (< 20% while not charging)
      try {
        final battery = await phoneBrain.getBatteryStatus();
        if (_abortRequested) return;
        if (battery.level > 0 && battery.level < 20 && !battery.isCharging) {
          final bucket = 'low_battery_${(battery.level ~/ 5) * 5}';
          if (!_warnedKeys.contains(bucket)) {
            recordThought('Battery is at ${battery.level}% and not charging.');
            await _speakProactive(
              'Heads up, your battery is down to ${battery.level} percent and not charging.',
              bucket,
            );
            return;
          }
        }
      } catch (err) {
        debugPrint('MIND_THOUGHT: "battery_check_error=$err"');
      }

      // 2. Device state: missing Accessibility or Overlay permission
      try {
        final perms = await phoneBrain.getSpecialPermissionStatus();
        if (_abortRequested) return;
        if (perms['accessibility'] != true && !_warnedKeys.contains('missing_accessibility')) {
          recordThought('Accessibility Service is off — phone control actions are limited.');
          await _speakProactive(
            'Just a quick note, Accessibility Control is turned off, so I cannot tap buttons or toggle settings yet.',
            'missing_accessibility',
          );
          return;
        }
        if (perms['overlay'] != true && !_warnedKeys.contains('missing_overlay')) {
          recordThought('Display over other apps permission is off.');
          await _speakProactive(
            'Display over other apps is still off. Turn it on anytime from the permissions checklist if you want floating overlay support.',
            'missing_overlay',
          );
          return;
        }
      } catch (_) {}

      // 3. Curiosity queue: announce newly learned facts when internet returned
      if (_newlyLearnedQueue.isNotEmpty) {
        final item = _newlyLearnedQueue.removeAt(0);
        final key = 'learned_${item.topic.toLowerCase()}';
        recordThought('Ready to share newly learned answer for "${item.topic}".');
        final shortSummary = item.summary.length > 140
            ? '${item.summary.substring(0, 140)}...'
            : item.summary;
        await _speakProactive(
          shortSummary.isNotEmpty
              ? 'By the way, I finished looking up ${item.topic}. $shortSummary'
              : 'By the way, I finished learning about ${item.topic}. Ask me whenever you want.',
          key,
        );
        return;
      }

      try {
        final pending = await JarvisDatabase.getPendingCuriosity(limit: 5);
        if (pending.isNotEmpty) {
          recordThought('${pending.length} curiosity question(s) queued waiting for internet.');
        }
      } catch (_) {}

      // 4. User context: routine / reminder hints from user_memory
      try {
        final memories = await JarvisDatabase.getAllUserMemories(limit: 12);
        final hour = DateTime.now().hour;
        final isMorning = hour >= 6 && hour < 11;
        final todayKey = '${DateTime.now().year}-${DateTime.now().month}-${DateTime.now().day}';

        for (final row in memories) {
          final topic = (row['key_topic'] ?? '').toString().toLowerCase();
          final fact = (row['fact'] ?? '').toString().trim();
          final combined = '$topic $fact'.toLowerCase();
          final isMorningRoutine = isMorning &&
              (combined.contains('morning') || combined.contains('check-in') || combined.contains('routine'));
          final isReminder = combined.contains('remind') || combined.contains('daily') || combined.contains('every day');

          if (isMorningRoutine) {
            final key = 'routine_morning_$todayKey';
            if (!_warnedKeys.contains(key)) {
              recordThought('Matched morning routine memory: "$fact".');
              await _speakProactive(
                'Good morning. Quick reminder from your notes: $fact.',
                key,
              );
              return;
            }
          } else if (isReminder) {
            final key = 'reminder_${topic}_$todayKey';
            if (!_warnedKeys.contains(key)) {
              recordThought('Surfacing saved reminder: "$fact".');
              await _speakProactive(
                'Friendly reminder: $fact.',
                key,
              );
              return;
            }
          }
        }
      } catch (_) {}
    } finally {
      _isEvaluating = false;
    }
  }

  /// Parses spoken time strings like "7:30 am", "7 am", "18:15", or "6 thirty pm".
  ({int hour, int minute})? parseSpokenTime(String raw) {
    final norm = raw.toLowerCase().trim();
    final colonMatch = RegExp(r'\b(\d{1,2}):(\d{2})\s*(am|pm)?\b').firstMatch(norm);
    if (colonMatch != null) {
      var h = int.tryParse(colonMatch.group(1)!) ?? -1;
      final m = int.tryParse(colonMatch.group(2)!) ?? -1;
      final mer = colonMatch.group(3);
      if (h < 0 || h > 23 || m < 0 || m > 59) return null;
      if (mer == 'pm' && h < 12) h += 12;
      if (mer == 'am' && h == 12) h = 0;
      return (hour: h, minute: m);
    }
    final simpleMatch = RegExp(r'\b(\d{1,2})\s*(am|pm)\b').firstMatch(norm);
    if (simpleMatch != null) {
      var h = int.tryParse(simpleMatch.group(1)!) ?? -1;
      final mer = simpleMatch.group(2);
      if (h < 1 || h > 12) return null;
      if (mer == 'pm' && h < 12) h += 12;
      if (mer == 'am' && h == 12) h = 0;
      return (hour: h, minute: 0);
    }
    return null;
  }

  String _clean(String raw) {
    return raw
        .trim()
        .toLowerCase()
        .replaceAll(RegExp(r"['’`]+"), '')
        .replaceAll(RegExp(r'[.!?,;:]+'), ' ')
        .replaceAll(RegExp(r'\s+'), ' ')
        .trim();
  }

  /// Plans before acting: handles kill switch, quiet mode, pending slot-filling follow-ups,
  /// and incomplete command detection. Returns a decision ready for main.dart / router.
  Future<MindTurnDecision> evaluateTurn(String rawInput) async {
    _abortRequested = false;
    final norm = _clean(rawInput);

    // 0. Kill switch & quiet mode toggles
    if (norm == 'stop' || norm == 'cancel' || norm == 'abort' || norm == 'never mind' || norm == 'stop now') {
      stopAll();
      return const MindTurnDecision(
        handledDirectly: true,
        isKillSwitch: true,
        spokenResponse: 'Stopped.',
        thought: 'User issued kill switch.',
      );
    }

    if (RegExp(r'\b(quiet mode|stop talking|be quiet|silence proactive|mute proactive)\b').hasMatch(norm)) {
      setQuietMode(true);
      onStopSpeech?.call();
      return const MindTurnDecision(
        handledDirectly: true,
        isQuietToggle: true,
        spokenResponse: 'Quiet mode is on. I will stay silent unless you ask me something.',
        thought: 'Quiet mode activated by user.',
      );
    }

    if (RegExp(r'\b(exit quiet mode|resume talking|speak up again|proactive mode on)\b').hasMatch(norm)) {
      setQuietMode(false);
      return const MindTurnDecision(
        handledDirectly: true,
        isQuietToggle: true,
        spokenResponse: 'Quiet mode is off. I will keep you updated when needed.',
        thought: 'Quiet mode disabled by user.',
      );
    }

    // 1. Resolve active pending clarifying question first
    final pending = _pendingIntent;
    if (pending != null) {
      if (pending.isExpired()) {
        _pendingIntent = null;
      } else {
        final resolved = await _resolvePendingIntent(pending, rawInput, norm);
        if (resolved != null) return resolved;
      }
    }

    // 2. Complete alarm command check -> execute immediately via Android AlarmClock
    if (RegExp(r'\b(set|create|add)\s+(an\s+)?alarm\b').hasMatch(norm)) {
      final parsedTime = parseSpokenTime(norm);
      if (parsedTime != null) {
        recordThought('Alarm time detected (${parsedTime.hour}:${parsedTime.minute.toString().padLeft(2, "0")}). Scheduling directly.');
        final ok = await phoneBrain.setAlarm(
          hour: parsedTime.hour,
          minute: parsedTime.minute,
          label: 'JARVIS Alarm',
        );
        final h12 = parsedTime.hour % 12 == 0 ? 12 : parsedTime.hour % 12;
        final minStr = parsedTime.minute.toString().padLeft(2, '0');
        final suffix = parsedTime.hour >= 12 ? 'PM' : 'AM';
        return MindTurnDecision(
          handledDirectly: true,
          spokenResponse: ok
              ? 'Alarm set for $h12:$minStr $suffix.'
              : 'I could not open the Clock app to set that alarm.',
          thought: 'Executed Android AlarmClock intent.',
        );
      }

      const question = 'What time should I set the alarm for?';
      _pendingIntent = PendingIntent(
        type: PendingIntentType.alarm,
        slots: <String, String>{},
        originalCommand: rawInput,
        questionAsked: question,
        createdAt: DateTime.now(),
      );
      recordThought('Command "set an alarm" is missing the time slot. Asking user.');
      return const MindTurnDecision(
        handledDirectly: true,
        needsClarification: true,
        spokenResponse: question,
        thought: 'Missing time slot for alarm; asking clarifying question.',
      );
    }

    // 3. Incomplete "send a message" check
    if (RegExp(r'^send\s+(a\s+)?(message|text|whatsapp|dm)(\s+to\s+([a-z0-9\s]+))?$').hasMatch(norm)) {
      final toMatch = RegExp(r'\bto\s+([a-z0-9]+(?:\s+[a-z0-9]+)?)').firstMatch(norm);
      final recipient = toMatch?.group(1)?.trim() ?? '';
      if (recipient.isEmpty) {
        const question = 'Who do you want to message, and what should I say?';
        _pendingIntent = PendingIntent(
          type: PendingIntentType.message,
          slots: <String, String>{},
          originalCommand: rawInput,
          questionAsked: question,
          createdAt: DateTime.now(),
        );
        recordThought('Command "send a message" is missing recipient and message text.');
        return const MindTurnDecision(
          handledDirectly: true,
          needsClarification: true,
          spokenResponse: question,
          thought: 'Missing recipient and body slots for message.',
        );
      } else {
        final question = 'What should I say to $recipient?';
        _pendingIntent = PendingIntent(
          type: PendingIntentType.message,
          slots: <String, String>{'recipient': recipient},
          originalCommand: rawInput,
          questionAsked: question,
          createdAt: DateTime.now(),
        );
        recordThought('Message recipient is "$recipient", missing message body.');
        return MindTurnDecision(
          handledDirectly: true,
          needsClarification: true,
          spokenResponse: question,
          thought: 'Missing message body slot for "$recipient".',
        );
      }
    }

    // 4. Unclear "open" / "launch" / "turn on" / "turn off" targets
    if (RegExp(r'^(open|launch|start)(\s+(it|that|this|the\s+app|app|something))?$').hasMatch(norm)) {
      const question = 'Which app or setting did you mean?';
      _pendingIntent = PendingIntent(
        type: PendingIntentType.open,
        slots: <String, String>{},
        originalCommand: rawInput,
        questionAsked: question,
        createdAt: DateTime.now(),
      );
      recordThought('Command "$norm" has an unclear target. Asking user.');
      return const MindTurnDecision(
        handledDirectly: true,
        needsClarification: true,
        spokenResponse: question,
        thought: 'Missing target slot for open command.',
      );
    }

    if (RegExp(r'^(turn on|enable|switch on)(\s+(it|that|this|the\s+thing|something))?$').hasMatch(norm)) {
      const question = 'Which app or setting did you want me to turn on?';
      _pendingIntent = PendingIntent(
        type: PendingIntentType.turnOn,
        slots: <String, String>{},
        originalCommand: rawInput,
        questionAsked: question,
        createdAt: DateTime.now(),
      );
      recordThought('Command "$norm" is missing target to turn on.');
      return const MindTurnDecision(
        handledDirectly: true,
        needsClarification: true,
        spokenResponse: question,
        thought: 'Missing target slot for turn on command.',
      );
    }

    if (RegExp(r'^(turn off|disable|switch off)(\s+(it|that|this|the\s+thing|something))?$').hasMatch(norm)) {
      const question = 'Which app or setting did you want me to turn off?';
      _pendingIntent = PendingIntent(
        type: PendingIntentType.turnOff,
        slots: <String, String>{},
        originalCommand: rawInput,
        questionAsked: question,
        createdAt: DateTime.now(),
      );
      recordThought('Command "$norm" is missing target to turn off.');
      return const MindTurnDecision(
        handledDirectly: true,
        needsClarification: true,
        spokenResponse: question,
        thought: 'Missing target slot for turn off command.',
      );
    }

    // 5. Internal planning monologue before normal execution
    recordThought('Planning response for: "$rawInput"');
    return const MindTurnDecision(
      handledDirectly: false,
      spokenResponse: '',
      thought: 'Command is complete; proceeding to Local-First Smart Router.',
    );
  }

  Future<MindTurnDecision?> _resolvePendingIntent(
    PendingIntent pending,
    String rawAnswer,
    String norm,
  ) async {
    if (norm == 'no' || norm == 'nope' || norm == 'skip') {
      _pendingIntent = null;
      recordThought('User declined pending action "${pending.type.name}".');
      return const MindTurnDecision(
        handledDirectly: true,
        spokenResponse: 'Okay, skipped.',
        thought: 'Cancelled pending clarification.',
      );
    }

    switch (pending.type) {
      case PendingIntentType.alarm:
        final parsed = parseSpokenTime(norm);
        if (parsed == null) {
          recordThought('Could not parse time from "$rawAnswer". Re-asking once.');
          return const MindTurnDecision(
            handledDirectly: true,
            needsClarification: true,
            spokenResponse: 'Please say a time like 7 AM or 6:30 PM.',
            thought: 'Time slot still unclear.',
          );
        }
        _pendingIntent = null;
        final ok = await phoneBrain.setAlarm(
          hour: parsed.hour,
          minute: parsed.minute,
          label: 'JARVIS Alarm',
        );
        final h12 = parsed.hour % 12 == 0 ? 12 : parsed.hour % 12;
        final minStr = parsed.minute.toString().padLeft(2, '0');
        final suffix = parsed.hour >= 12 ? 'PM' : 'AM';
        recordThought('Merged time slot into pending alarm intent -> $h12:$minStr $suffix.');
        return MindTurnDecision(
          handledDirectly: true,
          spokenResponse: ok
              ? 'Alarm set for $h12:$minStr $suffix.'
              : 'I could not open the Clock app to set that alarm.',
          thought: 'Executed pending alarm intent.',
        );

      case PendingIntentType.message:
        final existingRecipient = pending.slots['recipient'] ?? '';
        if (existingRecipient.isEmpty) {
          final sayingMatch = RegExp(r'^(.+?)\s+(?:saying|that|message)\s+(.+)$', caseSensitive: false).firstMatch(rawAnswer.trim());
          if (sayingMatch != null) {
            final to = sayingMatch.group(1)!.trim();
            final body = sayingMatch.group(2)!.trim();
            _pendingIntent = null;
            final merged = 'send a message to $to saying $body';
            recordThought('Merged recipient "$to" and body into message intent.');
            return MindTurnDecision(
              handledDirectly: false,
              rewrittenCommand: merged,
              spokenResponse: '',
              thought: 'Forwarding completed message command to router.',
            );
          }
          final recipient = rawAnswer.trim();
          final question = 'What should I say to $recipient?';
          _pendingIntent = PendingIntent(
            type: PendingIntentType.message,
            slots: <String, String>{'recipient': recipient},
            originalCommand: pending.originalCommand,
            questionAsked: question,
            createdAt: DateTime.now(),
          );
          recordThought('Captured message recipient "$recipient". Asking for body.');
          return MindTurnDecision(
            handledDirectly: true,
            needsClarification: true,
            spokenResponse: question,
            thought: 'Captured recipient slot; asking for message text.',
          );
        }
        _pendingIntent = null;
        final merged = 'send a message to $existingRecipient saying ${rawAnswer.trim()}';
        recordThought('Merged message body for "$existingRecipient". Executing.');
        return MindTurnDecision(
          handledDirectly: false,
          rewrittenCommand: merged,
          spokenResponse: '',
          thought: 'Forwarding completed message command to router.',
        );

      case PendingIntentType.open:
        _pendingIntent = null;
        final merged = 'open ${rawAnswer.trim()}';
        recordThought('Merged target into pending open intent -> "$merged".');
        return MindTurnDecision(
          handledDirectly: false,
          rewrittenCommand: merged,
          spokenResponse: '',
          thought: 'Executing completed open command.',
        );

      case PendingIntentType.turnOn:
        _pendingIntent = null;
        final merged = 'turn on ${rawAnswer.trim()}';
        recordThought('Merged target into pending turn_on intent -> "$merged".');
        return MindTurnDecision(
          handledDirectly: false,
          rewrittenCommand: merged,
          spokenResponse: '',
          thought: 'Executing completed turn on command.',
        );

      case PendingIntentType.turnOff:
        _pendingIntent = null;
        final merged = 'turn off ${rawAnswer.trim()}';
        recordThought('Merged target into pending turn_off intent -> "$merged".');
        return MindTurnDecision(
          handledDirectly: false,
          rewrittenCommand: merged,
          spokenResponse: '',
          thought: 'Executing completed turn off command.',
        );

      case PendingIntentType.healingFollowup:
        final missingPerm = pending.slots['missingPermission'];
        _pendingIntent = null;
        if (missingPerm == 'accessibility' && RegExp(r'\b(yes|yeah|yep|open|sure|ok|okay)\b').hasMatch(norm)) {
          await phoneBrain.openAccessibilitySettings();
          recordThought('User confirmed opening Accessibility Settings.');
          return const MindTurnDecision(
            handledDirectly: true,
            spokenResponse: 'Opening Accessibility Settings.',
            thought: 'Opened Accessibility Settings per user confirmation.',
          );
        }
        if (norm.contains('scroll')) {
          await phoneBrain.scroll('down');
          recordThought('User asked to scroll down after self-heal failure.');
          return const MindTurnDecision(
            handledDirectly: true,
            spokenResponse: 'Scrolling down.',
            thought: 'Executed follow-up scroll.',
          );
        }
        if (norm.contains('setting') || norm.contains('search')) {
          await phoneBrain.openAnySetting('settings');
          recordThought('User asked to open Settings after self-heal failure.');
          return const MindTurnDecision(
            handledDirectly: true,
            spokenResponse: 'Opening Settings.',
            thought: 'Opened main Settings screen.',
          );
        }
        return null;
    }
  }

  @override
  void dispose() {
    stopHeartbeat();
    super.dispose();
  }
}