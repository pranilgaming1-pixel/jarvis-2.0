import 'package:sqflite/sqflite.dart';

import 'jarvis_database.dart';

class ConversationTurn {
  final int id;
  final String role;
  final String content;
  final String route;
  final String createdAt;

  const ConversationTurn({
    required this.id,
    required this.role,
    required this.content,
    required this.route,
    required this.createdAt,
  });
}

class WorkingContext {
  final String? lastApp;
  final String? lastRecipient;
  final String? lastTopic;
  final String? pendingConfirmation;
  final String updatedAt;

  const WorkingContext({
    this.lastApp,
    this.lastRecipient,
    this.lastTopic,
    this.pendingConfirmation,
    required this.updatedAt,
  });

  WorkingContext copyWith({
    String? lastApp,
    String? lastRecipient,
    String? lastTopic,
    String? pendingConfirmation,
    bool clearPending = false,
  }) {
    return WorkingContext(
      lastApp: lastApp ?? this.lastApp,
      lastRecipient: lastRecipient ?? this.lastRecipient,
      lastTopic: lastTopic ?? this.lastTopic,
      pendingConfirmation: clearPending
          ? null
          : (pendingConfirmation ?? this.pendingConfirmation),
      updatedAt: DateTime.now().toIso8601String(),
    );
  }
}

class BrainContextWindow {
  final List<ConversationTurn> recentTurns;
  final WorkingContext workingContext;
  final List<String> activeScreenNodes;
  final List<String> unreadSocialSummary;
  final List<String> matchingKnowledge;
  final List<String> relevantLessons;
  final Map<String, String> userProfile;

  const BrainContextWindow({
    required this.recentTurns,
    required this.workingContext,
    required this.activeScreenNodes,
    required this.unreadSocialSummary,
    required this.matchingKnowledge,
    required this.relevantLessons,
    required this.userProfile,
  });
}

class BrainMemoryStore {
  bool _ensured = false;

  Future<Database> _core() async {
    final db = await JarvisDatabase.core;
    if (!_ensured) {
      await db.execute('''
        CREATE TABLE IF NOT EXISTS conversation_turns (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          role TEXT NOT NULL,
          content TEXT NOT NULL,
          route TEXT NOT NULL,
          created_at TEXT NOT NULL
        )
      ''');
      await db.execute('''
        CREATE TABLE IF NOT EXISTS working_context (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          last_app TEXT,
          last_recipient TEXT,
          last_topic TEXT,
          pending_confirmation TEXT,
          updated_at TEXT NOT NULL
        )
      ''');
      final existing = await db.query('working_context', where: 'id = 1');
      if (existing.isEmpty) {
        await db.insert('working_context', <String, Object?>{
          'id': 1,
          'last_app': null,
          'last_recipient': null,
          'last_topic': null,
          'pending_confirmation': null,
          'updated_at': DateTime.now().toIso8601String(),
        });
      }
      _ensured = true;
    }
    return db;
  }

  Future<void> appendTurn({
    required String role,
    required String content,
    required String route,
  }) async {
    final db = await _core();
    await db.insert('conversation_turns', <String, Object?>{
      'role': role,
      'content': content.trim(),
      'route': route,
      'created_at': DateTime.now().toIso8601String(),
    });
    // Keep table bounded for fast mobile reads.
    await db.execute('''
      DELETE FROM conversation_turns
      WHERE id NOT IN (
        SELECT id FROM conversation_turns ORDER BY id DESC LIMIT 120
      )
    ''');
  }

  Future<List<ConversationTurn>> recentTurns({int limit = 8}) async {
    final db = await _core();
    final rows = await db.query(
      'conversation_turns',
      orderBy: 'id DESC',
      limit: limit,
    );
    return rows.reversed
        .map(
          (r) => ConversationTurn(
            id: r['id'] as int,
            role: r['role'] as String,
            content: r['content'] as String,
            route: r['route'] as String,
            createdAt: r['created_at'] as String,
          ),
        )
        .toList();
  }

  Future<WorkingContext> loadWorkingContext() async {
    final db = await _core();
    final rows = await db.query('working_context', where: 'id = 1', limit: 1);
    if (rows.isEmpty) {
      return WorkingContext(updatedAt: DateTime.now().toIso8601String());
    }
    final row = rows.first;
    return WorkingContext(
      lastApp: row['last_app'] as String?,
      lastRecipient: row['last_recipient'] as String?,
      lastTopic: row['last_topic'] as String?,
      pendingConfirmation: row['pending_confirmation'] as String?,
      updatedAt: row['updated_at'] as String,
    );
  }

  Future<void> saveWorkingContext(WorkingContext ctx) async {
    final db = await _core();
    await db.insert(
      'working_context',
      <String, Object?>{
        'id': 1,
        'last_app': ctx.lastApp,
        'last_recipient': ctx.lastRecipient,
        'last_topic': ctx.lastTopic,
        'pending_confirmation': ctx.pendingConfirmation,
        'updated_at': ctx.updatedAt,
      },
      conflictAlgorithm: ConflictAlgorithm.replace,
    );
  }

  Future<Map<String, String>> loadUserProfile() async {
    final db = await _core();
    final rows = await db.query('user_profile');
    final map = <String, String>{};
    for (final row in rows) {
      map[row['key'] as String] = row['value'] as String;
    }
    return map;
  }

  Future<void> setProfileEntry(String key, String value) async {
    final db = await _core();
    await db.insert(
      'user_profile',
      <String, Object?>{
        'key': key,
        'value': value,
        'updated_at': DateTime.now().toIso8601String(),
      },
      conflictAlgorithm: ConflictAlgorithm.replace,
    );
  }

  Future<List<String>> unreadSocialSummary({int limit = 5}) async {
    final db = await _core();
    final rows = await db.query(
      'social_inbox',
      where: 'is_read = 0',
      orderBy: 'id DESC',
      limit: limit,
    );
    return rows
        .map((r) => '${r['sender']} (${r['app_name']}): ${r['message_text']}')
        .toList();
  }

  Future<List<String>> matchingKnowledge(String query, {int limit = 3}) async {
    final autoDb = await JarvisDatabase.autonomous;
    final rows = await autoDb.query('knowledge_base', orderBy: 'confidence DESC');
    final tokens = query
        .toLowerCase()
        .replaceAll(RegExp(r'[^a-z0-9\s]'), ' ')
        .split(RegExp(r'\s+'))
        .where((w) => w.length > 2)
        .toSet();
    if (tokens.isEmpty) return const <String>[];

    final scored = <MapEntry<double, String>>[];
    for (final row in rows) {
      final hay = '${row['topic']} ${row['answer']}'.toLowerCase();
      var hits = 0;
      for (final token in tokens) {
        if (hay.contains(token)) hits++;
      }
      if (hits > 0) {
        final score = hits / tokens.length;
        scored.add(MapEntry(score, '${row['topic']}: ${row['answer']}'));
      }
    }
    scored.sort((a, b) => b.key.compareTo(a.key));
    return scored.take(limit).map((e) => e.value).toList();
  }

  Future<List<String>> relevantLessons(String query, {int limit = 4}) async {
    final autoDb = await JarvisDatabase.autonomous;
    final rows = await autoDb.query(
      'lessons_learned',
      orderBy: 'id DESC',
      limit: 20,
    );
    final lower = query.toLowerCase();
    final exact = <String>[];
    final general = <String>[];
    for (final row in rows) {
      final summary = '[${row['category']}] ${row['summary']}';
      final hay = summary.toLowerCase();
      if (lower.split(RegExp(r'\s+')).any((w) => w.length > 3 && hay.contains(w))) {
        exact.add(summary);
      } else {
        general.add(summary);
      }
    }
    return <String>[...exact, ...general].take(limit).toList();
  }

  Future<void> recordLesson(String category, String summary) async {
    final autoDb = await JarvisDatabase.autonomous;
    await autoDb.insert('lessons_learned', <String, Object?>{
      'category': category,
      'summary': summary,
      'confidence': 0.78,
      'created_at': DateTime.now().toIso8601String(),
    });
  }

  Future<BrainContextWindow> buildContextWindow({
    required String utterance,
    List<String> activeScreenNodes = const <String>[],
  }) async {
    final results = await Future.wait<dynamic>(<Future<dynamic>>[
      recentTurns(limit: 8),
      loadWorkingContext(),
      unreadSocialSummary(limit: 5),
      matchingKnowledge(utterance, limit: 3),
      relevantLessons(utterance, limit: 4),
      loadUserProfile(),
    ]);

    return BrainContextWindow(
      recentTurns: results[0] as List<ConversationTurn>,
      workingContext: results[1] as WorkingContext,
      activeScreenNodes: activeScreenNodes.take(24).toList(),
      unreadSocialSummary: results[2] as List<String>,
      matchingKnowledge: results[3] as List<String>,
      relevantLessons: results[4] as List<String>,
      userProfile: results[5] as Map<String, String>,
    );
  }
}