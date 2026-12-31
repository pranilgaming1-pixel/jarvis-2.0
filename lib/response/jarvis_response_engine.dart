import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';

import '../brain/jarvis_brain_engine.dart';

enum JarvisStatusCue {
  waitingForWake,
  listening,
  transcribing,
  runningLocally,
  researchingOnline,
  speaking,
  awaitingConfirmation,
}

enum JarvisPermissionType {
  microphone,
  camera,
  accessibility,
  notifications,
}

enum JarvisResponseOutcome {
  executed,
  summarized,
  answered,
  queuedOffline,
  confirmationRequired,
  permissionDenied,
  missingModels,
  emptyTranscript,
  error,
  cancelled,
  skipped,
}

class JarvisResponsePayload {
  final String spokenText;
  final List<String> chunks;
  final String statusLabel;
  final String route;
  final JarvisResponseOutcome outcome;
  final bool triggerHaptic;
  final bool isDestructiveConfirm;
  final int latencyMs;

  const JarvisResponsePayload({
    required this.spokenText,
    required this.chunks,
    required this.statusLabel,
    required this.route,
    required this.outcome,
    this.triggerHaptic = false,
    this.isDestructiveConfirm = false,
    this.latencyMs = 0,
  });
}

class JarvisResponseEngine {
  final JarvisBrainEngine brain;
  final bool enableHaptics;

  const JarvisResponseEngine({
    required this.brain,
    this.enableHaptics = true,
  });

  static String statusText(JarvisStatusCue cue) {
    return switch (cue) {
      JarvisStatusCue.waitingForWake => 'Waiting for "Jarvis"...',
      JarvisStatusCue.listening => 'Listening...',
      JarvisStatusCue.transcribing => 'Transcribing...',
      JarvisStatusCue.runningLocally => 'Running locally...',
      JarvisStatusCue.researchingOnline => 'Researching online...',
      JarvisStatusCue.speaking => 'Speaking...',
      JarvisStatusCue.awaitingConfirmation => 'Awaiting confirmation...',
    };
  }

  /// Soft optional haptic cues — never emits Android SpeechRecognizer chimes/beeps.
  Future<void> triggerCueHaptic({bool isConfirmation = false}) async {
    if (!enableHaptics) return;
    try {
      if (isConfirmation) {
        await HapticFeedback.mediumImpact();
      } else {
        await HapticFeedback.lightImpact();
      }
    } catch (_) {
      // Safe no-op on devices without a vibrator motor.
    }
  }

  /// Splits text into short natural sentences so Piper TTS starts playing chunk 1 immediately.
  List<String> chunkForFastTts(String rawText, {int maxChunkChars = 110}) {
    final cleaned = rawText
        .replaceAll(RegExp(r'\s+'), ' ')
        .replaceAll(RegExp(r'[*_#`]+'), '')
        .trim();
    if (cleaned.isEmpty) return const <String>[];

    final sentenceSplit = cleaned
        .split(RegExp(r'(?<=[.!?])\s+'))
        .map((s) => s.trim())
        .where((s) => s.isNotEmpty)
        .toList();

    final chunks = <String>[];
    for (final sentence in sentenceSplit) {
      if (sentence.length <= maxChunkChars) {
        chunks.add(sentence);
        continue;
      }
      // Split overly long sentences on clauses so first audio starts quickly.
      final clauses = sentence
          .split(RegExp(r'(?<=[,;:])\s+'))
          .map((c) => c.trim())
          .where((c) => c.isNotEmpty)
          .toList();
      final buffer = StringBuffer();
      for (final clause in clauses) {
        final candidate = buffer.isEmpty ? clause : '${buffer.toString()} $clause';
        if (candidate.length > maxChunkChars && buffer.isNotEmpty) {
          chunks.add(buffer.toString());
          buffer
            ..clear()
            ..write(clause);
        } else {
          buffer
            ..clear()
            ..write(candidate);
        }
      }
      if (buffer.isNotEmpty) {
        chunks.add(buffer.toString());
      }
    }
    return chunks;
  }

  /// Formats instant single local actions in concise JARVIS tone.
  String formatLocalAction(String action, {Object? value}) {
    switch (action) {
      case 'torch_on':
        return 'Flashlight on.';
      case 'torch_off':
        return 'Flashlight off.';
      case 'volume_set':
        final pct = value is num ? value.round().clamp(0, 100) : null;
        return pct != null ? 'Volume at $pct%.' : 'Volume updated.';
      case 'volume_muted':
        return 'Volume muted.';
      case 'battery':
        final pct = value is num ? value.round().clamp(0, 100) : null;
        return pct != null ? 'Battery at $pct%.' : 'Battery checked.';
      case 'open_app':
        final label = (value?.toString() ?? '').trim();
        return label.isNotEmpty ? 'Opening $label.' : 'Opening app.';
      case 'go_home':
        return 'Home.';
      case 'go_back':
        return 'Back.';
      case 'screenshot':
        return 'Screenshot saved.';
      case 'lock_screen':
        return 'Screen locked.';
      case 'scroll_up':
        return 'Scrolling up.';
      case 'scroll_down':
        return 'Scrolling down.';
      case 'message_drafted':
        return 'Message drafted.';
      case 'message_sent':
        return 'Message sent.';
      case 'call_placed':
        final target = (value?.toString() ?? '').trim();
        return target.isNotEmpty ? 'Calling $target.' : 'Placing call.';
      case 'deleted':
        return 'Deleted.';
      case 'cancelled_all':
        return 'All queued actions cancelled.';
      default:
        return value?.toString().trim().isNotEmpty == true
            ? _ensureSentence(value.toString())
            : 'Done.';
    }
  }

  /// Summarizes multi-command execution cleanly ("Done: flashlight on, volume muted, Instagram opened.").
  String summarizeMultiSteps(List<String> completedPhrases) {
    final normalized = completedPhrases
        .map((raw) => raw.trim().replaceAll(RegExp(r'[.!?]+$'), ''))
        .where((s) => s.isNotEmpty)
        .map(_lowerFirstChar)
        .toList();

    if (normalized.isEmpty) return 'Done.';
    if (normalized.length == 1) {
      return _ensureSentence(_upperFirstChar(normalized.first));
    }
    return 'Done: ${normalized.join(", ")}.';
  }

  JarvisResponsePayload confirmationPrompt({
    required String actionLabel,
    int latencyMs = 0,
  }) {
    final text = 'Confirm: ${actionLabel.trim()}. Say yes or no.';
    return JarvisResponsePayload(
      spokenText: text,
      chunks: chunkForFastTts(text),
      statusLabel: statusText(JarvisStatusCue.awaitingConfirmation),
      route: 'gate',
      outcome: JarvisResponseOutcome.confirmationRequired,
      triggerHaptic: true,
      isDestructiveConfirm: true,
      latencyMs: latencyMs,
    );
  }

  JarvisResponsePayload missingModels(List<String> missingFiles) {
    final exactList = missingFiles.join(', ');
    debugPrint('MISSING_MODELS: $exactList');
    final text = missingFiles.length == 1
        ? 'Missing offline model: ${missingFiles.first}.'
        : 'Missing offline models: $exactList.';
    return JarvisResponsePayload(
      spokenText: text,
      chunks: chunkForFastTts(text),
      statusLabel: 'Missing models: ${missingFiles.first}',
      route: 'system',
      outcome: JarvisResponseOutcome.missingModels,
    );
  }

  JarvisResponsePayload permissionDenied(JarvisPermissionType permission) {
    final label = switch (permission) {
      JarvisPermissionType.microphone => 'Microphone',
      JarvisPermissionType.camera => 'Camera',
      JarvisPermissionType.accessibility => 'Accessibility',
      JarvisPermissionType.notifications => 'Notifications',
    };
    final text = '$label permission is required. Please enable it in Android settings.';
    return JarvisResponsePayload(
      spokenText: text,
      chunks: chunkForFastTts(text),
      statusLabel: '$label permission required',
      route: 'system',
      outcome: JarvisResponseOutcome.permissionDenied,
      triggerHaptic: true,
    );
  }

  JarvisResponsePayload emptyTranscript({bool silent = true}) {
    final text = silent ? '' : "I didn't catch that.";
    return JarvisResponsePayload(
      spokenText: text,
      chunks: text.isEmpty ? const <String>[] : <String>[text],
      statusLabel: statusText(JarvisStatusCue.waitingForWake),
      route: 'voice',
      outcome: JarvisResponseOutcome.emptyTranscript,
    );
  }

  JarvisResponsePayload offlineFallback({
    required String query,
    String? relatedMemoryHint,
    int latencyMs = 0,
  }) {
    final buffer = StringBuffer("I'm offline and don't have that yet.");
    if (relatedMemoryHint != null && relatedMemoryHint.trim().isNotEmpty) {
      buffer.write(' Related local note: ${_ensureSentence(relatedMemoryHint)}');
    }
    buffer.write(' Queued "${query.trim()}" for learning when online.');
    final text = buffer.toString();
    return JarvisResponsePayload(
      spokenText: text,
      chunks: chunkForFastTts(text),
      statusLabel: statusText(JarvisStatusCue.speaking),
      route: 'tier3_offline',
      outcome: JarvisResponseOutcome.queuedOffline,
      latencyMs: latencyMs,
    );
  }

  JarvisResponsePayload buildReply({
    required String text,
    required String route,
    required JarvisResponseOutcome outcome,
    int latencyMs = 0,
    bool triggerHaptic = false,
    bool isDestructiveConfirm = false,
    JarvisStatusCue cue = JarvisStatusCue.speaking,
  }) {
    final clean = text.trim();
    return JarvisResponsePayload(
      spokenText: clean,
      chunks: chunkForFastTts(clean),
      statusLabel: statusText(cue),
      route: route,
      outcome: outcome,
      triggerHaptic: triggerHaptic,
      isDestructiveConfirm: isDestructiveConfirm,
      latencyMs: latencyMs,
    );
  }

  /// Logs every spoken/shown response to SQLite episodic_memory + action_audit with route & latency.
  Future<void> recordResponse({
    required String transcript,
    required JarvisResponsePayload payload,
  }) async {
    debugPrint(
      'RESPONSE_SENT: route=${payload.route} outcome=${payload.outcome.name} '
      'latencyMs=${payload.latencyMs} chunks=${payload.chunks.length} '
      'text="${payload.spokenText}"',
    );
    await brain.logEpisode(
      transcript: transcript,
      response: payload.spokenText,
      routeTier: payload.route,
    );
    await brain.logAudit(
      actionName: 'response_dispatch',
      routeTier: payload.route,
      outcome: payload.outcome.name,
      detail: 'latency=${payload.latencyMs}ms chunks=${payload.chunks.length} "${payload.spokenText}"',
    );
  }

  String _ensureSentence(String text) {
    final trimmed = text.trim();
    if (trimmed.isEmpty) return '';
    return RegExp(r'[.!?]$').hasMatch(trimmed) ? trimmed : '$trimmed.';
  }

  String _lowerFirstChar(String s) {
    if (s.length <= 1) return s.toLowerCase();
    // Preserve proper app names and clock/launch phrases inside multi-step summaries.
    if (RegExp(
      r'^(Opening |Instagram|Facebook|Messenger|WhatsApp|YouTube|TikTok|Discord|X |Spotify|Gmail|Chrome|Google Maps|Calendar|Calculator|Clock|Telegram|Snapchat|Reddit|LinkedIn|Netflix|Zoom|Slack|Drive|Photos|Files|Notes|Settings|Camera|Play Store|Phone|Contacts|Messages|Weather|It is |Today is )',
    ).hasMatch(s)) {
      return s;
    }
    return s[0].toLowerCase() + s.substring(1);
  }

  String _upperFirstChar(String s) {
    if (s.isEmpty) return s;
    return s[0].toUpperCase() + s.substring(1);
  }
}