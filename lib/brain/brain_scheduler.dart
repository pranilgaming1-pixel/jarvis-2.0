import 'dart:async';

import 'package:flutter/foundation.dart';

import 'autonomous_skill_brain.dart';
import 'jarvis_database.dart';

class BrainStats {
  final int knowledgeCount;
  final int curiosityQueued;
  final int lessonsCount;
  final int unreadSocialCount;

  const BrainStats({
    required this.knowledgeCount,
    required this.curiosityQueued,
    required this.lessonsCount,
    required this.unreadSocialCount,
  });
}

class BrainScheduler {
  final AutonomousSkillBrain skillBrain;
  final void Function(String topic, String summary)? onItemLearned;
  Timer? _timer;
  bool _draining = false;

  BrainScheduler({
    required this.skillBrain,
    this.onItemLearned,
  });

  /// Starts periodic draining every 3 minutes and triggers an immediate startup drain.
  void start({Duration interval = const Duration(minutes: 3)}) {
    _timer?.cancel();
    unawaited(drainCuriosityQueue());
    _timer = Timer.periodic(interval, (_) => unawaited(drainCuriosityQueue()));
  }

  void stop() {
    _timer?.cancel();
    _timer = null;
  }

  Future<int> drainCuriosityQueue({int batchSize = 5}) async {
    if (_draining) return 0;
    _draining = true;
    var learnedCount = 0;

    try {
      final rows = await JarvisDatabase.getPendingCuriosity(limit: batchSize);
      if (rows.isEmpty) return 0;

      debugPrint('BG_LEARN_START: pending=${rows.length}');

      for (final row in rows) {
        final id = row['id'] as int;
        final query = row['query'] as String;
        final attempts = ((row['attempts'] as int?) ?? 0) + 1;

        try {
          final hit = await skillBrain.researchOnline(query);
          if (hit != null) {
            await skillBrain.brain.saveKnowledgeWithDetail(
              topic: query,
              directAnswer: hit.directAnswer,
              summary: hit.summary,
              sourceUrl: hit.sourceUrl,
              confidence: hit.confidence,
            );
            await JarvisDatabase.markCuriosityDone(id);
            learnedCount++;
            debugPrint('BG_LEARN_DONE: id=$id topic="$query" provider=${hit.provider}');
            onItemLearned?.call(query, hit.directAnswer.isNotEmpty ? hit.directAnswer : hit.summary);
          } else {
            await JarvisDatabase.markCuriosityAttemptFailed(
              id,
              attempts: attempts,
              error: 'offline_or_no_result',
            );
            debugPrint('BG_LEARN_ERR: id=$id topic="$query" attempt=$attempts');
          }
        } catch (err) {
          await JarvisDatabase.markCuriosityAttemptFailed(
            id,
            attempts: attempts,
            error: err.toString(),
          );
          debugPrint('BG_LEARN_ERR: id=$id topic="$query" error=$err');
        }
      }
    } finally {
      _draining = false;
    }

    return learnedCount;
  }

  Future<BrainStats> stats() async {
    final autoDb = await JarvisDatabase.autonomous;
    final coreDb = await JarvisDatabase.core;

    final kb = await autoDb.rawQuery('SELECT COUNT(*) AS c FROM knowledge_base');
    final cq = await autoDb.rawQuery("SELECT COUNT(*) AS c FROM curiosity_queue WHERE status = 'queued'");
    final ls = await autoDb.rawQuery('SELECT COUNT(*) AS c FROM lessons_learned');
    final sc = await coreDb.rawQuery('SELECT COUNT(*) AS c FROM social_inbox WHERE is_read = 0');

    return BrainStats(
      knowledgeCount: (kb.first['c'] as int?) ?? 0,
      curiosityQueued: (cq.first['c'] as int?) ?? 0,
      lessonsCount: (ls.first['c'] as int?) ?? 0,
      unreadSocialCount: (sc.first['c'] as int?) ?? 0,
    );
  }
}