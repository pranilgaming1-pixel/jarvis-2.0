import 'package:flutter/foundation.dart';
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
      debugPrint('PHONE_SKILL_SAVED: intent="$cleanKey"');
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
      whereArgs: <Object?>['%$snake%', '%$norm%'],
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
        .replaceAll(RegExp(r"['’`]+"), '')
        .replaceAll(RegExp(r'[^a-z0-9\s]+'), ' ')
        .replaceAll(RegExp(r'\s+'), ' ')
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
    debugPrint('MEM_SAVE: topic="$cleanKey"');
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
      whereArgs: <Object?>['%$clean%', '%$clean%'],
      orderBy: 'updated_at DESC, id DESC',
      limit: limit,
    );
    if (exactRows.isNotEmpty) {
      return exactRows;
    }

    final tokens = clean
        .split(RegExp(r'\s+'))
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
      final haystack = '${row['key_topic'] ?? ''} ${row['fact'] ?? ''}'.toLowerCase();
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
        whereArgs: <Object?>['%$cleanKey%', '%$cleanKey%'],
      );
    }
    if (deleted > 0) {
      debugPrint('MEM_DELETE: topic="$cleanKey" rows=$deleted');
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
      debugPrint('QA_CACHE_PURGE: removed=$deleted stale wikipedia definition rows');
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
      debugPrint('QA_CACHE_DELETE: topic="$clean" rows=$deleted');
    }
    return deleted;
  }

  static String _normalizeCuriosityKey(String raw) {
    return raw
        .trim()
        .toLowerCase()
        .replaceAll(RegExp(r"['’`]+"), '')
        .replaceAll(RegExp(r'[.!?,;:]+'), ' ')
        .replaceAll(RegExp(r'\s+'), ' ')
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
}