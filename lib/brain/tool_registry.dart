import '../phone/phone_brain.dart';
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
        summary: 'Unknown tool: ${call.name}.',
        error: 'tool_not_registered',
      );
    }
    try {
      return await spec.handler(call.args);
    } catch (err) {
      return ToolExecutionResult(
        ok: false,
        summary: 'Tool ${call.name} failed.',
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
          summary: ok ? 'Volume level $level.' : 'Volume change failed.',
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
          summary: ok ? 'Battery at $pct%.' : 'Could not read battery.',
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
          summary: 'It is $hour12:$minute $suffix.',
          data: <String, dynamic>{'iso': now.toIso8601String()},
        );
      },
    ));

    registry.register(ToolSpec(
      name: 'get_date',
      description: 'Read today\'s local weekday and calendar date.',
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
        final formatted = '$weekday, $month ${now.day}, ${now.year}';
        return ToolExecutionResult(
          ok: true,
          summary: 'Today is $formatted.',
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
          summary: ok ? '$action done.' : 'Accessibility action $action failed.',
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
            .replaceFirst(RegExp(r'^(?:the|my)\s+', caseSensitive: false), '')
            .replaceFirst(RegExp(r'\s+app$', caseSensitive: false), '')
            .trim();
        final key = cleaned.toLowerCase().replaceAll(RegExp(r'[^a-z0-9]'), '');
        final pkg = UniversalAppBridge.fuzzyAliases[cleaned.toLowerCase()] ??
            UniversalAppBridge.fuzzyAliases[key];
        final ok = pkg != null
            ? await socialBridge.openPackage(pkg)
            : await phoneBrain.openApp(cleaned);
        return ToolExecutionResult(
          ok: ok,
          summary: ok ? 'Opening $cleaned.' : 'Could not open $cleaned.',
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
          summary: ok ? '$pkg ready.' : '$pkg did not reach foreground.',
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
          summary: labels.isEmpty ? 'Screen empty or inaccessible.' : 'Read ${labels.length} screen items.',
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
          summary: ok ? 'Clicked "$text".' : 'Could not find "$text" on screen.',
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
          summary: ok ? 'Scrolling $direction.' : 'Scroll failed.',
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
            .map((m) => '${m.sender} on ${m.appName} says "${m.text}"')
            .join('. ');
        return ToolExecutionResult(
          ok: true,
          summary: '${unread.length} unread: $text.',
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
}