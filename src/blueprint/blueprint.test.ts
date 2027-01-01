import test from 'node:test';
import assert from 'node:assert/strict';
import { ALL_BLUEPRINT_FILES } from './index';

const REQUIRED_PATHS = [
  'pubspec.yaml',
  'assets/models/README.txt',
  '.github/workflows/build-apk.yml',
  'lib/voice/model_asset_helper.dart',
  'lib/voice/sherpa_voice_isolate.dart',
  'lib/voice/sherpa_jarvis_controller.dart',
  'lib/response/jarvis_response_engine.dart',
  'lib/response/tts_playback_queue.dart',
  'lib/brain/jarvis_database.dart',
  'lib/brain/jarvis_brain_context.dart',
  'lib/brain/phone_playbook.dart',
  'lib/brain/jarvis_brain_engine.dart',
  'lib/brain/jarvis_mind.dart',
  'lib/brain/self_healer.dart',
  'lib/brain/brain_memory_store.dart',
  'lib/brain/tool_registry.dart',
  'lib/brain/agent_planner.dart',
  'lib/brain/agent_executor.dart',
  'lib/brain/jarvis_core_brain.dart',
  'lib/brain/gemini_web_brain.dart',
  'lib/brain/gemini_live_bridge.dart',
  'lib/brain/live_command_interceptor.dart',
  'lib/brain/answer_extractor.dart',
  'lib/brain/autonomous_skill_brain.dart',
  'lib/brain/autonomous_web_learner.dart',
  'lib/brain/brain_scheduler.dart',
  'lib/skydive/skydive_controller.dart',
  'lib/social/universal_app_bridge.dart',
  'lib/services/confirmation_gate.dart',
  'lib/services/permissions_service.dart',
  'lib/phone/phone_brain.dart',
  'lib/router/multi_command_executor.dart',
  'lib/router/hybrid_command_router.dart',
  'lib/router/social_brain_router.dart',
  'lib/ui/jarvis_orb_screen.dart',
  'lib/main.dart',
  'android/app/src/main/AndroidManifest.xml',
  'android/app/src/main/res/xml/accessibility_service_config.xml',
  'android/app/src/main/kotlin/com/jarvis/app/MainActivity.kt',
  'android/app/src/main/kotlin/com/jarvis/app/JarvisAccessibilityService.kt',
  'android/app/src/main/kotlin/com/jarvis/app/JarvisNotificationListener.kt',
  'android/app/src/main/kotlin/com/jarvis/app/SocialBridgePlugin.kt',
  'android/app/src/main/kotlin/com/jarvis/app/SkydiveScreenService.kt',
  'android/app/src/main/kotlin/com/jarvis/app/SkydiveOverlayService.kt',
  'SETUP_AND_CLOUD_APPENDIX.md',
];

const REQUIRED_LOGS = [
  'MISSING_MODELS',
  'MIC_RMS',
  'WAKE_HIT',
  'VAD_START',
  'VAD_END',
  'LOCAL_TRANSCRIPT',
  'ROUTE',
  'ACTION_EXECUTED',
  'MULTI_CMD_STEPS',
  'MULTI_CMD_RUN',
  'MULTI_CMD_PAUSED',
  'MULTI_CMD_DONE',
  'TTS_QUEUE_START',
  'TTS_CHUNK_PLAY',
  'TTS_DONE',
  'RESPONSE_SENT',
  'BG_LEARN_START',
  'BG_LEARN_DONE',
  'BG_LEARN_ERR',
  'QA_EXTRACT_HIT',
  'QA_EXTRACT_FALLBACK',
  'QA_CACHE_REFRESH',
  'QA_BIO_HOP',
  'GEMINI_ERR',
  'GEMINI_FAIL',
  'GEMINI_ONLINE',
  'LIVE_SETUP_OK',
  'LIVE_TOOL_CALL',
  'LIVE_TOOL_RESULT',
  'LIVE_TOOL_ERR',
  'LIVE_FALLBACK_OFFLINE',
  'MEM_SAVE',
  'MEM_DELETE',
  'PLAYBOOK_SEEDED',
  'PHONE_SKILL_SAVED',
  'PHONE_ACTION',
  'MIND_THOUGHT',
  'MIND_PROACTIVE',
  'SELF_HEAL_TRY',
  'SELF_HEAL_OK',
  'SELF_HEAL_FAIL',
  'SELF_HEAL_LEARNED',
  'SKYDIVE_STARTED',
  'SKYDIVE_STOPPED',
  'SKYDIVE_FRAME_SENT',
  'SKYDIVE_HIGHLIGHT',
  'SKYDIVE_COLOR',
  'SKYDIVE_STOP_HUD',
];

test('all required Phase 1-7 files are present with zero TODO stubs', () => {
  const paths = new Set(ALL_BLUEPRINT_FILES.map((f) => f.path));
  for (const required of REQUIRED_PATHS) {
    assert.ok(paths.has(required), `Missing required blueprint file: ${required}`);
  }
  for (const file of ALL_BLUEPRINT_FILES) {
    assert.equal(/\/\/\s*TODO|FIXME|PLACEHOLDER/i.test(file.content), false, `Found TODO/stub in ${file.path}`);
    assert.ok(file.content.trim().length > 100, `File too short: ${file.path}`);
  }
});

test('all required logs, channels, and databases appear in blueprint code', () => {
  const combined = ALL_BLUEPRINT_FILES.map((f) => f.content).join('\n');
  for (const tag of REQUIRED_LOGS) {
    assert.ok(combined.includes(tag), `Missing log tag: ${tag}`);
  }
  assert.ok(combined.includes('sherpa_onnx: ^2.0.4'));
  assert.ok(combined.includes('com.jarvis.app/system'));
  assert.ok(combined.includes('com.jarvis.app/social'));
  assert.ok(combined.includes('com.jarvis.app/notifications'));
  assert.ok(combined.includes('jarvis_brain.db'));
  assert.ok(combined.includes('jarvis_autonomous_brain.db'));
  assert.ok(combined.includes("'get_date'"));
  assert.ok(combined.includes("'spotify': 'com.spotify.music'"));
  assert.ok(combined.includes("'calculator': 'com.google.android.calculator'"));
  assert.ok(combined.includes('AndroidAudioSource.voiceRecognition'));
  assert.ok(combined.includes('muteVolume()'));
  assert.ok(combined.includes('_extractActionableSteps'));
  assert.ok(combined.includes('android.permission.ACCESS_NETWORK_STATE'));
  assert.ok(combined.includes('getPendingCuriosity'));
  assert.ok(combined.includes('markCuriosityDone'));
  assert.ok(combined.includes('queueCuriosity'));
  assert.ok(combined.includes('html.duckduckgo.com'));
  assert.ok(combined.includes('direct_answer'));
  assert.ok(combined.includes('saveKnowledgeWithDetail'));
  assert.ok(combined.includes('deleteKnowledgeByTopic'));
  assert.ok(combined.includes('resolveOrLearn'));
  assert.ok(combined.includes('wikidata.org'));
  assert.ok(combined.includes('wikidata_p6'));
  assert.ok(combined.includes('P580'));
  assert.ok(combined.includes('withBio'));
  assert.ok(combined.includes('gemini-2.5-flash'));
  assert.ok(combined.includes('google_search'));
  assert.ok(combined.includes('gemini:google_search'));
  assert.ok(combined.includes("String.fromEnvironment('GEMINI_API_KEY')"));
  assert.ok(combined.includes('flutter_secure_storage'));
  assert.ok(combined.includes('class GeminiKeyStore'));
  assert.ok(combined.includes('encryptedSharedPreferences: true'));
  assert.ok(combined.includes('Icons.key_rounded'));
  assert.ok(combined.includes("tooltip: 'Gemini API key'"));
  assert.ok(combined.includes('onPressed: _openGeminiKeySheet'));
  assert.ok(combined.includes('obscureText: true'));
  assert.ok(combined.includes('GEMINI_KEY_SAVED'));
  assert.ok(combined.includes('GEMINI_KEY_CLEARED'));
  assert.ok(combined.includes('GEMINI_KEY_LOADED'));
  assert.ok(combined.includes('GEMINI_KEY_MISSING'));
  assert.ok(combined.includes('GEMINI_OK'));
  assert.ok(combined.includes('deleteKnowledge'));
  assert.ok(combined.includes('clearStaleWikiDefinitions'));
  assert.ok(combined.includes('QA_CACHE_PURGE'));
  assert.ok(combined.includes('if (oldVersion < 2)'));
  assert.ok(combined.includes('if (oldVersion < 3)'));
  assert.ok(combined.includes('onOpen: (db) async'));
  assert.ok(combined.includes('ROUTE: LOCAL_KB'));
  assert.ok(combined.includes('ROUTE: GEMINI_ONLINE'));
  assert.ok(combined.includes('ROUTE: WEB_FALLBACK'));
  assert.ok(combined.includes('ROUTE: OFFLINE_QUEUED'));
  assert.ok(combined.includes('flutter_pcm_sound'));
  assert.ok(combined.includes('BidiGenerateContent'));
  assert.ok(combined.includes('execute_phone_command'));
  assert.ok(combined.includes('hybridRouter.route(cmd)'));
  assert.ok(combined.includes('Future<StepRouteOutput> route(String rawCommand)'));
  assert.ok(combined.includes('FlutterPcmSound.feed'));
  assert.ok(combined.includes("'toolResponse'"));
  assert.ok(combined.includes("'functionResponses'"));
  assert.ok(combined.includes('version: 4'));
  assert.ok(combined.includes('if (oldVersion < 4)'));
  assert.ok(combined.includes('phone_skills'));
  assert.ok(combined.includes('savePhoneSkill('));
  assert.ok(combined.includes('findPhoneSkill('));
  assert.ok(combined.includes('getAllPhoneSkills('));
  assert.ok(combined.includes('incrementPhoneSkillSuccess('));
  assert.ok(combined.includes('getScreenSnapshot'));
  assert.ok(combined.includes('tapText'));
  assert.ok(combined.includes('performGlobal'));
  assert.ok(combined.includes('openSystemSetting'));
  assert.ok(combined.includes('ACTION_WIFI_SETTINGS'));
  assert.ok(combined.includes('ACTION_INTERNET_CONNECTIVITY'));
  assert.ok(combined.includes('ACTION_BLUETOOTH_SETTINGS'));
  assert.ok(combined.includes('ACTION_DATA_ROAMING_SETTINGS'));
  assert.ok(combined.includes('ACTION_NETWORK_OPERATOR_SETTINGS'));
  assert.ok(combined.includes('ACTION_WIRELESS_SETTINGS'));
  assert.ok(combined.includes('ACTION_AIRPLANE_MODE_SETTINGS'));
  assert.ok(combined.includes('ACTION_DISPLAY_SETTINGS'));
  assert.ok(combined.includes('ACTION_SOUND_SETTINGS'));
  assert.ok(combined.includes('ACTION_ZEN_MODE_PRIORITY_SETTINGS'));
  assert.ok(combined.includes('ACTION_BATTERY_SAVER_SETTINGS'));
  assert.ok(combined.includes('ACTION_INTERNAL_STORAGE_SETTINGS'));
  assert.ok(combined.includes('ACTION_APPLICATION_SETTINGS'));
  assert.ok(combined.includes('ACTION_PRIVACY_SETTINGS'));
  assert.ok(combined.includes('ACTION_ACCESSIBILITY_SETTINGS'));
  assert.ok(combined.includes('ACTION_LOCATION_SOURCE_SETTINGS'));
  assert.ok(combined.includes('ACTION_SECURITY_SETTINGS'));
  assert.ok(combined.includes('ACTION_DATE_SETTINGS'));
  assert.ok(combined.includes('ACTION_LOCALE_SETTINGS'));
  assert.ok(combined.includes('ACTION_APPLICATION_DEVELOPMENT_SETTINGS'));
  assert.ok(combined.includes('ACTION_ALL_APPS_NOTIFICATION_SETTINGS'));
  assert.ok(combined.includes('ACTION_DEVICE_INFO_SETTINGS'));
  assert.ok(combined.includes('<queries>'));
  assert.ok(combined.includes('openAnyApp('));
  assert.ok(combined.includes('listInstalledApps('));
  assert.ok(combined.includes('openAnySetting('));
  assert.ok(combined.includes('autoToggleSetting('));
  assert.ok(combined.includes('requestAbortToggle('));
  assert.ok(combined.includes("'open_any_app'"));
  assert.ok(combined.includes("'open_any_setting'"));
  assert.ok(combined.includes('LIVE_SETUP_SENT'));
  assert.ok(combined.includes('LIVE_SETUP_COMPLETE'));
  assert.ok(combined.includes('LIVE_TOOL_MISSED'));
  assert.ok(combined.includes('DUAL_ROUTE: LOCAL_INTERCEPT'));
  assert.ok(combined.includes('SMART_ROUTE: LOCAL_TASK'));
  assert.ok(combined.includes('SMART_ROUTE: GEMINI_LIVE_INFO'));
  assert.ok(combined.includes('classifyAndRoute('));
  assert.ok(combined.includes('class PermissionsService'));
  assert.ok(combined.includes('BLUETOOTH_CONNECT'));
  assert.ok(combined.includes('FOREGROUND_SERVICE_MICROPHONE'));
  assert.ok(combined.includes('SYSTEM_ALERT_WINDOW'));
  assert.ok(combined.includes('WRITE_SETTINGS'));
  assert.ok(combined.includes('CALL_PHONE'));
  assert.ok(combined.includes('READ_CONTACTS'));
  assert.ok(combined.includes('ACTION_MANAGE_WRITE_SETTINGS'));
  assert.ok(combined.includes('ACTION_MANAGE_OVERLAY_PERMISSION'));
  assert.ok(combined.includes('ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS'));
  assert.ok(combined.includes('getSpecialPermissionStatus'));
  assert.ok(combined.includes("'LIVE' : 'LOCAL'"));
  assert.ok(combined.includes('class LiveCommandInterceptor'));
  assert.ok(combined.includes('bool isCommand('));
  assert.ok(combined.includes('_suppressCurrentGeminiTurn'));
  assert.ok(combined.includes('speakExternalConfirmation('));
  assert.ok(combined.includes("'clientContent'"));
  assert.ok(combined.includes('YOU DO HAVE DIRECT ACCESS to open apps'));
  assert.ok(combined.includes('_setupComplete'));
  assert.ok(combined.includes('_looksLikeUnambiguousPhoneCommand'));
  assert.ok(combined.includes("'inspect_screen'"));
  assert.ok(combined.includes("'run_phone_action'"));
  assert.ok(combined.includes("'learn_phone_skill'"));
  assert.ok(combined.includes('class PhonePlaybook'));
  assert.ok(combined.includes('user_memory'));
  assert.ok(combined.includes('conversation_log'));
  assert.ok(combined.includes('saveMemory('));
  assert.ok(combined.includes('searchMemories('));
  assert.ok(combined.includes('getAllUserMemories('));
  assert.ok(combined.includes('deleteMemory('));
  assert.ok(combined.includes('logTurn('));
  assert.ok(combined.includes('getRecentTurns('));
  assert.ok(combined.includes('buildSystemPrompt('));
  assert.ok(combined.includes('parseOfflineIntent('));
  assert.ok(combined.includes('tryHandleOfflineMemory('));
  assert.ok(combined.includes("'save_memory'"));
  assert.ok(combined.includes("'recall_memory'"));
  const mainActivity = ALL_BLUEPRINT_FILES.find((f) => f.path === 'android/app/src/main/kotlin/com/jarvis/app/MainActivity.kt')!;
  assert.ok(mainActivity.content.includes(String.raw`Regex("^(the|my)\\s+")`));
  assert.ok(mainActivity.content.includes('extractInitials('));
  assert.ok(mainActivity.content.includes('orderedAbbreviationScore('));
  assert.ok(mainActivity.content.includes('(?<=[a-z0-9])(?=[A-Z])'));
  assert.ok(mainActivity.content.includes('resolveActivity(pm) != null'));
  assert.ok(mainActivity.content.includes('isAccessibilityEnabled('));
  assert.ok(mainActivity.content.includes('openAccessibilitySettings('));
  const a11ySvc = ALL_BLUEPRINT_FILES.find((f) => f.path === 'android/app/src/main/kotlin/com/jarvis/app/JarvisAccessibilityService.kt')!;
  assert.ok(a11ySvc.content.includes('.put("checked", node.isChecked)'));
  assert.ok(a11ySvc.content.includes('.put("checkable", node.isCheckable)'));
  assert.ok(a11ySvc.content.includes('submitEditable('));
  assert.ok(a11ySvc.content.includes('openAppViaDrawer('));
  assert.ok(combined.includes('Icons.accessibility_new_rounded'));
  assert.ok(combined.includes('WidgetsBindingObserver'));
  assert.ok(combined.includes('submitInput('));
  assert.ok(combined.includes('class JarvisMind'));
  assert.ok(combined.includes('class SelfHealer'));
  assert.ok(combined.includes('proactiveCooldown = const Duration(minutes: 15)'));
  assert.ok(combined.includes('What time should I set the alarm for?'));
  assert.ok(combined.includes('Who do you want to message, and what should I say?'));
  assert.ok(combined.includes('Which app or setting did you mean?'));
  assert.ok(combined.includes('getBatteryStatus'));
  assert.ok(combined.includes('AlarmClock.ACTION_SET_ALARM'));
  assert.ok(combined.includes('Thinking...'));
  assert.ok(combined.includes('speakProactive('));
  assert.ok(combined.includes('stopSpeaking('));
  assert.ok(combined.includes('onItemLearned'));
  assert.ok(combined.includes('interruptCurrentTurn('));
  assert.ok(combined.includes('healRouteExecution('));

  // JARVIS Skydive real-time screen control assertions
  const manifest = ALL_BLUEPRINT_FILES.find((f) => f.path === 'android/app/src/main/AndroidManifest.xml')!;
  assert.ok(manifest.content.includes('android.permission.FOREGROUND_SERVICE_MEDIA_PROJECTION'));
  assert.ok(manifest.content.includes('android:foregroundServiceType="mediaProjection"'));

  const liveBridge = ALL_BLUEPRINT_FILES.find((f) => f.path === 'lib/brain/gemini_live_bridge.dart')!;
  assert.ok(liveBridge.content.includes("'tap_point'"));
  assert.ok(liveBridge.content.includes("'type_text'"));
  assert.ok(liveBridge.content.includes("'scroll_screen'"));
  assert.ok(liveBridge.content.includes("'highlight_element'"));
  assert.ok(liveBridge.content.includes("'clear_annotations'"));
  assert.ok(liveBridge.content.includes("'mediaChunks'"));
  assert.ok(liveBridge.content.includes('PAUSE BEFORE RISKY ACTIONS'));

  assert.ok(a11ySvc.content.includes('tapNormalized('));
  assert.ok(a11ySvc.content.includes('"left"'));
  assert.ok(a11ySvc.content.includes('"right"'));
  assert.ok(mainActivity.content.includes('com.jarvis.app/skydive'));
  assert.ok(mainActivity.content.includes('createScreenCaptureIntent()'));

  const skydiveScreen = ALL_BLUEPRINT_FILES.find((f) => f.path === 'android/app/src/main/kotlin/com/jarvis/app/SkydiveScreenService.kt')!;
  assert.ok(skydiveScreen.content.includes('MediaProjection'));
  assert.ok(skydiveScreen.content.includes('VirtualDisplay'));
  assert.ok(skydiveScreen.content.includes('ImageReader'));
  assert.ok(skydiveScreen.content.includes('TARGET_WIDTH_PX = 720'));
  assert.ok(skydiveScreen.content.includes('JPEG_QUALITY = 60'));

  const skydiveOverlay = ALL_BLUEPRINT_FILES.find((f) => f.path === 'android/app/src/main/kotlin/com/jarvis/app/SkydiveOverlayService.kt')!;
  assert.ok(skydiveOverlay.content.includes('FLAG_NOT_TOUCHABLE'));
  assert.ok(skydiveOverlay.content.includes('SKYDIVE LIVE'));
  assert.ok(skydiveOverlay.content.includes('STOP'));

  const skydiveController = ALL_BLUEPRINT_FILES.find((f) => f.path === 'lib/skydive/skydive_controller.dart')!;
  assert.ok(skydiveController.content.includes('class SkydiveController'));
  assert.ok(skydiveController.content.includes('drawHighlight('));
  assert.ok(skydiveController.content.includes('clearHighlights('));
  assert.ok(skydiveController.content.includes('cycleOverlayColor('));

  const ciWorkflow = ALL_BLUEPRINT_FILES.find((f) => f.path === '.github/workflows/build-apk.yml')!;
  assert.ok(ciWorkflow.content.includes('silero_vad.onnx'));
  assert.ok(ciWorkflow.content.includes('sherpa-onnx-kws-zipformer'));
  assert.ok(ciWorkflow.content.includes('sherpa-onnx-whisper-tiny.en'));
  assert.ok(ciWorkflow.content.includes('vits-piper-en_US-lessac-medium'));
  assert.ok(ciWorkflow.content.includes('flutter analyze lib --no-fatal-infos --no-fatal-warnings'));
});

test('all Dart and Kotlin files preserve regex escapes and pass compile-safety invariants', () => {
  const dartFiles = ALL_BLUEPRINT_FILES.filter((f) => f.path.endsWith('.dart'));
  assert.ok(dartFiles.length >= 30);

  for (const file of dartFiles) {
    // No ASCII control characters (e.g. unescaped \b -> \x08 or \f -> \x0c inside JS template literals)
    assert.equal(
      /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(file.content),
      false,
      `Found control character (likely corrupted escape) in ${file.path}`,
    );
    // No broken unescaped single-quote inside raw regex literal
    assert.equal(
      file.content.includes("'([^']*)'')"),
      false,
      `Found broken single-quote RegExp literal in ${file.path}`,
    );
    // No unescaped whitespace/digit/boundary tokens in raw regexes
    assert.equal(
      file.content.includes("RegExp(r's+')") ||
        file.content.includes("RegExp(r'[^a-z0-9s]')") ||
        file.content.includes("RegExp(r'[^a-zs]')") ||
        file.content.includes("RegExp(r'(?<=[.!?])s+')") ||
        file.content.includes("RegExp(r'(?<=[,;:])s+')") ||
        file.content.includes('[sS]*?</script>') ||
        file.content.includes('__Q(d+)__') ||
        file.content.includes('__JARVIS_Q(d+)__'),
      false,
      `Found corrupted regex escape sequence in ${file.path}`,
    );
    // No invalid enum/static accesses
    assert.equal(
      file.content.includes('JarvisResponseOutcome.success'),
      false,
      `Found non-existent JarvisResponseOutcome.success in ${file.path}`,
    );
    assert.equal(
      file.content.includes('JarvisResponseEngine.chunkForFastTts'),
      false,
      `Found invalid static call JarvisResponseEngine.chunkForFastTts in ${file.path}`,
    );
  }

  const checkedWithWhitespaceRegex = [
    'lib/brain/jarvis_database.dart',
    'lib/brain/jarvis_brain_context.dart',
    'lib/brain/phone_playbook.dart',
    'lib/brain/live_command_interceptor.dart',
    'lib/brain/gemini_web_brain.dart',
    'lib/brain/answer_extractor.dart',
    'lib/brain/autonomous_skill_brain.dart',
    'lib/brain/jarvis_mind.dart',
    'lib/brain/self_healer.dart',
    'lib/brain/brain_memory_store.dart',
    'lib/brain/agent_planner.dart',
    'lib/brain/jarvis_brain_engine.dart',
    'lib/brain/autonomous_web_learner.dart',
    'lib/services/confirmation_gate.dart',
    'lib/response/jarvis_response_engine.dart',
    'lib/router/hybrid_command_router.dart',
  ];
  for (const path of checkedWithWhitespaceRegex) {
    const file = ALL_BLUEPRINT_FILES.find((f) => f.path === path);
    assert.ok(file, `Missing file: ${path}`);
    assert.ok(file.content.includes(String.raw`RegExp(r'\s+')`), `Expected intact \\s+ in ${path}`);
  }

  const gemini = ALL_BLUEPRINT_FILES.find((f) => f.path === 'lib/brain/gemini_web_brain.dart')!;
  assert.ok(gemini.content.includes(String.raw`RegExp(r'\[\d+(?:,\s*\d+)*\]')`));
  assert.ok(gemini.content.includes(String.raw`RegExp(r'\[([^\]]+)\]\([^)]+\)')`));
  assert.ok(gemini.content.includes(String.raw`RegExp(r'\*{1,3}|_{1,3}|~{2}|\`+')`));

  const notifListener = ALL_BLUEPRINT_FILES.find(
    (f) => f.path === 'android/app/src/main/kotlin/com/jarvis/app/JarvisNotificationListener.kt',
  )!;
  assert.ok(notifListener.content.includes('Build.VERSION.SDK_INT >= Build.VERSION_CODES.O'));
  assert.ok(notifListener.content.includes('SimpleDateFormat'));

  // Validate build-apk.yml has no column-0 heredoc breaking YAML run: | block scalar
  const ci = ALL_BLUEPRINT_FILES.find((f) => f.path === '.github/workflows/build-apk.yml')!;
  assert.equal(/\nimport os\b/.test(ci.content), false, 'Unindented Python heredoc breaks YAML block scalar');
  assert.ok(ci.content.includes('textwrap.dedent') || ci.content.includes('python3 -c'));

  // Validate no nullable `as Type?` sits directly before `:` in a ternary expression
  for (const file of dartFiles) {
    assert.equal(
      /\bas\s+[A-Za-z0-9_<>,\s]+\?\s*(?:\r?\n\s*)?:/.test(file.content),
      false,
      `Found nullable cast before ternary colon in ${file.path}`,
    );
  }
  const phoneBrain = ALL_BLUEPRINT_FILES.find((f) => f.path === 'lib/phone/phone_brain.dart')!;
  assert.equal(phoneBrain.content.includes("const ToggleSettingResult(\n        success: false,\n        aborted: true,\n        message: 'Cancelled after tapping $matchedLabel.'"), false);

  const mainDart = ALL_BLUEPRINT_FILES.find((f) => f.path === 'lib/main.dart')!;
  assert.ok(mainDart.content.includes('_navigatorKey'));
  assert.ok(mainDart.content.includes('_runStartupPermissionOnboarding'));
  assert.ok(mainDart.content.includes('requestMicPermission: _permissionsService.requestMicrophonePermission'));

  const permSvc = ALL_BLUEPRINT_FILES.find((f) => f.path === 'lib/services/permissions_service.dart')!;
  assert.ok(permSvc.content.includes('_serialized<'));
  assert.ok(permSvc.content.includes('requestMicrophonePermission()'));
  assert.ok(permSvc.content.includes('showChecklistIfAnyMissing('));
});

