import 'package:flutter/foundation.dart';

import 'jarvis_database.dart';

enum OfflineMemoryAction {
  remember,
  forget,
  recall,
}

class OfflineMemoryIntent {
  final OfflineMemoryAction action;
  final String topic;
  final String fact;

  const OfflineMemoryIntent({
    required this.action,
    required this.topic,
    this.fact = '',
  });
}

class JarvisBrainContext {
  static const String defaultBaseInstruction =
      'You are JARVIS, a calm, concise Android voice assistant with persistent '
      'local SQLite memory. Keep spoken replies short and natural without markdown '
      'symbols or bullet lists.';

  const JarvisBrainContext();

  /// Builds a grounded systemInstruction containing saved user_memory facts
  /// and the most recent conversation_log turns.
  Future<String> buildSystemPrompt({
    String baseInstruction = defaultBaseInstruction,
    int memoryLimit = 12,
    int turnLimit = 8,
  }) async {
    final buffer = StringBuffer(baseInstruction.trim());

    try {
      final memories = await JarvisDatabase.getAllUserMemories(limit: memoryLimit);
      if (memories.isNotEmpty) {
        buffer.writeln();
        buffer.writeln();
        buffer.writeln('Saved user memory (treat as ground truth across sessions):');
        for (final row in memories) {
          final topic = (row['key_topic'] ?? '').toString().trim();
          final fact = (row['fact'] ?? '').toString().trim();
          if (topic.isNotEmpty && fact.isNotEmpty) {
            buffer.writeln('- $topic: $fact');
          }
        }
      }
    } catch (err) {
      debugPrint('MEM_CTX_ERR: load_memories=$err');
    }

    try {
      final turns = await JarvisDatabase.getRecentTurns(limit: turnLimit);
      if (turns.isNotEmpty) {
        buffer.writeln();
        buffer.writeln('Recent conversation context:');
        for (final row in turns) {
          final role = (row['role'] ?? 'user').toString() == 'assistant' ? 'JARVIS' : 'User';
          final message = (row['message'] ?? '').toString().trim();
          if (message.isNotEmpty) {
            buffer.writeln('$role: $message');
          }
        }
      }
    } catch (err) {
      debugPrint('MEM_CTX_ERR: load_turns=$err');
    }

    return buffer.toString();
  }

  /// Lightweight 100% offline parser for remember, forget, and recall intents.
  OfflineMemoryIntent? parseOfflineIntent(String rawInput) {
    var cleaned = rawInput
        .trim()
        .replaceAll(RegExp(r'^(hey|hi|ok|okay)\s+jarvis[,\s]*', caseSensitive: false), '')
        .replaceAll(RegExp(r'^jarvis[,\s]*', caseSensitive: false), '')
        .replaceAll(RegExp(r'^please\s+', caseSensitive: false), '')
        .replaceAll(RegExp(r'[?!.]+$'), '')
        .replaceAll(RegExp(r'\s+'), ' ')
        .trim();

    if (cleaned.isEmpty) return null;

    // Recall: "what do you remember about <topic>", "do you remember <topic>", "what do you remember"
    final recallMatch = RegExp(
      r'^(?:what do you remember(?: about)?|do you remember(?: anything about)?|what do you know about|recall(?: memory)?(?: about)?)\s*(.*)$',
      caseSensitive: false,
    ).firstMatch(cleaned);
    if (recallMatch != null) {
      final topic = (recallMatch.group(1) ?? '').trim();
      return OfflineMemoryIntent(
        action: OfflineMemoryAction.recall,
        topic: topic,
      );
    }

    // Forget: "forget <topic>", "forget about <topic>", "delete memory <topic>"
    final forgetMatch = RegExp(
      r'^(?:forget(?: that| about)?|delete (?:the )?memory(?: about| for)?|stop remembering(?: about)?)\s+(.+)$',
      caseSensitive: false,
    ).firstMatch(cleaned);
    if (forgetMatch != null) {
      final topic = (forgetMatch.group(1) ?? '').trim();
      if (topic.isNotEmpty) {
        return OfflineMemoryIntent(
          action: OfflineMemoryAction.forget,
          topic: topic,
        );
      }
    }

    // Remember: "remember that <fact>", "remember <topic> is <value>", "don't forget that <fact>"
    final rememberMatch = RegExp(
      r"^(?:remember(?: that)?|dont forget(?: that)?|don't forget(?: that)?|save to memory(?: that)?|keep in mind(?: that)?)\s+(.+)$",
      caseSensitive: false,
    ).firstMatch(cleaned);
    if (rememberMatch != null) {
      final fact = (rememberMatch.group(1) ?? '').trim();
      if (fact.isNotEmpty) {
        return OfflineMemoryIntent(
          action: OfflineMemoryAction.remember,
          topic: deriveTopicKey(fact),
          fact: fact,
        );
      }
    }

    return null;
  }

  /// Derives a concise, stable key_topic from a natural memory sentence.
  String deriveTopicKey(String rawFact) {
    final lower = rawFact
        .toLowerCase()
        .replaceAll(RegExp(r"['’`]+"), '')
        .replaceAll(RegExp(r'[^a-z0-9\s]+'), ' ')
        .replaceAll(RegExp(r'\s+'), ' ')
        .trim();

    final isMatch = RegExp(r'^(.+?)\s+(?:is|are|was|equals)\s+').firstMatch(lower);
    if (isMatch != null) {
      final left = (isMatch.group(1) ?? '').trim();
      if (left.isNotEmpty && left.length <= 48) {
        return left;
      }
    }

    const filler = <String>{
      'i', 'me', 'my', 'mine', 'we', 'our', 'that', 'this', 'the', 'a', 'an',
      'to', 'for', 'of', 'in', 'on', 'at', 'with', 'about', 'always', 'never',
    };
    final tokens = lower
        .split(' ')
        .where((w) => w.length > 1 && !filler.contains(w))
        .take(4)
        .toList();
    if (tokens.isNotEmpty) {
      return tokens.join(' ');
    }
    return lower.length <= 40 ? lower : lower.substring(0, 40).trim();
  }

  /// Handles remember/forget/recall intents 100% offline using SQLite user_memory.
  /// Returns null when the input is not a memory command.
  Future<String?> tryHandleOfflineMemory(String rawInput) async {
    final intent = parseOfflineIntent(rawInput);
    if (intent == null) return null;

    switch (intent.action) {
      case OfflineMemoryAction.remember:
        await JarvisDatabase.saveMemory(intent.topic, intent.fact);
        final reply = 'Got it. I will remember that ${intent.fact}.';
        await JarvisDatabase.logTurn('user', rawInput);
        await JarvisDatabase.logTurn('assistant', reply);
        return reply;

      case OfflineMemoryAction.forget:
        final deleted = await JarvisDatabase.deleteMemory(intent.topic);
        final reply = deleted > 0
            ? 'Done. I forgot ${intent.topic}.'
            : 'I did not find anything saved about ${intent.topic}.';
        await JarvisDatabase.logTurn('user', rawInput);
        await JarvisDatabase.logTurn('assistant', reply);
        return reply;

      case OfflineMemoryAction.recall:
        final rows = intent.topic.isEmpty
            ? await JarvisDatabase.getAllUserMemories(limit: 5)
            : await JarvisDatabase.searchMemories(intent.topic, limit: 5);
        String reply;
        if (rows.isEmpty) {
          reply = intent.topic.isEmpty
              ? 'I do not have any saved personal memories yet.'
              : 'I do not remember anything saved about ${intent.topic} yet.';
        } else {
          final facts = rows
              .map((r) => (r['fact'] ?? '').toString().trim())
              .where((f) => f.isNotEmpty)
              .toList();
          reply = facts.length == 1
              ? 'I remember: ${facts.first}.'
              : 'Here is what I remember: ${facts.join('. ')}.';
        }
        await JarvisDatabase.logTurn('user', rawInput);
        await JarvisDatabase.logTurn('assistant', reply);
        return reply;
    }
  }
}