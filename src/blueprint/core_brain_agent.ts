import type { BlueprintFile } from '../engine/types';

export const CORE_BRAIN_AGENT_FILES: BlueprintFile[] = [
  {
    id: 'p3-memory-store',
    path: 'lib/brain/brain_memory_store.dart',
    phase: 3,
    language: 'dart',
    title: 'BrainMemoryStore',
    summary:
      'SQLite memory store (jarvis_brain.db) for conversation_turns, working_context (last_app, last_recipient, last_topic, pending_confirmation), episodic_memory, knowledge_base, lessons_learned, social_inbox, and compact context window assembly.',
    content: `import 'package:sqflite/sqflite.dart';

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
        .map((r) => '\${r['sender']} (\${r['app_name']}): \${r['message_text']}')
        .toList();
  }

  Future<List<String>> matchingKnowledge(String query, {int limit = 3}) async {
    final autoDb = await JarvisDatabase.autonomous;
    final rows = await autoDb.query('knowledge_base', orderBy: 'confidence DESC');
    final tokens = query
        .toLowerCase()
        .replaceAll(RegExp(r'[^a-z0-9\\s]'), ' ')
        .split(RegExp(r'\\s+'))
        .where((w) => w.length > 2)
        .toSet();
    if (tokens.isEmpty) return const <String>[];

    final scored = <MapEntry<double, String>>[];
    for (final row in rows) {
      final hay = '\${row['topic']} \${row['answer']}'.toLowerCase();
      var hits = 0;
      for (final token in tokens) {
        if (hay.contains(token)) hits++;
      }
      if (hits > 0) {
        final score = hits / tokens.length;
        scored.add(MapEntry(score, '\${row['topic']}: \${row['answer']}'));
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
      final summary = '[\${row['category']}] \${row['summary']}';
      final hay = summary.toLowerCase();
      if (lower.split(RegExp(r'\\s+')).any((w) => w.length > 3 && hay.contains(w))) {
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
}`,
  },
  {
    id: 'p3-tool-registry',
    path: 'lib/brain/tool_registry.dart',
    phase: 3,
    language: 'dart',
    title: 'ToolRegistry',
    summary:
      'Typed executable tool registry wrapping System (com.jarvis.app/system), App/Social (com.jarvis.app/social), and Brain/Web tools with destructive-action tagging.',
    content: `import '../phone/phone_brain.dart';
import '../social/universal_app_bridge.dart';
import 'autonomous_skill_brain.dart';
import 'autonomous_web_learner.dart';
import 'brain_memory_store.dart';
import 'jarvis_brain_engine.dart';

class ToolCall {
  final String name;
  final Map<String, dynamic> args;
  final bool requiresConfirmation;
  final String? confirmationLabel;

  const ToolCall({
    required this.name,
    this.args = const <String, dynamic>{},
    this.requiresConfirmation = false,
    this.confirmationLabel,
  });
}

class ToolExecutionResult {
  final bool ok;
  final String summary;
  final Map<String, dynamic> data;
  final String? error;

  const ToolExecutionResult({
    required this.ok,
    required this.summary,
    this.data = const <String, dynamic>{},
    this.error,
  });
}

typedef ToolHandler = Future<ToolExecutionResult> Function(Map<String, dynamic> args);

class ToolSpec {
  final String name;
  final String description;
  final bool destructive;
  final ToolHandler handler;

  const ToolSpec({
    required this.name,
    required this.description,
    required this.handler,
    this.destructive = false,
  });
}

class ToolRegistry {
  final Map<String, ToolSpec> _tools = <String, ToolSpec>{};

  void register(ToolSpec spec) {
    _tools[spec.name] = spec;
  }

  ToolSpec? lookup(String name) => _tools[name];
  List<ToolSpec> get allTools => _tools.values.toList(growable: false);

  Future<ToolExecutionResult> invoke(ToolCall call) async {
    final spec = _tools[call.name];
    if (spec == null) {
      return ToolExecutionResult(
        ok: false,
        summary: 'Unknown tool: \${call.name}.',
        error: 'tool_not_registered',
      );
    }
    try {
      return await spec.handler(call.args);
    } catch (err) {
      return ToolExecutionResult(
        ok: false,
        summary: 'Tool \${call.name} failed.',
        error: err.toString(),
      );
    }
  }

  static ToolRegistry createDefault({
    required PhoneBrain phoneBrain,
    required UniversalAppBridge socialBridge,
    required JarvisBrainEngine brainEngine,
    required BrainMemoryStore memoryStore,
    required AutonomousWebLearner webLearner,
    AutonomousSkillBrain? skillBrain,
  }) {
    final registry = ToolRegistry();

    // System tools (com.jarvis.app/system)
    registry.register(ToolSpec(
      name: 'set_torch',
      description: 'Turn phone flashlight on or off.',
      handler: (args) async {
        final enabled = args['enabled'] as bool? ?? false;
        final ok = await phoneBrain.setTorch(enabled);
        return ToolExecutionResult(
          ok: ok,
          summary: enabled ? 'Flashlight on.' : 'Flashlight off.',
          data: <String, dynamic>{'enabled': enabled},
          error: ok ? null : 'torch_unavailable_or_camera_permission_denied',
        );
      },
    ));

    registry.register(ToolSpec(
      name: 'set_volume',
      description: 'Raise, lower, or mute media volume.',
      handler: (args) async {
        final mute = args['mute'] as bool? ?? false;
        if (mute) {
          final ok = await phoneBrain.muteVolume();
          return ToolExecutionResult(
            ok: ok,
            summary: ok ? 'Volume muted.' : 'Could not mute volume.',
            data: const <String, dynamic>{'muted': true, 'level': 0},
            error: ok ? null : 'audio_manager_error',
          );
        }
        final delta = args['delta'] as int? ?? 0;
        final level = await phoneBrain.adjustVolume(delta);
        final ok = level >= 0;
        return ToolExecutionResult(
          ok: ok,
          summary: ok ? 'Volume level \$level.' : 'Volume change failed.',
          data: <String, dynamic>{'level': level},
          error: ok ? null : 'audio_manager_error',
        );
      },
    ));

    registry.register(ToolSpec(
      name: 'get_battery',
      description: 'Read current battery percentage.',
      handler: (_) async {
        final pct = await phoneBrain.getBatteryLevel();
        final ok = pct >= 0;
        return ToolExecutionResult(
          ok: ok,
          summary: ok ? 'Battery at \$pct%.' : 'Could not read battery.',
          data: <String, dynamic>{'percent': pct},
          error: ok ? null : 'battery_unavailable',
        );
      },
    ));

    registry.register(ToolSpec(
      name: 'get_time',
      description: 'Read current local device time.',
      handler: (_) async {
        final now = DateTime.now();
        final hour12 = now.hour % 12 == 0 ? 12 : now.hour % 12;
        final minute = now.minute.toString().padLeft(2, '0');
        final suffix = now.hour >= 12 ? 'PM' : 'AM';
        return ToolExecutionResult(
          ok: true,
          summary: 'It is \$hour12:\$minute \$suffix.',
          data: <String, dynamic>{'iso': now.toIso8601String()},
        );
      },
    ));

    registry.register(ToolSpec(
      name: 'get_date',
      description: 'Read today\\'s local weekday and calendar date.',
      handler: (_) async {
        final now = DateTime.now();
        const weekdays = <String>[
          'Monday',
          'Tuesday',
          'Wednesday',
          'Thursday',
          'Friday',
          'Saturday',
          'Sunday',
        ];
        const months = <String>[
          'January',
          'February',
          'March',
          'April',
          'May',
          'June',
          'July',
          'August',
          'September',
          'October',
          'November',
          'December',
        ];
        final weekday = weekdays[now.weekday - 1];
        final month = months[now.month - 1];
        final formatted = '\$weekday, \$month \${now.day}, \${now.year}';
        return ToolExecutionResult(
          ok: true,
          summary: 'Today is \$formatted.',
          data: <String, dynamic>{
            'iso': now.toIso8601String(),
            'formatted': formatted,
          },
        );
      },
    ));

    registry.register(ToolSpec(
      name: 'press_global',
      description: 'Trigger global Android action (HOME, BACK, RECENTS, NOTIFICATIONS, QUICK_SETTINGS, TAKE_SCREENSHOT, LOCK_SCREEN).',
      destructive: true,
      handler: (args) async {
        final action = (args['action'] as String? ?? '').toUpperCase();
        final ok = await phoneBrain.globalAction(action);
        return ToolExecutionResult(
          ok: ok,
          summary: ok ? '\$action done.' : 'Accessibility action \$action failed.',
          data: <String, dynamic>{'action': action},
          error: ok ? null : 'accessibility_service_disabled_or_rejected',
        );
      },
    ));

    // App / Social tools (com.jarvis.app/social)
    registry.register(ToolSpec(
      name: 'open_app',
      description: 'Launch any installed app by alias, name, or package.',
      handler: (args) async {
        final raw = (args['app'] as String? ?? '').trim();
        final cleaned = raw
            .replaceFirst(RegExp(r'^(?:the|my)\\s+', caseSensitive: false), '')
            .replaceFirst(RegExp(r'\\s+app$', caseSensitive: false), '')
            .trim();
        final key = cleaned.toLowerCase().replaceAll(RegExp(r'[^a-z0-9]'), '');
        final pkg = UniversalAppBridge.fuzzyAliases[cleaned.toLowerCase()] ??
            UniversalAppBridge.fuzzyAliases[key];
        final ok = pkg != null
            ? await socialBridge.openPackage(pkg)
            : await phoneBrain.openApp(cleaned);
        return ToolExecutionResult(
          ok: ok,
          summary: ok ? 'Opening \$cleaned.' : 'Could not open \$cleaned.',
          data: <String, dynamic>{'app': cleaned, 'package': pkg ?? cleaned},
          error: ok ? null : 'app_not_installed',
        );
      },
    ));

    registry.register(ToolSpec(
      name: 'wait_for_app',
      description: 'Wait until Accessibility reports the requested package in foreground.',
      handler: (args) async {
        final pkg = (args['package'] as String? ?? '').trim();
        final timeoutMs = args['timeoutMs'] as int? ?? 4500;
        final ok = await socialBridge.waitForPackage(pkg, timeoutMs: timeoutMs);
        return ToolExecutionResult(
          ok: ok,
          summary: ok ? '\$pkg ready.' : '\$pkg did not reach foreground.',
          data: <String, dynamic>{'package': pkg},
          error: ok ? null : 'wait_for_package_timeout',
        );
      },
    ));

    registry.register(ToolSpec(
      name: 'read_screen',
      description: 'Read interactive UI nodes from active Accessibility window.',
      handler: (_) async {
        final nodes = await socialBridge.dumpUiNodes();
        final labels = nodes
            .map((n) => (n['text'] as String? ?? '').trim())
            .where((t) => t.isNotEmpty)
            .take(20)
            .toList();
        return ToolExecutionResult(
          ok: nodes.isNotEmpty,
          summary: labels.isEmpty ? 'Screen empty or inaccessible.' : 'Read \${labels.length} screen items.',
          data: <String, dynamic>{'nodes': nodes, 'labels': labels},
          error: nodes.isEmpty ? 'accessibility_empty_window' : null,
        );
      },
    ));

    registry.register(ToolSpec(
      name: 'click_text',
      description: 'Click a visible UI button/node matching text.',
      handler: (args) async {
        final text = (args['text'] as String? ?? '').trim();
        final ok = await socialBridge.clickNodeByText(text);
        return ToolExecutionResult(
          ok: ok,
          summary: ok ? 'Clicked "\$text".' : 'Could not find "\$text" on screen.',
          data: <String, dynamic>{'text': text},
          error: ok ? null : 'node_not_found',
        );
      },
    ));

    registry.register(ToolSpec(
      name: 'type_text',
      description: 'Type text into the active editable field via ACTION_SET_TEXT.',
      destructive: true,
      handler: (args) async {
        final text = (args['text'] as String? ?? '').trim();
        final ok = await socialBridge.typeText(text);
        return ToolExecutionResult(
          ok: ok,
          summary: ok ? 'Message drafted.' : 'No editable input box found.',
          data: <String, dynamic>{'text': text},
          error: ok ? null : 'editable_node_missing',
        );
      },
    ));

    registry.register(ToolSpec(
      name: 'scroll',
      description: 'Scroll screen up or down via Accessibility gesture.',
      handler: (args) async {
        final direction = (args['direction'] as String? ?? 'down').toLowerCase();
        final ok = await socialBridge.scrollScreen(direction: direction);
        return ToolExecutionResult(
          ok: ok,
          summary: ok ? 'Scrolling \$direction.' : 'Scroll failed.',
          data: <String, dynamic>{'direction': direction},
          error: ok ? null : 'gesture_dispatch_failed',
        );
      },
    ));

    registry.register(ToolSpec(
      name: 'read_notifications',
      description: 'Summarize unread notifications stored in SQLite social_inbox.',
      handler: (_) async {
        final unread = await brainEngine.readAndMarkUnreadSocial();
        if (unread.isEmpty) {
          return const ToolExecutionResult(
            ok: true,
            summary: 'No unread messages.',
            data: <String, dynamic>{'count': 0},
          );
        }
        final latest = unread.first;
        final text = unread
            .take(4)
            .map((m) => '\${m.sender} on \${m.appName} says "\${m.text}"')
            .join('. ');
        return ToolExecutionResult(
          ok: true,
          summary: '\${unread.length} unread: \$text.',
          data: <String, dynamic>{
            'count': unread.length,
            'lastSender': latest.sender,
            'lastApp': latest.appName,
          },
        );
      },
    ));

    // Brain / Web tools
    registry.register(ToolSpec(
      name: 'recall_knowledge',
      description: 'Recall stored facts from local SQLite knowledge_base.',
      handler: (args) async {
        final query = (args['query'] as String? ?? '').trim();
        final hit = await brainEngine.recallKnowledge(query);
        if (hit == null) {
          return const ToolExecutionResult(
            ok: false,
            summary: 'No local memory match.',
            error: 'knowledge_miss',
          );
        }
        return ToolExecutionResult(
          ok: true,
          summary: hit.answer,
          data: <String, dynamic>{
            'topic': hit.topic,
            'confidence': hit.confidence,
            'hits': hit.hitCount,
          },
        );
      },
    ));

    registry.register(ToolSpec(
      name: 'web_learn',
      description: 'Answer online via Gemini Search grounding or multi-source web extraction, persist to knowledge_base, or queue offline.',
      handler: (args) async {
        final query = (args['query'] as String? ?? '').trim();
        if (skillBrain != null) {
          final skillResult = await skillBrain.resolveOrLearn(query);
          return ToolExecutionResult(
            ok: skillResult.answered,
            summary: skillResult.text,
            data: <String, dynamic>{
              'route': skillResult.route,
              'sourceUrl': skillResult.sourceUrl ?? '',
              'summary': skillResult.summary ?? '',
            },
            error: skillResult.answered ? null : 'offline_or_no_result',
          );
        }
        final learned = await webLearner.learnTopic(query);
        return ToolExecutionResult(
          ok: learned.learned,
          summary: learned.summary,
          data: <String, dynamic>{
            'sourceUrl': learned.sourceUrl,
            'confidence': learned.confidence,
          },
          error: learned.learned ? null : 'offline_or_no_result',
        );
      },
    ));

    registry.register(ToolSpec(
      name: 'save_lesson',
      description: 'Persist an operational rule into SQLite lessons_learned.',
      handler: (args) async {
        final category = (args['category'] as String? ?? 'agent').trim();
        final summary = (args['summary'] as String? ?? '').trim();
        await memoryStore.recordLesson(category, summary);
        return const ToolExecutionResult(
          ok: true,
          summary: 'Lesson saved.',
        );
      },
    ));

    return registry;
  }
}`,
  },
  {
    id: 'p3-agent-planner',
    path: 'lib/brain/agent_planner.dart',
    phase: 3,
    language: 'dart',
    title: 'AgentPlanner',
    summary:
      'Pluggable BrainReasoner interface plus deterministic zero-API offline multi-step planner handling follow-ups ("reply to him", "scroll down more", "open it") from working_context.',
    content: `import '../social/universal_app_bridge.dart';
import 'brain_memory_store.dart';
import 'tool_registry.dart';

class AgentPlan {
  final List<ToolCall> steps;
  final String? conversationalAnswer;
  final String? updatedLastApp;
  final String? updatedLastRecipient;
  final String? updatedLastTopic;

  const AgentPlan({
    required this.steps,
    this.conversationalAnswer,
    this.updatedLastApp,
    this.updatedLastRecipient,
    this.updatedLastTopic,
  });

  bool get isEmpty => steps.isEmpty && (conversationalAnswer == null || conversationalAnswer!.isEmpty);
}

/// Pluggable reasoner interface.
/// Ships with OfflineRuleReasoner (zero API keys). An optional on-device or
/// remote LLM adapter can implement this interface later without changing execution.
abstract class BrainReasoner {
  Future<AgentPlan> plan({
    required String utterance,
    required BrainContextWindow context,
  });
}

class OfflineRuleReasoner implements BrainReasoner {
  @override
  Future<AgentPlan> plan({
    required String utterance,
    required BrainContextWindow context,
  }) async {
    final segments = _splitSteps(utterance);
    final calls = <ToolCall>[];
    String? nextApp;
    String? nextRecipient;
    String? nextTopic;

    for (final rawStep in segments) {
      final norm = _normalize(rawStep);
      if (norm.isEmpty) continue;

      // Contextual follow-up: "reply to him/her/them" using working_context
      if (RegExp(r'^(reply|respond|text back|message back)\\b').hasMatch(norm)) {
        final target = context.workingContext.lastRecipient ?? 'last sender';
        final app = context.workingContext.lastApp ?? 'WhatsApp';
        final quoted = RegExp(r'"([^"]*)"' '|' r"'([^']*)'").firstMatch(rawStep);
        final body = quoted?.group(1) ?? quoted?.group(2) ?? rawStep.replaceFirst(RegExp(r'^(reply|respond)(\\s+to\\s+\\w+)?(\\s+saying)?\\s*', caseSensitive: false), '').trim();
        nextApp = app;
        nextRecipient = target;
        calls.add(ToolCall(name: 'open_app', args: <String, dynamic>{'app': app}));
        calls.add(ToolCall(
          name: 'wait_for_app',
          args: <String, dynamic>{
            'package': UniversalAppBridge.fuzzyAliases[app.toLowerCase()] ?? app,
          },
        ));
        calls.add(ToolCall(
          name: 'type_text',
          args: <String, dynamic>{'text': body.isEmpty ? 'On it.' : body},
          requiresConfirmation: true,
          confirmationLabel: 'Reply to \$target on \$app: "\$body"',
        ));
        continue;
      }

      // Destructive send / DM / post
      if (RegExp(r'^(send|dm|post|message)\\b').hasMatch(norm)) {
        final quoted = RegExp(r'"([^"]*)"' '|' r"'([^']*)'").firstMatch(rawStep);
        final body = quoted?.group(1) ?? quoted?.group(2) ?? rawStep;
        calls.add(ToolCall(
          name: 'type_text',
          args: <String, dynamic>{'text': body},
          requiresConfirmation: true,
          confirmationLabel: 'Send message "\$body"',
        ));
        continue;
      }

      // Hardware / System
      if (RegExp(r'\\b(turn on|enable)\\s+(the\\s+)?(flashlight|torch|light)\\b').hasMatch(norm) || norm == 'flashlight on') {
        calls.add(const ToolCall(name: 'set_torch', args: <String, dynamic>{'enabled': true}));
        continue;
      }
      if (RegExp(r'\\b(turn off|disable)\\s+(the\\s+)?(flashlight|torch|light)\\b').hasMatch(norm) || norm == 'flashlight off') {
        calls.add(const ToolCall(name: 'set_torch', args: <String, dynamic>{'enabled': false}));
        continue;
      }
      if (RegExp(r'\\b(volume up|louder|turn up volume)\\b').hasMatch(norm)) {
        calls.add(const ToolCall(name: 'set_volume', args: <String, dynamic>{'delta': 1}));
        continue;
      }
      if (RegExp(r'\\b(mute|silence|volume zero)\\b').hasMatch(norm)) {
        calls.add(const ToolCall(name: 'set_volume', args: <String, dynamic>{'mute': true}));
        continue;
      }
      if (RegExp(r'\\b(volume down|quieter|turn down volume)\\b').hasMatch(norm)) {
        calls.add(const ToolCall(name: 'set_volume', args: <String, dynamic>{'delta': -1}));
        continue;
      }
      if (norm.contains('battery')) {
        calls.add(const ToolCall(name: 'get_battery'));
        continue;
      }
      if (RegExp(r'\\b(whats\\s+(?:the\\s+)?(?:current\\s+)?time|what\\s+is\\s+(?:the\\s+)?(?:current\\s+)?time|time is it|tell me the time|current time|time now|what time)\\b').hasMatch(norm) || norm == 'time') {
        calls.add(const ToolCall(name: 'get_time'));
        continue;
      }
      if (RegExp(r'\\b(whats\\s+(?:todays\\s+|the\\s+|current\\s+)?(?:date|day)|what\\s+is\\s+(?:todays\\s+|the\\s+|current\\s+)?(?:date|day)|what\\s+(?:day|date)\\s+is\\s+it|todays\\s+date|today\\s+date|date today|day today|tell me the date|what day is today|current date|date is it)\\b').hasMatch(norm) || norm == 'date' || norm == 'today') {
        calls.add(const ToolCall(name: 'get_date'));
        continue;
      }
      if (RegExp(r'\\block\\s+(the\\s+)?(screen|phone)\\b').hasMatch(norm)) {
        calls.add(const ToolCall(
          name: 'press_global',
          args: <String, dynamic>{'action': 'LOCK_SCREEN'},
          requiresConfirmation: true,
          confirmationLabel: 'Lock screen',
        ));
        continue;
      }
      if (norm.contains('screenshot')) {
        calls.add(const ToolCall(name: 'press_global', args: <String, dynamic>{'action': 'TAKE_SCREENSHOT'}));
        continue;
      }
      if (RegExp(r'\\b(go home|home screen)\\b').hasMatch(norm)) {
        calls.add(const ToolCall(name: 'press_global', args: <String, dynamic>{'action': 'HOME'}));
        continue;
      }
      if (RegExp(r'\\b(go back|back)\\b').hasMatch(norm)) {
        calls.add(const ToolCall(name: 'press_global', args: <String, dynamic>{'action': 'BACK'}));
        continue;
      }

      // Contextual scroll ("scroll down more", "keep scrolling")
      if (RegExp(r'\\bscroll\\s+(down|up)\\b|\\bscroll\\s+more\\b').hasMatch(norm)) {
        final dir = norm.contains('up') ? 'up' : 'down';
        calls.add(ToolCall(name: 'scroll', args: <String, dynamic>{'direction': dir}));
        continue;
      }

      // Social inbox
      if (RegExp(r'\\b(unread|messages|notifications|inbox)\\b').hasMatch(norm)) {
        calls.add(const ToolCall(name: 'read_notifications'));
        continue;
      }

      // Open / Launch any app (with wait_for_app pacing)
      final openMatch = RegExp(r'^(?:open|launch|start)\\s+(.+)$').firstMatch(norm);
      if (openMatch != null) {
        final requested = openMatch
            .group(1)!
            .trim()
            .replaceFirst(RegExp(r'^(?:the|my)\\s+'), '')
            .replaceFirst(RegExp(r'\\s+app$'), '')
            .trim();
        final resolvedApp = requested == 'it' ? (context.workingContext.lastApp ?? requested) : requested;
        final compact = resolvedApp.toLowerCase().replaceAll(RegExp(r'[^a-z0-9]'), '');
        final pkg = UniversalAppBridge.fuzzyAliases[resolvedApp.toLowerCase()] ??
            UniversalAppBridge.fuzzyAliases[compact];
        nextApp = resolvedApp;
        calls.add(ToolCall(name: 'open_app', args: <String, dynamic>{'app': resolvedApp}));
        if (pkg != null) {
          calls.add(ToolCall(name: 'wait_for_app', args: <String, dynamic>{'package': pkg}));
        }
        continue;
      }

      // Click visible text on screen
      final clickMatch = RegExp(r'^(?:tap|click|press)\\s+(.+)$').firstMatch(norm);
      if (clickMatch != null) {
        calls.add(ToolCall(name: 'click_text', args: <String, dynamic>{'text': clickMatch.group(1)!.trim()}));
        continue;
      }

      // Conversational / knowledge question fallback
      nextTopic = norm;
      calls.add(ToolCall(name: 'recall_knowledge', args: <String, dynamic>{'query': norm}));
    }

    return AgentPlan(
      steps: calls,
      updatedLastApp: nextApp,
      updatedLastRecipient: nextRecipient,
      updatedLastTopic: nextTopic,
    );
  }

  List<String> _splitSteps(String raw) {
    final withoutWake = raw.trim().replaceFirst(
      RegExp(r'^(?:(?:hey|hi|ok|okay)\\s+)?(?:jarvis|jar\\s+vis|chavis|service)[\\s,!.:;-]*', caseSensitive: false),
      '',
    );
    final quoted = <String>[];
    final masked = withoutWake.replaceAllMapped(RegExp(r'"([^"]*)"' '|' r"'([^']*)'"), (m) {
      final token = '__Q\${quoted.length}__';
      quoted.add(m.group(0) ?? '');
      return token;
    });
    return masked
        .split(RegExp(r'\\s*(?:;|\\band\\s+then\\b|\\bafter\\s+that\\b|\\bthen\\b|\\balso\\b|\\band\\b|,)\\s*', caseSensitive: false))
        .map((s) => s.trim())
        .where((s) => s.isNotEmpty)
        .map((s) => s.replaceAllMapped(RegExp(r'__Q(\\d+)__'), (m) => quoted[int.parse(m.group(1)!)]))
        .toList();
  }

  String _normalize(String input) {
    var out = input
        .toLowerCase()
        .replaceAll(RegExp(r"['’\`]+"), '')
        .replaceAll(RegExp(r'[.!?,;:]+'), ' ')
        .replaceAll(RegExp(r'\\s+'), ' ')
        .trim();
    final prefixes = <RegExp>[
      RegExp(r'^(hey|hi|ok|okay)\\s+jarvis\\s*'),
      RegExp(r'^(jarvis|jar\\s+vis|chavis|service)\\s*'),
      RegExp(r'^(please|kindly)\\s+'),
      RegExp(r'^(can|could|would|will)\\s+you\\s+'),
    ];
    var changed = true;
    while (changed) {
      changed = false;
      for (final re in prefixes) {
        final next = out.replaceFirst(re, '').trim();
        if (next != out) {
          out = next;
          changed = true;
        }
      }
    }
    return out;
  }
}

class AgentPlanner {
  final BrainReasoner reasoner;

  AgentPlanner({BrainReasoner? reasoner})
      : reasoner = reasoner ?? OfflineRuleReasoner();

  Future<AgentPlan> buildPlan({
    required String utterance,
    required BrainContextWindow context,
  }) {
    return reasoner.plan(utterance: utterance, context: context);
  }
}`,
  },
  {
    id: 'p3-agent-executor',
    path: 'lib/brain/agent_executor.dart',
    phase: 3,
    language: 'dart',
    title: 'AgentExecutor',
    summary:
      'Closed Observe → Think → Act → Verify loop with ConfirmationGate protection, retry-once alternative selector (scroll to find text), lessons_learned capture on failure, and structured AgentTurnResult.',
    content: `import '../services/confirmation_gate.dart';
import 'agent_planner.dart';
import 'brain_memory_store.dart';
import 'tool_registry.dart';

class AgentTurnResult {
  final String spokenReply;
  final List<String> executedActions;
  final List<String> verifiedFailures;
  final WorkingContext updatedContext;
  final bool pausedForConfirmation;
  final String? confirmationLabel;
  final String route;

  const AgentTurnResult({
    required this.spokenReply,
    required this.executedActions,
    required this.verifiedFailures,
    required this.updatedContext,
    this.pausedForConfirmation = false,
    this.confirmationLabel,
    this.route = 'agent_loop',
  });
}

class AgentExecutor {
  final ToolRegistry tools;
  final BrainMemoryStore memoryStore;
  final ConfirmationGate gate;

  const AgentExecutor({
    required this.tools,
    required this.memoryStore,
    required this.gate,
  });

  Future<AgentTurnResult> executePlan({
    required AgentPlan plan,
    required WorkingContext currentContext,
  }) async {
    var nextCtx = currentContext.copyWith(
      lastApp: plan.updatedLastApp,
      lastRecipient: plan.updatedLastRecipient,
      lastTopic: plan.updatedLastTopic,
    );

    final executed = <String>[];
    final failures = <String>[];
    final spokenParts = <String>[];

    for (var i = 0; i < plan.steps.length; i++) {
      final call = plan.steps[i];
      final spec = tools.lookup(call.name);
      final needsConfirm = call.requiresConfirmation || (spec?.destructive ?? false);

      // Special case: non-destructive global actions (HOME, BACK, TAKE_SCREENSHOT) bypass lock gate.
      final isSafeGlobal = call.name == 'press_global' &&
          (call.args['action'] as String? ?? '').toUpperCase() != 'LOCK_SCREEN';

      if (needsConfirm && !isSafeGlobal) {
        final label = call.confirmationLabel ?? '\${call.name} \${call.args}';
        final prompt = gate.requestConfirmation(
          actionLabel: label,
          onConfirmed: () async {
            final res = await tools.invoke(call);
            if (!res.ok) {
              await memoryStore.recordLesson(
                'tool_failure',
                'Confirmed \${call.name} failed: \${res.error ?? res.summary}',
              );
              return 'Could not complete \$label: \${res.summary}';
            }
            return res.summary;
          },
        );
        nextCtx = nextCtx.copyWith(pendingConfirmation: label);
        await memoryStore.saveWorkingContext(nextCtx);
        return AgentTurnResult(
          spokenReply: prompt,
          executedActions: executed,
          verifiedFailures: failures,
          updatedContext: nextCtx,
          pausedForConfirmation: true,
          confirmationLabel: label,
          route: 'gate',
        );
      }

      // ACT
      var result = await tools.invoke(call);

      // VERIFY & SELF-CORRECT (retry once with alternative strategy)
      if (!result.ok && call.name == 'click_text') {
        await tools.invoke(const ToolCall(name: 'scroll', args: <String, dynamic>{'direction': 'down'}));
        result = await tools.invoke(call);
      }

      if (!result.ok && call.name == 'recall_knowledge') {
        final webResult = await tools.invoke(ToolCall(name: 'web_learn', args: call.args));
        result = webResult;
      }

      if (result.ok) {
        executed.add(call.name);
        spokenParts.add(result.summary);
        if (call.name == 'read_notifications') {
          final lastSender = result.data['lastSender'] as String?;
          final lastApp = result.data['lastApp'] as String?;
          nextCtx = nextCtx.copyWith(lastRecipient: lastSender, lastApp: lastApp);
        }
      } else {
        failures.add('\${call.name}: \${result.error ?? result.summary}');
        await memoryStore.recordLesson(
          'execution_failure',
          'Step \${call.name}(\${call.args}) failed (\${result.error ?? "unknown"}). Avoid blind success reply.',
        );
        spokenParts.add(result.summary);
      }
    }

    nextCtx = nextCtx.copyWith(clearPending: true);
    await memoryStore.saveWorkingContext(nextCtx);

    final reply = spokenParts.isEmpty
        ? (plan.conversationalAnswer ?? 'Done.')
        : spokenParts.join(' ');

    return AgentTurnResult(
      spokenReply: reply,
      executedActions: executed,
      verifiedFailures: failures,
      updatedContext: nextCtx,
      route: failures.isEmpty ? 'agent_verified' : 'agent_partial_failure',
    );
  }
}`,
  },
  {
    id: 'p3-core-brain',
    path: 'lib/brain/jarvis_core_brain.dart',
    phase: 3,
    language: 'dart',
    title: 'JarvisCoreBrain',
    summary:
      'Main Observe → Think → Act → Verify orchestrator connecting BrainMemoryStore, AgentPlanner, ToolRegistry, AgentExecutor, ConfirmationGate, and JarvisResponseEngine.',
    content: `import '../phone/phone_brain.dart';
import '../response/jarvis_response_engine.dart';
import '../services/confirmation_gate.dart';
import '../social/universal_app_bridge.dart';
import 'agent_executor.dart';
import 'agent_planner.dart';
import 'autonomous_skill_brain.dart';
import 'autonomous_web_learner.dart';
import 'brain_memory_store.dart';
import 'jarvis_brain_engine.dart';
import 'tool_registry.dart';

class JarvisCoreBrain {
  final JarvisBrainEngine brainEngine;
  final BrainMemoryStore memoryStore;
  final ToolRegistry toolRegistry;
  final AgentPlanner planner;
  final AgentExecutor executor;
  final ConfirmationGate gate;
  final JarvisResponseEngine responseEngine;
  final UniversalAppBridge socialBridge;

  JarvisCoreBrain._({
    required this.brainEngine,
    required this.memoryStore,
    required this.toolRegistry,
    required this.planner,
    required this.executor,
    required this.gate,
    required this.responseEngine,
    required this.socialBridge,
  });

  factory JarvisCoreBrain.create({
    required PhoneBrain phoneBrain,
    required UniversalAppBridge socialBridge,
    required JarvisBrainEngine brainEngine,
    required AutonomousWebLearner webLearner,
    AutonomousSkillBrain? skillBrain,
    required ConfirmationGate gate,
    required JarvisResponseEngine responseEngine,
    BrainReasoner? customReasoner,
  }) {
    final memoryStore = BrainMemoryStore();
    final toolRegistry = ToolRegistry.createDefault(
      phoneBrain: phoneBrain,
      socialBridge: socialBridge,
      brainEngine: brainEngine,
      memoryStore: memoryStore,
      webLearner: webLearner,
      skillBrain: skillBrain,
    );
    final planner = AgentPlanner(reasoner: customReasoner);
    final executor = AgentExecutor(
      tools: toolRegistry,
      memoryStore: memoryStore,
      gate: gate,
    );

    return JarvisCoreBrain._(
      brainEngine: brainEngine,
      memoryStore: memoryStore,
      toolRegistry: toolRegistry,
      planner: planner,
      executor: executor,
      gate: gate,
      responseEngine: responseEngine,
      socialBridge: socialBridge,
    );
  }

  Future<JarvisResponsePayload> handleUtterance(
    String utterance, {
    void Function(JarvisStatusCue cue)? onCueChanged,
  }) async {
    final startedMs = DateTime.now().millisecondsSinceEpoch;
    final clean = utterance.trim();
    if (clean.isEmpty) {
      return responseEngine.emptyTranscript(silent: true);
    }

    await memoryStore.appendTurn(role: 'user', content: clean, route: 'input');

    // 1. Confirmation gate resolution takes top priority when awaiting verbal approval.
    if (gate.hasPending) {
      final decision = gate.classifyReply(clean);
      if (decision == GateDecision.unclear) {
        return responseEngine.confirmationPrompt(actionLabel: gate.pending!.label);
      }
      final pending = gate.takePending()!;
      final ctx = (await memoryStore.loadWorkingContext()).copyWith(clearPending: true);
      await memoryStore.saveWorkingContext(ctx);

      String text;
      JarvisResponseOutcome outcome;
      if (decision == GateDecision.confirm) {
        text = await pending.execute();
        outcome = JarvisResponseOutcome.executed;
      } else if (decision == GateDecision.skip) {
        text = 'Skipped \${pending.label}.';
        outcome = JarvisResponseOutcome.skipped;
      } else {
        text = 'Cancelled \${pending.label}.';
        outcome = JarvisResponseOutcome.cancelled;
      }

      await memoryStore.appendTurn(role: 'assistant', content: text, route: 'gate');
      return responseEngine.buildReply(
        text: text,
        route: 'gate',
        outcome: outcome,
        latencyMs: DateTime.now().millisecondsSinceEpoch - startedMs,
      );
    }

    // 2. OBSERVE: build compact context window (turns + screen nodes + unread + KB + lessons).
    onCueChanged?.call(JarvisStatusCue.runningLocally);
    List<String> screenNodes = const <String>[];
    try {
      final rawNodes = await socialBridge.dumpUiNodes();
      screenNodes = rawNodes
          .map((n) => (n['text'] as String? ?? '').trim())
          .where((t) => t.isNotEmpty)
          .take(20)
          .toList();
    } catch (_) {
      // Accessibility may be disabled; planner proceeds gracefully.
    }

    final context = await memoryStore.buildContextWindow(
      utterance: clean,
      activeScreenNodes: screenNodes,
    );

    // 3. THINK: plan typed tool calls with working_context follow-up support.
    final plan = await planner.buildPlan(utterance: clean, context: context);
    if (plan.isEmpty) {
      final fallback = await toolRegistry.invoke(
        ToolCall(name: 'web_learn', args: <String, dynamic>{'query': clean}),
      );
      await memoryStore.appendTurn(
        role: 'assistant',
        content: fallback.summary,
        route: fallback.ok ? 'tier3_web' : 'tier3_offline',
      );
      return responseEngine.buildReply(
        text: fallback.summary,
        route: fallback.ok ? 'tier3_web' : 'tier3_offline',
        outcome: fallback.ok
            ? JarvisResponseOutcome.answered
            : JarvisResponseOutcome.queuedOffline,
        latencyMs: DateTime.now().millisecondsSinceEpoch - startedMs,
      );
    }

    // 4. ACT & VERIFY: execute plan through closed loop with self-correction.
    final turnResult = await executor.executePlan(
      plan: plan,
      currentContext: context.workingContext,
    );

    final elapsedMs = DateTime.now().millisecondsSinceEpoch - startedMs;
    await memoryStore.appendTurn(
      role: 'assistant',
      content: turnResult.spokenReply,
      route: turnResult.route,
    );

    if (turnResult.pausedForConfirmation) {
      return responseEngine.confirmationPrompt(
        actionLabel: turnResult.confirmationLabel ?? 'action',
        latencyMs: elapsedMs,
      );
    }

    final spoken = turnResult.executedActions.length > 1 && turnResult.verifiedFailures.isEmpty
        ? responseEngine.summarizeMultiSteps(turnResult.spokenReply.split(RegExp(r'(?<=[.!?])\\s+')))
        : turnResult.spokenReply;

    return responseEngine.buildReply(
      text: spoken,
      route: turnResult.route,
      outcome: turnResult.verifiedFailures.isEmpty
          ? JarvisResponseOutcome.executed
          : JarvisResponseOutcome.error,
      latencyMs: elapsedMs,
    );
  }
}`,
  },
];
