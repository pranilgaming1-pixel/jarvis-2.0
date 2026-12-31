import 'package:sqflite/sqflite.dart';

import 'jarvis_database.dart';

class KnowledgeRecord {
  final int id;
  final String topic;
  final String answer;
  final String? directAnswer;
  final String? summary;
  final String? sourceUrl;
  final double confidence;
  final int hitCount;

  const KnowledgeRecord({
    required this.id,
    required this.topic,
    required this.answer,
    this.directAnswer,
    this.summary,
    this.sourceUrl,
    required this.confidence,
    required this.hitCount,
  });

  String get preferredAnswer =>
      (directAnswer != null && directAnswer!.trim().isNotEmpty)
          ? directAnswer!.trim()
          : answer;
}

class SocialMessageRecord {
  final int id;
  final String appName;
  final String packageName;
  final String sender;
  final String text;
  final String receivedAt;

  const SocialMessageRecord({
    required this.id,
    required this.appName,
    required this.packageName,
    required this.sender,
    required this.text,
    required this.receivedAt,
  });
}

class JarvisBrainEngine {
  Future<void> logEpisode({
    required String transcript,
    required String response,
    required String routeTier,
  }) async {
    final db = await JarvisDatabase.core;
    await db.insert('episodic_memory', <String, Object?>{
      'transcript': transcript,
      'response': response,
      'route_tier': routeTier,
      'created_at': DateTime.now().toIso8601String(),
    });
  }

  Future<void> logAudit({
    required String actionName,
    required String routeTier,
    required String outcome,
    required String detail,
  }) async {
    final db = await JarvisDatabase.core;
    await db.insert('action_audit', <String, Object?>{
      'action_name': actionName,
      'route_tier': routeTier,
      'outcome': outcome,
      'detail': detail,
      'created_at': DateTime.now().toIso8601String(),
    });
  }

  Future<void> upsertSocialNotification({
    required String appName,
    required String packageName,
    required String sender,
    required String text,
    required String timestamp,
  }) async {
    final db = await JarvisDatabase.core;
    await db.insert('social_inbox', <String, Object?>{
      'app_name': appName,
      'package_name': packageName,
      'sender': sender,
      'message_text': text,
      'is_read': 0,
      'received_at': timestamp,
    });
  }

  Future<List<SocialMessageRecord>> readAndMarkUnreadSocial() async {
    final db = await JarvisDatabase.core;
    final rows = await db.query(
      'social_inbox',
      where: 'is_read = 0',
      orderBy: 'id DESC',
      limit: 12,
    );
    if (rows.isNotEmpty) {
      await db.update('social_inbox', <String, Object?>{'is_read': 1}, where: 'is_read = 0');
    }
    return rows
        .map(
          (r) => SocialMessageRecord(
            id: r['id'] as int,
            appName: r['app_name'] as String,
            packageName: r['package_name'] as String,
            sender: r['sender'] as String,
            text: r['message_text'] as String,
            receivedAt: r['received_at'] as String,
          ),
        )
        .toList();
  }

  Future<KnowledgeRecord?> recallKnowledge(String query) async {
    final db = await JarvisDatabase.autonomous;
    final rows = await db.query('knowledge_base');
    final queryTokens = query
        .toLowerCase()
        .replaceAll(RegExp(r'[^a-z0-9\s]'), ' ')
        .split(RegExp(r'\s+'))
        .where((w) => w.length > 2 && !_stopWords.contains(w))
        .toSet();
    if (queryTokens.isEmpty) return null;

    Map<String, Object?>? bestRow;
    double bestScore = 0.0;

    for (final row in rows) {
      final hay = '${row['topic']} ${row['answer']}'.toLowerCase();
      var hits = 0;
      for (final token in queryTokens) {
        if (hay.contains(token)) hits++;
      }
      final score = hits / queryTokens.length;
      if (hits >= 1 && score > bestScore && score >= 0.45) {
        bestScore = score;
        bestRow = row;
      }
    }

    if (bestRow == null) return null;
    final id = bestRow['id'] as int;
    final nextHits = (bestRow['hit_count'] as int) + 1;
    final nextConf = ((bestRow['confidence'] as num).toDouble() + 0.01).clamp(0.0, 1.0);
    await db.update(
      'knowledge_base',
      <String, Object?>{
        'hit_count': nextHits,
        'confidence': nextConf,
        'updated_at': DateTime.now().toIso8601String(),
      },
      where: 'id = ?',
      whereArgs: <Object?>[id],
    );

    return KnowledgeRecord(
      id: id,
      topic: bestRow['topic'] as String,
      answer: bestRow['answer'] as String,
      directAnswer: bestRow['direct_answer'] as String?,
      summary: bestRow['summary'] as String?,
      sourceUrl: bestRow['source_url'] as String?,
      confidence: nextConf,
      hitCount: nextHits,
    );
  }

  Future<void> saveKnowledge({
    required String topic,
    required String answer,
    required String sourceUrl,
    required double confidence,
  }) {
    return saveKnowledgeWithDetail(
      topic: topic,
      directAnswer: answer,
      summary: answer,
      sourceUrl: sourceUrl,
      confidence: confidence,
    );
  }

  Future<void> saveKnowledgeWithDetail({
    required String topic,
    required String directAnswer,
    required String summary,
    required String sourceUrl,
    required double confidence,
  }) async {
    final db = await JarvisDatabase.autonomous;
    await db.insert(
      'knowledge_base',
      <String, Object?>{
        'topic': topic.toLowerCase().trim(),
        'answer': directAnswer.trim(),
        'direct_answer': directAnswer.trim(),
        'summary': summary.trim(),
        'source_url': sourceUrl,
        'confidence': confidence.clamp(0.1, 1.0),
        'hit_count': 1,
        'updated_at': DateTime.now().toIso8601String(),
      },
      conflictAlgorithm: ConflictAlgorithm.replace,
    );
  }

  Future<int> deleteKnowledgeByTopic(String topicSubstring) async {
    final pattern = '%${topicSubstring.toLowerCase().trim()}%';
    final db = await JarvisDatabase.autonomous;
    return db.delete(
      'knowledge_base',
      where: 'lower(topic) LIKE ?',
      whereArgs: <Object?>[pattern],
    );
  }

  Future<void> enqueueCuriosity(String query) async {
    final db = await JarvisDatabase.autonomous;
    await db.insert(
      'curiosity_queue',
      <String, Object?>{
        'query': query.toLowerCase().trim(),
        'status': 'queued',
        'attempts': 0,
        'created_at': DateTime.now().toIso8601String(),
      },
      conflictAlgorithm: ConflictAlgorithm.ignore,
    );
  }

  Future<void> recordLesson(String category, String summary) async {
    final db = await JarvisDatabase.autonomous;
    await db.insert('lessons_learned', <String, Object?>{
      'category': category,
      'summary': summary,
      'confidence': 0.72,
      'created_at': DateTime.now().toIso8601String(),
    });
  }

  static const Set<String> _stopWords = <String>{
    'the', 'and', 'for', 'what', 'how', 'who', 'why', 'when', 'where', 'with',
    'about', 'tell', 'please', 'can', 'you', 'could',
  };
}