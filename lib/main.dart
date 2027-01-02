import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import 'brain/autonomous_skill_brain.dart';
import 'brain/autonomous_web_learner.dart';
import 'brain/brain_scheduler.dart';
import 'brain/gemini_live_bridge.dart';
import 'brain/gemini_web_brain.dart';
import 'brain/jarvis_brain_engine.dart';
import 'brain/jarvis_core_brain.dart';
import 'brain/jarvis_mind.dart';
import 'brain/phone_playbook.dart';
import 'brain/self_healer.dart';
import 'phone/phone_brain.dart';
import 'response/jarvis_response_engine.dart';
import 'router/hybrid_command_router.dart';
import 'services/confirmation_gate.dart';
import 'services/permissions_service.dart';
import 'skydive/skydive_controller.dart';
import 'social/universal_app_bridge.dart';
import 'ui/jarvis_orb_screen.dart';
import 'ui/setup_permissions_screen.dart';
import 'voice/sherpa_jarvis_controller.dart';

const String _geminiApiKey = String.fromEnvironment('GEMINI_API_KEY');

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  SystemChrome.setSystemUIOverlayStyle(
    const SystemUiOverlayStyle(
      statusBarColor: Color(0xFF131314),
      statusBarIconBrightness: Brightness.light,
      systemNavigationBarColor: Color(0xFF131314),
      systemNavigationBarIconBrightness: Brightness.light,
    ),
  );
  runApp(const JarvisApp());
}

class JarvisApp extends StatefulWidget {
  const JarvisApp({super.key});

  @override
  State<JarvisApp> createState() => _JarvisAppState();
}

class _JarvisAppState extends State<JarvisApp> with WidgetsBindingObserver {
  static const EventChannel _notifChannel =
      EventChannel('com.jarvis.app/notifications');

  final GlobalKey<NavigatorState> _navigatorKey = GlobalKey<NavigatorState>();

  late final JarvisBrainEngine _brain;
  late final JarvisResponseEngine _responseEngine;
  late final PhoneBrain _phoneBrain;
  late final PhonePlaybook _phonePlaybook;
  late final UniversalAppBridge _socialBridge;
  late final ConfirmationGate _gate;
  late final GeminiKeyStore _keyStore;
  late final GeminiWebBrain _geminiBrain;
  late final AutonomousSkillBrain _skillBrain;
  late final AutonomousWebLearner _webLearner;
  late final BrainScheduler _scheduler;
  late final SelfHealer _selfHealer;
  late final JarvisMind _mind;
  late final HybridCommandRouter _hybridRouter;
  late final JarvisCoreBrain _coreBrain;
  late final SherpaJarvisController _controller;
  late final GeminiLiveBridge _liveBridge;
  late final SkydiveController _skydive;
  late final PermissionsService _permissionsService;
  StreamSubscription<dynamic>? _notifSub;
  String _geminiKeySource = _geminiApiKey.trim().isNotEmpty ? 'build' : 'none';
  String _activeEngineMode = 'LIVE';
  bool _accessibilityEnabled = false;
  bool _backgroundActive = false;
  bool _floatingOrbActive = false;
  bool _didRunPermissionOnboarding = false;
  static const MethodChannel _systemChannel = MethodChannel('com.jarvis.app/system');

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _brain = JarvisBrainEngine();
    _responseEngine = JarvisResponseEngine(brain: _brain, enableHaptics: true);
    _phoneBrain = PhoneBrain();
    _phonePlaybook = const PhonePlaybook();
    _socialBridge = UniversalAppBridge();
    _gate = ConfirmationGate();
    _keyStore = GeminiKeyStore();
    _geminiBrain = GeminiWebBrain(apiKey: _geminiApiKey);
    _skillBrain = AutonomousSkillBrain(
      brain: _brain,
      geminiBrain: _geminiBrain,
    );
    _webLearner = AutonomousWebLearner(brain: _brain);

    _selfHealer = SelfHealer(
      phoneBrain: _phoneBrain,
      onThought: (thought) => _mind.recordThought(thought),
    );
    _mind = JarvisMind(
      phoneBrain: _phoneBrain,
      selfHealer: _selfHealer,
      onProactiveSpeak: (text) async {
        if (_liveBridge.isRunning) {
          _liveBridge.sendText('Briefly speak this to the user verbatim: $text');
          return;
        }
        await _controller.speakProactive(text);
      },
      onStopSpeech: () {
        _controller.stopSpeaking();
        if (_liveBridge.isRunning) {
          _liveBridge.interruptCurrentTurn();
        }
        if (_skydive.isActive) {
          unawaited(_skydive.stopSkydive(haltLiveTurn: false));
        }
      },
    );

    _scheduler = BrainScheduler(
      skillBrain: _skillBrain,
      onItemLearned: (topic, summary) => _mind.notifyCuriosityLearned(topic, summary),
    )..start();

    _hybridRouter = HybridCommandRouter(
      phoneBrain: _phoneBrain,
      brain: _brain,
      webLearner: _webLearner,
      skillBrain: _skillBrain,
      socialBridge: _socialBridge,
      gate: _gate,
      phonePlaybook: _phonePlaybook,
      selfHealer: _selfHealer,
      onHealingFollowup: (cmd, question, perm) => _mind.registerHealingFollowup(
        originalCommand: cmd,
        question: question,
        missingPermission: perm,
      ),
      onStartSkydive: () async {
        final started = await _skydive.startSkydive();
        return started
            ? 'Skydive is active. I can see your screen now.'
            : (_skydive.statusCaption.isNotEmpty
                ? _skydive.statusCaption
                : 'Could not start Skydive.');
      },
      onStopSkydive: () async {
        final wasActive = _skydive.isActive;
        await _skydive.stopSkydive(haltLiveTurn: true);
        return wasActive ? 'Skydive stopped.' : 'Stopped.';
      },
      onCycleSkydiveColor: (requestedColor) async {
        final label = await _skydive.cycleOverlayColor(requestedColor);
        return 'Overlay color switched to $label.';
      },
    );

    _coreBrain = JarvisCoreBrain.create(
      phoneBrain: _phoneBrain,
      socialBridge: _socialBridge,
      brainEngine: _brain,
      webLearner: _webLearner,
      skillBrain: _skillBrain,
      gate: _gate,
      responseEngine: _responseEngine,
    );

    _permissionsService = PermissionsService(phoneBrain: _phoneBrain);
    _controller = SherpaJarvisController(
      responseEngine: _responseEngine,
      onTranscript: _handleLocalFirstUtterance,
      requestMicPermission: _permissionsService.requestMicrophonePermission,
    );
    _mind.startHeartbeat();

    // 100% Gemini Live voice bridge: streams 16 kHz mic PCM directly to WebSocket,
    // plays 24 kHz PCM responses, and runs Android/Skydive tools with instant toolResponse.
    _liveBridge = GeminiLiveBridge(
      hybridRouter: _hybridRouter,
      phoneBrain: _phoneBrain,
      phonePlaybook: _phonePlaybook,
      gate: _gate,
      selfHealer: _selfHealer,
      apiKeyProvider: () => _geminiBrain.apiKey,
      onRmsChanged: _controller.setLiveRms,
      onFallbackToOffline: () {
        if (_skydive.isActive) {
          unawaited(_skydive.stopSkydive(haltLiveTurn: false));
        }
        _controller.syncFromLive(
          state: JarvisVoiceState.wakeIdle,
          statusLabel: _liveBridge.statusLabel,
          rms: 0.0,
        );
        if (mounted) setState(() {});
      },
    )..addListener(() {
        final mappedState = switch (_liveBridge.state) {
          GeminiLiveState.idle => JarvisVoiceState.wakeIdle,
          GeminiLiveState.connecting => JarvisVoiceState.localTranscribe,
          GeminiLiveState.listening => JarvisVoiceState.commandCapture,
          GeminiLiveState.speaking => JarvisVoiceState.speakingLocked,
          GeminiLiveState.error => JarvisVoiceState.wakeIdle,
        };
        _controller.syncFromLive(
          state: mappedState,
          statusLabel: _liveBridge.statusLabel,
          rms: _liveBridge.rms,
        );
        if (mounted) setState(() {});
      });

    _skydive = SkydiveController(
      phoneBrain: _phoneBrain,
      selfHealer: _selfHealer,
      ensureLiveSession: () async {
        if (_geminiBrain.apiKey.trim().isEmpty) return false;
        if (_liveBridge.isRunning) return true;
        await _controller.pauseForExternalLive();
        final ok = await _liveBridge.start();
        if (ok) {
          if (mounted) setState(() => _activeEngineMode = 'LIVE');
          return true;
        }
        await _controller.resumeFromExternalLive();
        return false;
      },
      onForwardScreenFrame: (base64Jpeg) async {
        _liveBridge.sendScreenFrameBase64(base64Jpeg);
      },
      onInstantStop: () {
        _mind.stopAll();
        if (_liveBridge.isRunning) {
          _liveBridge.interruptCurrentTurn();
        }
        if (mounted) setState(() {});
      },
      onSpeakStatus: (message) async {
        if (_liveBridge.isRunning) {
          _liveBridge.sendText('Briefly speak this to the user verbatim: $message');
        } else {
          await _controller.speakExternalConfirmation(message);
        }
      },
    )..addListener(() {
        if (mounted) setState(() {});
      });

    _liveBridge.onHighlightElement = (xNorm, yNorm, label) =>
        _skydive.drawHighlight(xNorm: xNorm, yNorm: yNorm, label: label);
    _liveBridge.onClearAnnotations = _skydive.clearHighlights;
    _liveBridge.onSkydiveCaption = (caption) => unawaited(_skydive.updateCaption(caption));
    _liveBridge.onStopRequested = () => unawaited(_skydive.stopSkydive(haltLiveTurn: true));

    _notifSub = _notifChannel.receiveBroadcastStream().listen((dynamic event) {
      if (event is Map<dynamic, dynamic>) {
        unawaited(
          _brain.upsertSocialNotification(
            appName: event['app'] as String? ?? 'App',
            packageName: event['package'] as String? ?? '',
            sender: event['sender'] as String? ?? 'Unknown',
            text: event['text'] as String? ?? '',
            timestamp: event['timestamp'] as String? ?? DateTime.now().toIso8601String(),
          ),
        );
      }
    });

    unawaited(_phonePlaybook.seedDefaults());
    unawaited(_refreshAccessibilityStatus());
    unawaited(_loadSavedGeminiKey());
    _systemChannel.setMethodCallHandler((call) async {
      if (call.method == 'onBackgroundStateChanged') {
        final active = call.arguments == true;
        if (mounted && active != _backgroundActive) {
          setState(() => _backgroundActive = active);
        }
      } else if (call.method == 'onFloatingOrbStateChanged') {
        final active = call.arguments == true;
        if (mounted && active != _floatingOrbActive) {
          setState(() => _floatingOrbActive = active);
        }
      }
      return null;
    });
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!_didRunPermissionOnboarding && mounted) {
        _didRunPermissionOnboarding = true;
        unawaited(_runStartupPermissionOnboarding());
      }
    });
  }

  Future<void> _startLiveIfReady() async {
    if (!mounted || _liveBridge.isRunning) return;
    if (!_controller.isInitialized) {
      final ready = await _controller.initialize();
      if (!ready) return;
    }
    if (_geminiBrain.apiKey.trim().isEmpty) {
      _controller.setStatusLabel('Add Gemini API key to start');
      return;
    }
    await _controller.pauseForExternalLive();
    final ok = await _liveBridge.start();
    if (mounted) {
      setState(() => _activeEngineMode = 'LIVE');
    }
    if (!ok) {
      _controller.setStatusLabel(_liveBridge.statusLabel);
    }
  }

  Future<void> _runStartupPermissionOnboarding() async {
    // Allow Android Activity & Navigator to finish attaching before requesting permissions.
    await Future<void>.delayed(const Duration(milliseconds: 200));
    if (!mounted) return;

    await _permissionsService.requestAllStandardPermissions();
    if (!mounted) return;

    unawaited(_startLiveIfReady());

    final navContext = _navigatorKey.currentContext;
    if (navContext != null && navContext.mounted) {
      await _permissionsService.showChecklistIfAnyMissing(
        navContext,
        onPermissionsChanged: _onPermissionsUpdated,
      );
    }
  }

  Future<void> _onPermissionsUpdated() async {
    await _refreshAccessibilityStatus();
    await _startLiveIfReady();
  }

  /// Local-First Smart Router entry point with JarvisMind planning, self-questioning,
  /// self-healing execution, and kill switch. Commands execute locally; info/chat goes to Live.
  Future<JarvisResponsePayload> _handleLocalFirstUtterance(
    String transcript, {
    void Function(JarvisStatusCue cue)? onCueChanged,
  }) async {
    // 0. Ultra-fast Dispatchers.IO local command path (zero AI API round-trip) with haptic ack.
    final instant = await _phoneBrain.executeInstantCommand(transcript);
    if (instant['handled'] == true) {
      final msg = (instant['message'] ?? 'Done.').toString().trim();
      if (mounted) setState(() => _activeEngineMode = 'LOCAL');
      return JarvisResponsePayload(
        spokenText: msg,
        chunks: _responseEngine.chunkForFastTts(msg),
        statusLabel: 'Done instantly',
        route: 'instant_io_${instant['action'] ?? 'local'}',
        outcome: JarvisResponseOutcome.executed,
        triggerHaptic: true,
      );
    }

    _mind.setThinking(true, 'Evaluating: "$transcript"');
    final decision = await _mind.evaluateTurn(transcript);
    if (decision.handledDirectly) {
      _mind.setThinking(false);
      if (mounted) setState(() => _activeEngineMode = 'LOCAL');
      final spoken = decision.spokenResponse.trim();
      return JarvisResponsePayload(
        spokenText: spoken,
        chunks: spoken.isEmpty ? const <String>[] : _responseEngine.chunkForFastTts(spoken),
        statusLabel: decision.needsClarification
            ? 'Waiting for details'
            : (decision.isKillSwitch ? 'Stopped' : 'Done locally'),
        route: 'jarvis_mind',
        outcome: decision.needsClarification
            ? JarvisResponseOutcome.confirmationRequired
            : JarvisResponseOutcome.executed,
        isDestructiveConfirm: decision.needsClarification,
        triggerHaptic: true,
      );
    }

    final effectiveTranscript = decision.rewrittenCommand ?? transcript;
    final result = await _hybridRouter.classifyAndRoute(effectiveTranscript);
    if (result.target == SmartRouteTarget.localTask && result.localOutput != null) {
      _mind.setThinking(false);
      if (mounted) setState(() => _activeEngineMode = 'LOCAL');
      final spoken = result.localOutput!.spokenResponse.trim().isNotEmpty
          ? result.localOutput!.spokenResponse.trim()
          : 'Done.';
      return JarvisResponsePayload(
        spokenText: spoken,
        chunks: _responseEngine.chunkForFastTts(spoken),
        statusLabel: 'Done locally',
        route: result.localOutput!.tier,
        outcome: result.localOutput!.pausedForConfirmation
            ? JarvisResponseOutcome.confirmationRequired
            : JarvisResponseOutcome.executed,
        isDestructiveConfirm: result.localOutput!.pausedForConfirmation,
        triggerHaptic: true,
      );
    }

    // Information / open conversation: switch to Gemini Live if online & key configured.
    if (_geminiBrain.apiKey.trim().isNotEmpty) {
      _mind.setThinking(false);
      if (mounted) setState(() => _activeEngineMode = 'LIVE');
      var liveReady = _liveBridge.isRunning;
      if (!liveReady) {
        await _controller.pauseForExternalLive();
        liveReady = await _liveBridge.start();
        if (!liveReady) {
          await _controller.resumeFromExternalLive();
        }
      }
      if (liveReady) {
        _liveBridge.sendText(effectiveTranscript);
        return const JarvisResponsePayload(
          spokenText: '',
          chunks: <String>[],
          statusLabel: 'Answering live...',
          route: 'gemini_live',
          outcome: JarvisResponseOutcome.answered,
        );
      }
    }

    // Offline fallback: local SQLite knowledge_base or curiosity_queue via JarvisCoreBrain.
    _mind.setThinking(false);
    if (mounted) setState(() => _activeEngineMode = 'LOCAL');
    return _coreBrain.handleUtterance(effectiveTranscript, onCueChanged: onCueChanged);
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    final isForeground = state == AppLifecycleState.resumed;
    _mind.setForeground(isForeground);
    if (isForeground) {
      unawaited(_refreshAccessibilityStatus());
      if (_didRunPermissionOnboarding && !_liveBridge.isRunning) {
        unawaited(_startLiveIfReady());
      }
    }
  }

  Future<void> _refreshAccessibilityStatus() async {
    final enabled = await _phoneBrain.isAccessibilityEnabled();
    final bg = await _phoneBrain.isBackgroundListeningActive();
    final orb = await _phoneBrain.isFloatingOrbActive();
    if (mounted) {
      setState(() {
        _accessibilityEnabled = enabled;
        _backgroundActive = bg;
        _floatingOrbActive = orb;
      });
    }
  }

  Future<void> _openAccessibilitySettings() async {
    await _phoneBrain.openAccessibilitySettings();
  }

  Future<void> _toggleBackgroundListening(bool enabled) async {
    await _phoneBrain.pulseHaptic();
    if (enabled) {
      final ok = await _phoneBrain.startBackgroundListening();
      if (mounted) setState(() => _backgroundActive = ok);
    } else {
      await _phoneBrain.stopBackgroundListening();
      if (mounted) setState(() => _backgroundActive = false);
    }
  }

  Future<void> _toggleFloatingOrb(bool enabled) async {
    await _phoneBrain.pulseHaptic();
    if (enabled) {
      final ok = await _phoneBrain.startFloatingOrb();
      if (mounted) setState(() => _floatingOrbActive = ok);
    } else {
      await _phoneBrain.stopFloatingOrb();
      if (mounted) setState(() => _floatingOrbActive = false);
    }
  }

  Future<void> _openPermissionsSheet(BuildContext sheetContext) async {
    final nav = _navigatorKey.currentState;
    if (nav == null) return;
    await nav.push<void>(
      MaterialPageRoute<void>(
        builder: (_) => SetupPermissionsScreen(
          permissionsService: _permissionsService,
          phoneBrain: _phoneBrain,
          backgroundActive: _backgroundActive,
          floatingOrbActive: _floatingOrbActive,
          onToggleBackground: _toggleBackgroundListening,
          onToggleFloatingOrb: _toggleFloatingOrb,
          onPermissionsChanged: _onPermissionsUpdated,
        ),
      ),
    );
    await _onPermissionsUpdated();
  }

  Future<void> _toggleLiveVoice() async {
    if (_liveBridge.isRunning) {
      if (_skydive.isActive) {
        await _skydive.stopSkydive(haltLiveTurn: false);
      }
      await _liveBridge.stop(
        notifyOfflineFallback: false,
        clearResumptionHandle: true,
        label: 'Live Voice paused',
      );
      if (mounted) setState(() => _activeEngineMode = 'LIVE');
      return;
    }
    await _startLiveIfReady();
  }

  Future<void> _toggleSkydive() async {
    await _skydive.toggleSkydive();
    if (mounted) setState(() {});
  }

  Future<void> _cycleSkydiveColor() async {
    await _skydive.cycleOverlayColor();
    if (mounted) setState(() {});
  }

  Future<void> _loadSavedGeminiKey() async {
    final saved = await _keyStore.loadKey();
    _geminiBrain.updateKey(saved);
    if (mounted) {
      setState(() => _geminiKeySource = _geminiBrain.keySource);
    }
    if (_didRunPermissionOnboarding && _geminiBrain.apiKey.trim().isNotEmpty) {
      unawaited(_startLiveIfReady());
    }
  }

  Future<void> _saveGeminiKey(String apiKey) async {
    await _keyStore.saveKey(apiKey);
    _geminiBrain.updateKey(apiKey);
    if (mounted) {
      setState(() => _geminiKeySource = _geminiBrain.keySource);
    }
    unawaited(_startLiveIfReady());
  }

  Future<void> _clearGeminiKey() async {
    await _keyStore.clearKey();
    _geminiBrain.updateKey(null);
    if (_skydive.isActive) {
      await _skydive.stopSkydive(haltLiveTurn: false);
    }
    if (_liveBridge.isRunning) {
      await _liveBridge.stop(
        notifyOfflineFallback: false,
        clearResumptionHandle: true,
        label: 'Add Gemini API key to start',
      );
    } else {
      _controller.setStatusLabel('Add Gemini API key to start');
    }
    if (mounted) {
      setState(() => _geminiKeySource = _geminiBrain.keySource);
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _notifSub?.cancel();
    _scheduler.stop();
    unawaited(_skydive.stopSkydive(haltLiveTurn: false));
    _skydive.dispose();
    _mind.dispose();
    _liveBridge.dispose();
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      navigatorKey: _navigatorKey,
      title: 'JARVIS',
      debugShowCheckedModeBanner: false,
      theme: ThemeData.dark().copyWith(
        scaffoldBackgroundColor: const Color(0xFF131314),
      ),
      home: JarvisOrbScreen(
        controller: _controller,
        mind: _mind,
        geminiKeySource: _geminiKeySource,
        engineMode: _activeEngineMode,
        liveActive: _liveBridge.isRunning,
        liveStatusLabel: _liveBridge.statusLabel,
        skydiveActive: _skydive.isActive,
        skydiveStatusLabel: _skydive.statusCaption,
        backgroundActive: _backgroundActive,
        floatingOrbActive: _floatingOrbActive,
        accessibilityEnabled: _accessibilityEnabled,
        onOpenAccessibilitySettings: _openAccessibilitySettings,
        onOpenPermissionsSheet: _openPermissionsSheet,
        onToggleBackground: () => _toggleBackgroundListening(!_backgroundActive),
        onToggleFloatingOrb: () => _toggleFloatingOrb(!_floatingOrbActive),
        onToggleLive: _toggleLiveVoice,
        onToggleSkydive: _toggleSkydive,
        onCycleSkydiveColor: _cycleSkydiveColor,
        onSaveGeminiKey: _saveGeminiKey,
        onClearGeminiKey: _clearGeminiKey,
      ),
    );
  }
}