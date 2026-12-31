import type { BlueprintFile } from '../engine/types';

export const PHASE_3_4_FILES: BlueprintFile[] = [
  {
    id: 'p3-db',
    path: 'lib/brain/jarvis_database.dart',
    phase: 3,
    language: 'dart',
    title: 'JarvisDatabase (SQLite)',
    summary: 'Dual offline SQLite stores (jarvis_brain.db + jarvis_autonomous_brain.db v4) with user_memory, conversation_log, phone_skills, safe migrations, automatic stale Wikipedia definition purging, and full offline recall/curiosity helpers.',
    content: `import 'package:flutter/foundation.dart';
import 'package:path/path.dart' as p;
import 'package:sqflite/sqflite.dart';

class JarvisDatabase {
  static Database? _coreDb;
  static Database? _autonomousDb;

  static Future<Database> get core async {
    if (_coreDb != null) return _coreDb!;
    final dbPath = p.join(await getDatabasesPath(), 'jarvis_brain.db');
    _coreDb = await openDatabase(
      dbPath,
      version: 1,
      onCreate: (db, _) async {
        await db.execute('''
          CREATE TABLE user_profile (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL,
            updated_at TEXT NOT NULL
          )
        ''');
        await db.execute('''
          CREATE TABLE episodic_memory (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            transcript TEXT NOT NULL,
            response TEXT NOT NULL,
            route_tier TEXT NOT NULL,
            created_at TEXT NOT NULL
          )
        ''');
        await db.execute('''
          CREATE TABLE social_inbox (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            app_name TEXT NOT NULL,
            package_name TEXT NOT NULL,
            sender TEXT NOT NULL,
            message_text TEXT NOT NULL,
            is_read INTEGER NOT NULL DEFAULT 0,
            received_at TEXT NOT NULL
          )
        ''');
        await db.execute('''
          CREATE TABLE action_audit (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            action_name TEXT NOT NULL,
            route_tier TEXT NOT NULL,
            outcome TEXT NOT NULL,
            detail TEXT NOT NULL,
            created_at TEXT NOT NULL
          )
        ''');
      },
    );
    return _coreDb!;
  }

  static Future<Database> get autonomous async {
    if (_autonomousDb != null) return _autonomousDb!;
    final dbPath = p.join(await getDatabasesPath(), 'jarvis_autonomous_brain.db');
    _autonomousDb = await openDatabase(
      dbPath,
      version: 4,
      onCreate: (db, _) async {
        await db.execute('''
          CREATE TABLE knowledge_base (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            topic TEXT UNIQUE NOT NULL,
            answer TEXT NOT NULL,
            direct_answer TEXT,
            summary TEXT,
            source_url TEXT,
            confidence REAL NOT NULL DEFAULT 0.65,
            hit_count INTEGER NOT NULL DEFAULT 1,
            updated_at TEXT NOT NULL
          )
        ''');
        await db.execute('''
          CREATE TABLE lessons_learned (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            category TEXT NOT NULL,
            summary TEXT NOT NULL,
            confidence REAL NOT NULL DEFAULT 0.7,
            created_at TEXT NOT NULL
          )
        ''');
        await db.execute('''
          CREATE TABLE curiosity_queue (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            query TEXT UNIQUE NOT NULL,
            status TEXT NOT NULL DEFAULT 'queued',
            attempts INTEGER NOT NULL DEFAULT 0,
            last_error TEXT,
            created_at TEXT NOT NULL
          )
        ''');
        await db.execute('''
          CREATE TABLE brain_memory (
            memory_key TEXT PRIMARY KEY,
            memory_value TEXT NOT NULL,
            weight REAL NOT NULL DEFAULT 1.0,
            updated_at TEXT NOT NULL
          )
        ''');
        await _createMemoryAndConversationTables(db);
        await _createPhoneSkillsTable(db);
      },
      onUpgrade: (db, oldVersion, newVersion) async {
        if (oldVersion < 2) {
          final columns = await db.rawQuery('PRAGMA table_info(knowledge_base)');
          final existingNames = columns.map((c) => (c['name'] ?? '').toString()).toSet();
          if (!existingNames.contains('direct_answer')) {
            await db.execute('ALTER TABLE knowledge_base ADD COLUMN direct_answer TEXT');
          }
          if (!existingNames.contains('summary')) {
            await db.execute('ALTER TABLE knowledge_base ADD COLUMN summary TEXT');
          }
          if (!existingNames.contains('source_url')) {
            await db.execute('ALTER TABLE knowledge_base ADD COLUMN source_url TEXT');
          }
          await _purgeStaleWikiDefinitionsOn(db);
        }
        if (oldVersion < 3) {
          // Safe additive migration: preserves all existing knowledge_base & curiosity_queue rows.
          await _createMemoryAndConversationTables(db);
        }
        if (oldVersion < 4) {
          // Safe additive migration: adds phone_skills playbook store.
          await _createPhoneSkillsTable(db);
        }
      },
      onOpen: (db) async {
        await _createMemoryAndConversationTables(db);
        await _createPhoneSkillsTable(db);
        await _purgeStaleWikiDefinitionsOn(db);
      },
    );
    return _autonomousDb!;
  }

  static Future<void> _createPhoneSkillsTable(Database db) async {
    await db.execute('''
      CREATE TABLE IF NOT EXISTS phone_skills (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        intent_key TEXT UNIQUE NOT NULL,
        description TEXT NOT NULL,
        steps_json TEXT NOT NULL,
        success_count INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL
      )
    ''');
  }

  /// Inserts or replaces a phone automation skill recipe. When ignoreIfExists is true,
  /// built-in seed defaults never overwrite learned or improved skills.
  static Future<void> savePhoneSkill({
    required String intentKey,
    required String description,
    required String stepsJson,
    bool ignoreIfExists = false,
  }) async {
    final cleanKey = _normalizeMemoryKey(intentKey).replaceAll(' ', '_');
    if (cleanKey.isEmpty || stepsJson.trim().isEmpty) return;

    final db = await autonomous;
    await db.insert(
      'phone_skills',
      <String, Object?>{
        'intent_key': cleanKey,
        'description': description.trim(),
        'steps_json': stepsJson.trim(),
        'success_count': 0,
        'updated_at': DateTime.now().toIso8601String(),
      },
      conflictAlgorithm:
          ignoreIfExists ? ConflictAlgorithm.ignore : ConflictAlgorithm.replace,
    );
    if (!ignoreIfExists) {
      debugPrint('PHONE_SKILL_SAVED: intent="\$cleanKey"');
    }
  }

  /// Looks up a phone_skills row by exact intent_key or keyword match.
  static Future<Map<String, Object?>?> findPhoneSkill(String query) async {
    final norm = _normalizeMemoryKey(query);
    if (norm.isEmpty) return null;
    final snake = norm.replaceAll(' ', '_');

    final db = await autonomous;
    final exact = await db.query(
      'phone_skills',
      where: 'intent_key = ?',
      whereArgs: <Object?>[snake],
      limit: 1,
    );
    if (exact.isNotEmpty) return exact.first;

    final fuzzy = await db.query(
      'phone_skills',
      where: 'lower(intent_key) LIKE ? OR lower(description) LIKE ?',
      whereArgs: <Object?>['%\$snake%', '%\$norm%'],
      orderBy: 'success_count DESC, updated_at DESC',
      limit: 1,
    );
    return fuzzy.isNotEmpty ? fuzzy.first : null;
  }

  /// Lists saved phone_skills ordered by success_count and recency.
  static Future<List<Map<String, Object?>>> getAllPhoneSkills({int limit = 40}) async {
    final db = await autonomous;
    return db.query(
      'phone_skills',
      orderBy: 'success_count DESC, updated_at DESC',
      limit: limit,
    );
  }

  /// Increments success_count after a phone skill completes successfully.
  static Future<void> incrementPhoneSkillSuccess(String intentKey) async {
    final cleanKey = _normalizeMemoryKey(intentKey).replaceAll(' ', '_');
    if (cleanKey.isEmpty) return;

    final db = await autonomous;
    await db.rawUpdate(
      'UPDATE phone_skills SET success_count = success_count + 1, updated_at = ? WHERE intent_key = ?',
      <Object?>[DateTime.now().toIso8601String(), cleanKey],
    );
  }

  static Future<void> _createMemoryAndConversationTables(Database db) async {
    await db.execute('''
      CREATE TABLE IF NOT EXISTS user_memory (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        key_topic TEXT UNIQUE NOT NULL,
        fact TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    ''');
    await db.execute('''
      CREATE TABLE IF NOT EXISTS conversation_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        role TEXT NOT NULL,
        message TEXT NOT NULL,
        created_at TEXT NOT NULL
      )
    ''');
  }

  static String _normalizeMemoryKey(String raw) {
    return raw
        .trim()
        .toLowerCase()
        .replaceAll(RegExp(r"['’\`]+"), '')
        .replaceAll(RegExp(r'[^a-z0-9\\s]+'), ' ')
        .replaceAll(RegExp(r'\\s+'), ' ')
        .trim();
  }

  /// Inserts or updates a personal memory fact keyed by normalized key_topic.
  static Future<void> saveMemory(String keyTopic, String fact) async {
    final cleanKey = _normalizeMemoryKey(keyTopic);
    final cleanFact = fact.trim();
    if (cleanKey.isEmpty || cleanFact.isEmpty) return;

    final db = await autonomous;
    await db.insert(
      'user_memory',
      <String, Object?>{
        'key_topic': cleanKey,
        'fact': cleanFact,
        'updated_at': DateTime.now().toIso8601String(),
      },
      conflictAlgorithm: ConflictAlgorithm.replace,
    );
    debugPrint('MEM_SAVE: topic="\$cleanKey"');
  }

  /// Searches saved user_memory facts matching topic or fact text (token-aware offline recall).
  static Future<List<Map<String, Object?>>> searchMemories(
    String query, {
    int limit = 6,
  }) async {
    final clean = _normalizeMemoryKey(query);
    if (clean.isEmpty) {
      return getAllUserMemories(limit: limit);
    }

    final db = await autonomous;
    final exactRows = await db.query(
      'user_memory',
      where: 'lower(key_topic) LIKE ? OR lower(fact) LIKE ?',
      whereArgs: <Object?>['%\$clean%', '%\$clean%'],
      orderBy: 'updated_at DESC, id DESC',
      limit: limit,
    );
    if (exactRows.isNotEmpty) {
      return exactRows;
    }

    final tokens = clean
        .split(RegExp(r'\\s+'))
        .where((t) => t.length > 2)
        .toSet();
    if (tokens.isEmpty) {
      return const <Map<String, Object?>>[];
    }

    final allRows = await db.query(
      'user_memory',
      orderBy: 'updated_at DESC, id DESC',
      limit: 100,
    );

    final scored = <MapEntry<int, Map<String, Object?>>>[];
    for (final row in allRows) {
      final haystack = '\${row['key_topic'] ?? ''} \${row['fact'] ?? ''}'.toLowerCase();
      var hits = 0;
      for (final token in tokens) {
        if (haystack.contains(token)) hits++;
      }
      if (hits > 0) {
        scored.add(MapEntry<int, Map<String, Object?>>(hits, row));
      }
    }

    scored.sort((a, b) => b.key.compareTo(a.key));
    return scored.take(limit).map((e) => e.value).toList();
  }

  /// Returns the most recently updated user_memory facts.
  static Future<List<Map<String, Object?>>> getAllUserMemories({int limit = 20}) async {
    final db = await autonomous;
    return db.query(
      'user_memory',
      orderBy: 'updated_at DESC, id DESC',
      limit: limit,
    );
  }

  /// Deletes a saved user_memory entry matching keyTopic (exact key first, then substring match).
  static Future<int> deleteMemory(String keyTopic) async {
    final cleanKey = _normalizeMemoryKey(keyTopic);
    if (cleanKey.isEmpty) return 0;

    final db = await autonomous;
    var deleted = await db.delete(
      'user_memory',
      where: 'key_topic = ?',
      whereArgs: <Object?>[cleanKey],
    );
    if (deleted == 0) {
      deleted = await db.delete(
        'user_memory',
        where: 'lower(key_topic) LIKE ? OR lower(fact) LIKE ?',
        whereArgs: <Object?>['%\$cleanKey%', '%\$cleanKey%'],
      );
    }
    if (deleted > 0) {
      debugPrint('MEM_DELETE: topic="\$cleanKey" rows=\$deleted');
    }
    return deleted;
  }

  /// Appends a user or assistant conversation turn and prunes history beyond 200 rows.
  static Future<void> logTurn(String role, String message) async {
    final cleanRole = role.trim().toLowerCase() == 'assistant' ? 'assistant' : 'user';
    final cleanMsg = message.trim();
    if (cleanMsg.isEmpty) return;

    final db = await autonomous;
    await db.insert('conversation_log', <String, Object?>{
      'role': cleanRole,
      'message': cleanMsg.length > 600 ? cleanMsg.substring(0, 600) : cleanMsg,
      'created_at': DateTime.now().toIso8601String(),
    });

    await db.rawDelete('''
      DELETE FROM conversation_log
      WHERE id NOT IN (
        SELECT id FROM conversation_log ORDER BY id DESC LIMIT 200
      )
    ''');
  }

  /// Returns the most recent conversation turns ordered oldest -> newest for prompt injection.
  static Future<List<Map<String, Object?>>> getRecentTurns({int limit = 8}) async {
    final db = await autonomous;
    final rows = await db.query(
      'conversation_log',
      orderBy: 'id DESC',
      limit: limit,
    );
    return rows.reversed.toList();
  }

  static Future<int> _purgeStaleWikiDefinitionsOn(Database db) async {
    final deleted = await db.rawDelete('''
      DELETE FROM knowledge_base
      WHERE lower(COALESCE(source_url, '')) LIKE '%wikipedia.org%'
        AND (
          lower(COALESCE(direct_answer, answer)) LIKE '%is the head of government%'
          OR lower(COALESCE(direct_answer, answer)) LIKE '%is the head of state%'
          OR lower(COALESCE(direct_answer, answer)) LIKE '%refers to%'
          OR lower(COALESCE(direct_answer, answer)) LIKE '%is a position%'
          OR lower(COALESCE(direct_answer, answer)) LIKE '%is an office%'
          OR lower(COALESCE(direct_answer, answer)) LIKE '%is a political office%'
        )
    ''');
    if (deleted > 0) {
      debugPrint('QA_CACHE_PURGE: removed=\$deleted stale wikipedia definition rows');
    }
    return deleted;
  }

  /// Purges old cached Wikipedia definition rows so live Gemini/Web answers replace them.
  static Future<int> clearStaleWikiDefinitions() async {
    final db = await autonomous;
    return _purgeStaleWikiDefinitionsOn(db);
  }

  /// Deletes a cached knowledge_base row matching the normalized topic key.
  static Future<int> deleteKnowledge(String topic) async {
    final clean = _normalizeCuriosityKey(topic);
    if (clean.isEmpty) return 0;
    final db = await autonomous;
    final deleted = await db.delete(
      'knowledge_base',
      where: 'lower(trim(topic)) = ?',
      whereArgs: <Object?>[clean],
    );
    if (deleted > 0) {
      debugPrint('QA_CACHE_DELETE: topic="\$clean" rows=\$deleted');
    }
    return deleted;
  }

  static String _normalizeCuriosityKey(String raw) {
    return raw
        .trim()
        .toLowerCase()
        .replaceAll(RegExp(r"['’\`]+"), '')
        .replaceAll(RegExp(r'[.!?,;:]+'), ' ')
        .replaceAll(RegExp(r'\\s+'), ' ')
        .trim();
  }

  /// Inserts a curiosity_queue row only if the normalized topic is not already present.
  static Future<void> queueCuriosity(String query, String reason) async {
    final normalized = _normalizeCuriosityKey(query);
    if (normalized.isEmpty) return;
    final db = await autonomous;
    final existing = await db.query(
      'curiosity_queue',
      columns: const <String>['id', 'status'],
      where: 'query = ?',
      whereArgs: <Object?>[normalized],
      limit: 1,
    );
    if (existing.isNotEmpty) {
      return;
    }
    await db.insert(
      'curiosity_queue',
      <String, Object?>{
        'query': normalized,
        'status': 'queued',
        'attempts': 0,
        'last_error': reason,
        'created_at': DateTime.now().toIso8601String(),
      },
      conflictAlgorithm: ConflictAlgorithm.ignore,
    );
  }

  /// Returns oldest pending curiosity_queue items ready for background web learning.
  static Future<List<Map<String, Object?>>> getPendingCuriosity({int limit = 5}) async {
    final db = await autonomous;
    return db.query(
      'curiosity_queue',
      where: 'status = ?',
      whereArgs: const <Object?>['queued'],
      orderBy: 'id ASC',
      limit: limit,
    );
  }

  /// Marks a drained curiosity_queue row as learned once saved into knowledge_base.
  static Future<void> markCuriosityDone(int id) async {
    final db = await autonomous;
    await db.update(
      'curiosity_queue',
      <String, Object?>{
        'status': 'learned',
        'last_error': null,
      },
      where: 'id = ?',
      whereArgs: <Object?>[id],
    );
  }

  /// Increments retry attempts and marks failed after repeated unsuccessful drains.
  static Future<void> markCuriosityAttemptFailed(
    int id, {
    required int attempts,
    required String error,
  }) async {
    final db = await autonomous;
    await db.update(
      'curiosity_queue',
      <String, Object?>{
        'status': attempts >= 5 ? 'failed' : 'queued',
        'attempts': attempts,
        'last_error': error,
      },
      where: 'id = ?',
      whereArgs: <Object?>[id],
    );
  }
}`,
  },
  {
    id: 'p3-engine',
    path: 'lib/brain/jarvis_brain_engine.dart',
    phase: 3,
    language: 'dart',
    title: 'JarvisBrainEngine',
    summary: 'Offline CRUD, knowledge recall with confidence reinforcement, social inbox ingestion, episodic logs, and action audits.',
    content: `import 'package:sqflite/sqflite.dart';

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
        .replaceAll(RegExp(r'[^a-z0-9\\s]'), ' ')
        .split(RegExp(r'\\s+'))
        .where((w) => w.length > 2 && !_stopWords.contains(w))
        .toSet();
    if (queryTokens.isEmpty) return null;

    Map<String, Object?>? bestRow;
    double bestScore = 0.0;

    for (final row in rows) {
      final hay = '\${row['topic']} \${row['answer']}'.toLowerCase();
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
    final pattern = '%\${topicSubstring.toLowerCase().trim()}%';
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
}`,
  },
  {
    id: 'p3-weblearner',
    path: 'lib/brain/autonomous_web_learner.dart',
    phase: 3,
    language: 'dart',
    title: 'AutonomousWebLearner',
    summary: 'Tier 3 online-only fallback: SSRF-safe HTTP fetch with timeouts/retries, HTML stripping, fact distillation, and offline SQLite persistence.',
    content: `import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:http/http.dart' as http;

import 'jarvis_brain_engine.dart';

class LearnResult {
  final bool learned;
  final String summary;
  final String? sourceUrl;
  final double confidence;

  const LearnResult({
    required this.learned,
    required this.summary,
    this.sourceUrl,
    this.confidence = 0.0,
  });
}

class AutonomousWebLearner {
  final JarvisBrainEngine brain;
  final http.Client _client;

  AutonomousWebLearner({
    required this.brain,
    http.Client? client,
  }) : _client = client ?? http.Client();

  Future<LearnResult> learnTopic(String query) async {
    final cleanQuery = query.trim();
    if (cleanQuery.isEmpty) {
      return const LearnResult(learned: false, summary: 'Empty query.');
    }

    final searchUri = Uri.https(
      'en.wikipedia.org',
      '/w/api.php',
      <String, String>{
        'action': 'query',
        'list': 'search',
        'srsearch': cleanQuery,
        'srlimit': '1',
        'format': 'json',
      },
    );

    final searchJson = await _fetchWithRetry(searchUri);
    if (searchJson == null) {
      await brain.enqueueCuriosity(cleanQuery);
      await brain.recordLesson('offline_queue', 'Queued "\$cleanQuery" while offline.');
      return LearnResult(
        learned: false,
        summary: 'I am offline right now. I queued "\$cleanQuery" to learn later.',
      );
    }

    try {
      final decoded = json.decode(searchJson) as Map<String, dynamic>;
      final queryObj = decoded['query'] as Map<String, dynamic>?;
      final hits = (queryObj?['search'] as List<dynamic>?) ?? <dynamic>[];
      if (hits.isEmpty) {
        await brain.enqueueCuriosity(cleanQuery);
        return LearnResult(
          learned: false,
          summary: 'No reliable offline or web summary found for "\$cleanQuery".',
        );
      }

      final topTitle = (hits.first as Map<String, dynamic>)['title'] as String;
      final pageUri = Uri.https(
        'en.wikipedia.org',
        '/api/rest_v1/page/summary/\${Uri.encodeComponent(topTitle.replaceAll(" ", "_"))}',
      );
      if (!_isAllowedPublicUri(pageUri)) {
        return const LearnResult(learned: false, summary: 'Blocked unsafe host.');
      }

      final summaryBody = await _fetchWithRetry(pageUri);
      if (summaryBody == null) {
        await brain.enqueueCuriosity(cleanQuery);
        return LearnResult(
          learned: false,
          summary: 'Could not reach source for "\$cleanQuery". Queued for retry.',
        );
      }

      final pageMap = json.decode(summaryBody) as Map<String, dynamic>;
      final rawExtract = pageMap['extract'] as String? ?? '';
      final distilled = _distillPlainText(rawExtract);
      if (distilled.isEmpty) {
        return const LearnResult(learned: false, summary: 'No extractable text found.');
      }

      final confidence = distilled.length >= 60 ? 0.82 : 0.62;
      await brain.saveKnowledge(
        topic: cleanQuery,
        answer: distilled,
        sourceUrl: pageUri.toString(),
        confidence: confidence,
      );
      final actionableSteps = _extractActionableSteps(distilled);
      await brain.recordLesson(
        actionableSteps.isNotEmpty ? 'ui_procedure' : 'web_learned',
        actionableSteps.isNotEmpty
            ? 'Learned "\$cleanQuery" steps: \${actionableSteps.join(" -> ")}'
            : 'Learned "\$cleanQuery" from public summary.',
      );

      return LearnResult(
        learned: true,
        summary: distilled,
        sourceUrl: pageUri.toString(),
        confidence: confidence,
      );
    } catch (_) {
      await brain.enqueueCuriosity(cleanQuery);
      return LearnResult(
        learned: false,
        summary: 'Queued "\$cleanQuery" for retry.',
      );
    }
  }

  Future<String?> _fetchWithRetry(Uri uri) async {
    if (!_isAllowedPublicUri(uri)) return null;
    for (var attempt = 0; attempt < 2; attempt++) {
      try {
        final response = await _client
            .get(uri, headers: const <String, String>{'User-Agent': 'JarvisOfflineAssistant/1.0'})
            .timeout(const Duration(seconds: 7));
        if (response.statusCode == 200) {
          return response.body;
        }
      } on SocketException {
        return null;
      } on TimeoutException {
        continue;
      } catch (_) {
        continue;
      }
    }
    return null;
  }

  bool _isAllowedPublicUri(Uri uri) {
    if (uri.scheme != 'https') return false;
    final host = uri.host.toLowerCase();
    if (host == 'localhost' ||
        host.endsWith('.local') ||
        host.startsWith('127.') ||
        host.startsWith('10.') ||
        host.startsWith('192.168.') ||
        host.startsWith('169.254.')) {
      return false;
    }
    return host.contains('.');
  }

  String _distillPlainText(String htmlOrText) {
    final withoutScripts = htmlOrText
        .replaceAll(RegExp(r'<script[^>]*>[\\s\\S]*?</script>', caseSensitive: false), ' ')
        .replaceAll(RegExp(r'<style[^>]*>[\\s\\S]*?</style>', caseSensitive: false), ' ')
        .replaceAll(RegExp(r'<[^>]+>'), ' ')
        .replaceAll(RegExp(r'\\s+'), ' ')
        .trim();
    if (withoutScripts.length <= 280) return withoutScripts;
    final cut = withoutScripts.substring(0, 280);
    final lastPeriod = cut.lastIndexOf('.');
    return lastPeriod > 80 ? cut.substring(0, lastPeriod + 1) : '\$cut...';
  }

  List<String> _extractActionableSteps(String text) {
    final sentences = text
        .split(RegExp(r'(?<=[.!?])\\s+'))
        .map((s) => s.trim())
        .where((s) => s.isNotEmpty);
    final actionVerb = RegExp(
      r'^(?:open|tap|click|select|go to|press|scroll|toggle|enable|disable|type|enter|swipe)\\b',
      caseSensitive: false,
    );
    return sentences.where(actionVerb.hasMatch).take(5).toList();
  }
}`,
  },
  {
    id: 'p3-scheduler',
    path: 'lib/brain/brain_scheduler.dart',
    phase: 3,
    language: 'dart',
    title: 'BrainScheduler',
    summary: 'Periodic 3-minute + immediate startup background worker that drains curiosity_queue via AutonomousSkillBrain with re-entrancy lock, BrainStats, and BG_LEARN_* logs.',
    content: `import 'dart:async';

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

      debugPrint('BG_LEARN_START: pending=\${rows.length}');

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
            debugPrint('BG_LEARN_DONE: id=\$id topic="\$query" provider=\${hit.provider}');
            onItemLearned?.call(query, hit.directAnswer.isNotEmpty ? hit.directAnswer : hit.summary);
          } else {
            await JarvisDatabase.markCuriosityAttemptFailed(
              id,
              attempts: attempts,
              error: 'offline_or_no_result',
            );
            debugPrint('BG_LEARN_ERR: id=\$id topic="\$query" attempt=\$attempts');
          }
        } catch (err) {
          await JarvisDatabase.markCuriosityAttemptFailed(
            id,
            attempts: attempts,
            error: err.toString(),
          );
          debugPrint('BG_LEARN_ERR: id=\$id topic="\$query" error=\$err');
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
}`,
  },
  {
    id: 'p4-social-bridge',
    path: 'lib/social/universal_app_bridge.dart',
    phase: 4,
    language: 'dart',
    title: 'UniversalAppBridge',
    summary: 'Dynamic launcher package resolver, fuzzy aliases (insta/fb/messenger/wa/yt/tt), UI tree dumping, clicking, ACTION_SET_TEXT, scrolling, and waitForPackage.',
    content: `import 'package:flutter/services.dart';

class UniversalAppBridge {
  static const MethodChannel _channel = MethodChannel('com.jarvis.app/social');

  static const Map<String, String> fuzzyAliases = <String, String>{
    'insta': 'com.instagram.android',
    'instagram': 'com.instagram.android',
    'fb': 'com.facebook.katana',
    'facebook': 'com.facebook.katana',
    'messenger': 'com.facebook.orca',
    'wa': 'com.whatsapp',
    'whatsapp': 'com.whatsapp',
    'yt': 'com.google.android.youtube',
    'youtube': 'com.google.android.youtube',
    'tt': 'com.zhiliaoapp.musically',
    'tiktok': 'com.zhiliaoapp.musically',
    'discord': 'com.discord',
    'x': 'com.twitter.android',
    'twitter': 'com.twitter.android',
    'spotify': 'com.spotify.music',
    'gmail': 'com.google.android.gm',
    'mail': 'com.google.android.gm',
    'email': 'com.google.android.gm',
    'chrome': 'com.android.chrome',
    'browser': 'com.android.chrome',
    'maps': 'com.google.android.apps.maps',
    'googlemaps': 'com.google.android.apps.maps',
    'calendar': 'com.google.android.calendar',
    'calculator': 'com.google.android.calculator',
    'calc': 'com.google.android.calculator',
    'clock': 'com.google.android.deskclock',
    'alarm': 'com.google.android.deskclock',
    'timer': 'com.google.android.deskclock',
    'contacts': 'com.google.android.contacts',
    'phone': 'com.google.android.dialer',
    'dialer': 'com.google.android.dialer',
    'messages': 'com.google.android.apps.messaging',
    'sms': 'com.google.android.apps.messaging',
    'photos': 'com.google.android.apps.photos',
    'gallery': 'com.google.android.apps.photos',
    'files': 'com.google.android.apps.nbu.files',
    'playstore': 'com.android.vending',
    'telegram': 'org.telegram.messenger',
    'snapchat': 'com.snapchat.android',
    'snap': 'com.snapchat.android',
    'reddit': 'com.reddit.frontpage',
    'linkedin': 'com.linkedin.android',
    'netflix': 'com.netflix.mediaclient',
    'zoom': 'us.zoom.videomeetings',
    'slack': 'com.Slack',
    'notes': 'com.google.android.keep',
    'keep': 'com.google.android.keep',
    'drive': 'com.google.android.apps.docs',
    'music': 'com.google.android.apps.youtube.music',
    'weather': 'com.google.android.apps.weather',
    'settings': 'com.android.settings',
    'camera': 'com.android.camera',
  };

  Future<bool> openPackage(String packageOrAlias) async {
    final pkg = fuzzyAliases[packageOrAlias.toLowerCase().trim()] ?? packageOrAlias;
    final ok = await _channel.invokeMethod<bool>('openPackage', <String, dynamic>{
      'packageName': pkg,
    });
    return ok ?? false;
  }

  Future<bool> waitForPackage(
    String packageOrAlias, {
    int timeoutMs = 4500,
  }) async {
    final pkg = fuzzyAliases[packageOrAlias.toLowerCase().trim()] ?? packageOrAlias;
    final ok = await _channel.invokeMethod<bool>('waitForPackage', <String, dynamic>{
      'packageName': pkg,
      'timeoutMs': timeoutMs,
    });
    return ok ?? false;
  }

  Future<List<Map<String, dynamic>>> dumpUiNodes() async {
    final raw = await _channel.invokeMethod<List<dynamic>>('dumpUiNodes');
    if (raw == null) return <Map<String, dynamic>>[];
    return raw.whereType<Map<dynamic, dynamic>>().map((e) => Map<String, dynamic>.from(e)).toList();
  }

  Future<bool> clickNodeByText(String text) async {
    final ok = await _channel.invokeMethod<bool>('clickNodeByText', <String, dynamic>{
      'text': text,
    });
    return ok ?? false;
  }

  Future<bool> typeText(String text) async {
    final ok = await _channel.invokeMethod<bool>('typeText', <String, dynamic>{
      'text': text,
    });
    return ok ?? false;
  }

  Future<bool> scrollScreen({String direction = 'down'}) async {
    final ok = await _channel.invokeMethod<bool>('scrollScreen', <String, dynamic>{
      'direction': direction,
    });
    return ok ?? false;
  }
}`,
  },
  {
    id: 'p4-gate',
    path: 'lib/services/confirmation_gate.dart',
    phase: 4,
    language: 'dart',
    title: 'ConfirmationGate',
    summary: 'Destructive-action verbal confirmation gate requiring explicit yes/confirm/okay vs no/cancel/stop before executing sensitive steps.',
    content: `enum GateDecision {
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
    return 'Confirm: \$actionLabel. Say yes or no.';
  }

  GateDecision classifyReply(String transcript) {
    final norm = transcript
        .toLowerCase()
        .replaceAll(RegExp(r'[^a-z\\s]'), ' ')
        .replaceAll(RegExp(r'\\s+'), ' ')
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
}`,
  },
];
