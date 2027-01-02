import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math' as math;
import 'dart:typed_data';

import 'package:flutter/foundation.dart';
import 'package:flutter_pcm_sound/flutter_pcm_sound.dart';
import 'package:record/record.dart';

import '../phone/phone_brain.dart';
import '../router/hybrid_command_router.dart';
import '../services/confirmation_gate.dart';
import 'jarvis_brain_context.dart';
import 'jarvis_database.dart';
import 'live_command_interceptor.dart';
import 'phone_playbook.dart';
import 'self_healer.dart';

enum GeminiLiveState {
  idle,
  connecting,
  listening,
  speaking,
  error,
}

class GeminiLiveBridge extends ChangeNotifier {
  static const String _liveEndpointHost = 'generativelanguage.googleapis.com';
  static const String _liveEndpointPath =
      '/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';

  static const String openAnyAppToolName = 'open_any_app';
  static const String openAnySettingToolName = 'open_any_setting';
  static const String executePhoneCommandToolName = 'execute_phone_command';
  static const String saveMemoryToolName = 'save_memory';
  static const String recallMemoryToolName = 'recall_memory';
  static const String inspectScreenToolName = 'inspect_screen';
  static const String runPhoneActionToolName = 'run_phone_action';
  static const String learnPhoneSkillToolName = 'learn_phone_skill';
  static const String tapPointToolName = 'tap_point';
  static const String doubleTapToolName = 'double_tap';
  static const String longPressToolName = 'long_press';
  static const String dragOrSwipeToolName = 'drag_or_swipe';
  static const String typeTextToolName = 'type_text';
  static const String scrollScreenToolName = 'scroll_screen';
  static const String highlightElementToolName = 'highlight_element';
  static const String clearAnnotationsToolName = 'clear_annotations';
  static const int inputSampleRateHz = 16000;
  static const int outputSampleRateHz = 24000;

  static const String baseSystemInstructionText =
      'You are JARVIS, an autonomous Android AI assistant running natively on the user\'s phone. '
      'YOU DO HAVE DIRECT ACCESS to open apps, change settings, and control the device through your tools. '
      'NEVER say "I cannot directly open apps", "I do not have access to your device", or suggest opening a web browser. '
      'Whenever the user asks to open any app (such as YouTube, Instagram, WhatsApp, or Settings), '
      'toggle a setting, or perform a phone action, you MUST immediately call open_any_app, '
      'open_any_setting, or execute_phone_command BEFORE speaking. '
      'Whenever live Skydive screen frames are streaming, you can see the phone screen in real time: '
      'call tap_point(x_norm, y_norm), double_tap(x_norm, y_norm), long_press(x_norm, y_norm, duration_ms), '
      'drag_or_swipe(x1, y1, x2, y2, duration_ms), type_text(text, press_enter), '
      'and scroll_screen(direction) with up/down/left/right to operate any UI directly. '
      'When guiding or teaching the user where to tap without clicking for them, call highlight_element(x_norm, y_norm, label) '
      'and clear_annotations() when moving to a new step. '
      'Whenever a setting must be toggled inside the screen (such as Dark mode, Hotspot, '
      'Bluetooth, Wi-Fi, Do Not Disturb, Battery saver, or Location), automatically follow '
      'this loop: call open_any_setting(setting_name), call inspect_screen() to locate the '
      'matching switch or label, call run_phone_action(action="tap_text", target=<label>), '
      'and inspect once more to verify the state changed (max 8 steps). If the user says '
      '"stop" or "cancel", abort immediately. '
      'Once you solve a new multi-step workflow, call learn_phone_skill(intent_key, description, steps_json) '
      'so JARVIS can run it offline next time. '
      'PAUSE BEFORE RISKY ACTIONS: Always pause and ask the user for brief confirmation before sending '
      'messages, making phone calls, purchasing or paying, uninstalling, or permanently deleting files, '
      'and pass their yes/no reply to execute_phone_command or wait before tapping the final confirmation button. '
      'Whenever the user shares a lasting personal fact or asks you to remember something, '
      'call save_memory(key_topic, fact). Whenever they ask what you remember, call recall_memory(query) first. '
      'Keep spoken replies short and natural without markdown symbols or bullet lists.';

  final HybridCommandRouter hybridRouter;
  final PhoneBrain phoneBrain;
  final PhonePlaybook phonePlaybook;
  final ConfirmationGate gate;
  final SelfHealer? selfHealer;
  final JarvisBrainContext brainContext;
  final LiveCommandInterceptor interceptor;
  final String Function() apiKeyProvider;
  final String model;
  final String voiceName;
  final void Function()? onFallbackToOffline;
  final Future<void> Function(String spokenText)? onLocalSpeak;
  void Function(double rms)? onRmsChanged;
  Future<bool> Function(double xNorm, double yNorm, String label)? onHighlightElement;
  Future<void> Function()? onClearAnnotations;
  void Function(String caption)? onSkydiveCaption;
  void Function()? onStopRequested;

  final AudioRecorder _recorder = AudioRecorder();
  WebSocket? _socket;
  StreamSubscription<dynamic>? _socketSub;
  StreamSubscription<Uint8List>? _micSub;
  Completer<void>? _setupCompleter;
  Timer? _speakingResetTimer;
  Timer? _reconnectTimer;
  Future<void> _pcmFeedChain = Future<void>.value();

  static const int _speakerTailGuardMs = 250;
  static const int _maxReconnectAttempts = 4;

  GeminiLiveState _state = GeminiLiveState.idle;
  String _statusLabel = 'Live Voice ready';
  String _activeSystemInstruction = baseSystemInstructionText;
  String? _resumptionHandle;
  String _lastInputTranscript = '';
  String _lastOutputTranscript = '';
  String _pendingUserTurn = '';
  String _pendingAssistantTurn = '';
  double _rms = 0.0;
  bool _pcmInitialized = false;
  bool _running = false;
  bool _setupComplete = false;
  bool _reconnecting = false;
  bool _manualStop = false;
  bool _isSpeakingAudio = false;
  bool _toolCalledThisTurn = false;
  bool _suppressCurrentGeminiTurn = false;
  bool _localCommandDispatchedThisTurn = false;
  bool _stopping = false;
  bool _disposed = false;
  int _activeToolCalls = 0;
  int _toolGeneration = 0;
  int _queuedAudioEndMs = 0;
  int _reconnectAttempts = 0;
  int _screenFramesSent = 0;
  int _lastRmsNotifyMs = 0;

  GeminiLiveBridge({
    required this.hybridRouter,
    required this.apiKeyProvider,
    PhoneBrain? phoneBrain,
    PhonePlaybook? phonePlaybook,
    ConfirmationGate? gate,
    this.selfHealer,
    JarvisBrainContext? brainContext,
    LiveCommandInterceptor? interceptor,
    this.model = 'models/gemini-4-live',
    this.voiceName = 'Zephyr',
    this.onFallbackToOffline,
    this.onLocalSpeak,
    this.onRmsChanged,
    this.onHighlightElement,
    this.onClearAnnotations,
    this.onSkydiveCaption,
    this.onStopRequested,
  })  : phoneBrain = phoneBrain ?? PhoneBrain(),
        phonePlaybook = phonePlaybook ?? const PhonePlaybook(),
        gate = gate ?? hybridRouter.gate,
        brainContext = brainContext ?? const JarvisBrainContext(),
        interceptor = interceptor ?? LiveCommandInterceptor();

  /// Immediately mutes and flushes the current Gemini Live audio turn for the kill switch.
  void interruptCurrentTurn() {
    _suppressCurrentGeminiTurn = true;
    _toolGeneration++;
    _activeToolCalls = 0;
    selfHealer?.requestAbort();
    phoneBrain.requestAbortToggle();
    unawaited(phoneBrain.cancelGesturesAndHideCursor());
    unawaited(_resetPlaybackBuffer());
    if (_running && !_reconnecting) {
      _setState(GeminiLiveState.listening, 'Live Voice listening...');
    }
  }

  GeminiLiveState get state => _state;
  bool get isRunning => _running;
  bool get isReconnecting => _reconnecting;
  bool get isSpeakerBusy =>
      _isSpeakingAudio ||
      DateTime.now().millisecondsSinceEpoch < _queuedAudioEndMs + _speakerTailGuardMs;
  bool get isMicPaused => _activeToolCalls > 0 || isSpeakerBusy || _reconnecting;
  double get rms => _rms;
  String? get resumptionHandle => _resumptionHandle;
  String get statusLabel => _statusLabel;
  String get lastInputTranscript => _lastInputTranscript;
  String get lastOutputTranscript => _lastOutputTranscript;

  /// Builds the exact BidiGenerateContent setup payload with saved memory, recent turns,
  /// and sessionResumption handle injected. Omits thinkingConfig so toolCall fires reliably.
  Map<String, dynamic> buildSetupPayload({String? systemInstruction}) {
    final resolvedInstruction = (systemInstruction != null && systemInstruction.trim().isNotEmpty)
        ? systemInstruction.trim()
        : baseSystemInstructionText;
    final resumeHandle = _resumptionHandle;

    return <String, dynamic>{
      'setup': <String, dynamic>{
        'model': model,
        'generationConfig': <String, dynamic>{
          'responseModalities': const <String>['AUDIO'],
          'speechConfig': <String, dynamic>{
            'voiceConfig': <String, dynamic>{
              'prebuiltVoiceConfig': <String, dynamic>{
                'voiceName': voiceName,
              },
            },
          },
        },
        'sessionResumption': (resumeHandle != null && resumeHandle.isNotEmpty)
            ? <String, dynamic>{'handle': resumeHandle}
            : <String, dynamic>{},
        'systemInstruction': <String, dynamic>{
          'parts': <Map<String, String>>[
            <String, String>{'text': resolvedInstruction},
          ],
        },
        'tools': <Map<String, dynamic>>[
          <String, dynamic>{
            'functionDeclarations': <Map<String, dynamic>>[
              <String, dynamic>{
                'name': openAnyAppToolName,
                'description':
                    'Dynamically finds and launches ANY installed Android app using PackageManager '
                    'exact, partial, and fuzzy token matching (handles voice typos like "what\'s app" -> "WhatsApp").',
                'parameters': <String, dynamic>{
                  'type': 'OBJECT',
                  'properties': <String, dynamic>{
                    'app_name': <String, dynamic>{
                      'type': 'STRING',
                      'description': "Spoken app name or partial package name, e.g. 'Instagram', 'WhatsApp', 'Spotify'.",
                    },
                  },
                  'required': const <String>['app_name'],
                },
              },
              <String, dynamic>{
                'name': openAnySettingToolName,
                'description':
                    'Directly opens ANY Android system settings screen (Wi-Fi, Internet Panel, Bluetooth, '
                    'Hotspot, Mobile Data, Airplane Mode, Display/Dark Mode, Sound, Do Not Disturb, Battery Saver, '
                    'Storage, Apps, Privacy/Permissions, Accessibility, Location, Security, Date & Time, Language, '
                    'Developer Options, Notifications, About Phone, or general Settings) with OEM intent fallback.',
                'parameters': <String, dynamic>{
                  'type': 'OBJECT',
                  'properties': <String, dynamic>{
                    'setting_name': <String, dynamic>{
                      'type': 'STRING',
                      'description': "Setting to open, e.g. 'dark mode', 'hotspot', 'battery saver', 'developer options'.",
                    },
                  },
                  'required': const <String>['setting_name'],
                },
              },
              <String, dynamic>{
                'name': executePhoneCommandToolName,
                'description':
                    'Executes a local Android device task, app launch, system control, '
                    'time/battery query, or Accessibility UI action.',
                'parameters': <String, dynamic>{
                  'type': 'OBJECT',
                  'properties': <String, dynamic>{
                    'command': <String, dynamic>{
                      'type': 'STRING',
                      'description':
                          "Exact command to run, e.g. 'open instagram', "
                          "'turn on flashlight', 'battery level', 'what time is it'.",
                    },
                  },
                  'required': const <String>['command'],
                },
              },
              <String, dynamic>{
                'name': saveMemoryToolName,
                'description':
                    'Saves a durable personal fact, user preference, name, or note into '
                    'local SQLite user_memory for recall across future sessions and offline mode.',
                'parameters': <String, dynamic>{
                  'type': 'OBJECT',
                  'properties': <String, dynamic>{
                    'key_topic': <String, dynamic>{
                      'type': 'STRING',
                      'description':
                          "Short normalized topic key, e.g. 'user name', 'favorite coffee', 'birthday'.",
                    },
                    'fact': <String, dynamic>{
                      'type': 'STRING',
                      'description': 'The exact fact to remember clearly.',
                    },
                  },
                  'required': const <String>['key_topic', 'fact'],
                },
              },
              <String, dynamic>{
                'name': recallMemoryToolName,
                'description':
                    'Searches saved local SQLite user_memory facts about a topic, preference, '
                    'person, or past detail.',
                'parameters': <String, dynamic>{
                  'type': 'OBJECT',
                  'properties': <String, dynamic>{
                    'query': <String, dynamic>{
                      'type': 'STRING',
                      'description':
                          "Topic or keywords to look up, e.g. 'birthday', 'favorite app', 'wifi'.",
                    },
                  },
                  'required': const <String>['query'],
                },
              },
              <String, dynamic>{
                'name': inspectScreenToolName,
                'description':
                    'Reads the active Android window via AccessibilityService and returns a compact '
                    'JSON array (max 60 visible nodes) with text, desc, id, clickable, editable, '
                    'scrollable, and pkg so you can see the phone screen before acting.',
                'parameters': <String, dynamic>{
                  'type': 'OBJECT',
                  'properties': const <String, dynamic>{},
                },
              },
              <String, dynamic>{
                'name': runPhoneActionToolName,
                'description':
                    'Executes one atomic Android phone action and returns the result plus a '
                    'refreshed short screen summary. Prefer open_setting for system settings.',
                'parameters': <String, dynamic>{
                  'type': 'OBJECT',
                  'properties': <String, dynamic>{
                    'action': <String, dynamic>{
                      'type': 'STRING',
                      'description':
                          "One of: 'open_app', 'open_setting', 'tap_text', 'type_text', 'scroll', 'global'.",
                    },
                    'target': <String, dynamic>{
                      'type': 'STRING',
                      'description':
                          "Action argument, e.g. 'wifi', 'instagram', 'down', 'back', 'Send', or text to type.",
                    },
                  },
                  'required': const <String>['action', 'target'],
                },
              },
              <String, dynamic>{
                'name': learnPhoneSkillToolName,
                'description':
                    'Saves a newly discovered multi-step Android UI workflow into SQLite phone_skills '
                    'so future runs work offline with zero API calls.',
                'parameters': <String, dynamic>{
                  'type': 'OBJECT',
                  'properties': <String, dynamic>{
                    'intent_key': <String, dynamic>{
                      'type': 'STRING',
                      'description': "Short snake_case skill key, e.g. 'enable_dark_mode'.",
                    },
                    'description': <String, dynamic>{
                      'type': 'STRING',
                      'description': 'Plain-English description of what the skill accomplishes.',
                    },
                    'steps_json': <String, dynamic>{
                      'type': 'STRING',
                      'description':
                          'JSON array of step objects, e.g. [{"action":"open_setting","target":"display"},{"action":"tap_text","target":"Dark theme"}].',
                    },
                  },
                  'required': const <String>['intent_key', 'description', 'steps_json'],
                },
              },
              <String, dynamic>{
                'name': tapPointToolName,
                'description':
                    'Smoothly moves the visible virtual cursor to normalized coordinates (x_norm, y_norm from 0.0 to 1.0), '
                    'flashes a ripple, and dispatches a 50ms tap via AccessibilityService.dispatchGesture().',
                'parameters': <String, dynamic>{
                  'type': 'OBJECT',
                  'properties': <String, dynamic>{
                    'x_norm': <String, dynamic>{
                      'type': 'NUMBER',
                      'description': 'Horizontal normalized coordinate from 0.0 (left) to 1.0 (right).',
                    },
                    'y_norm': <String, dynamic>{
                      'type': 'NUMBER',
                      'description': 'Vertical normalized coordinate from 0.0 (top) to 1.0 (bottom).',
                    },
                  },
                  'required': const <String>['x_norm', 'y_norm'],
                },
              },
              <String, dynamic>{
                'name': doubleTapToolName,
                'description':
                    'Moves the visible virtual cursor to (x_norm, y_norm) and dispatches two 50ms taps 100ms apart.',
                'parameters': <String, dynamic>{
                  'type': 'OBJECT',
                  'properties': <String, dynamic>{
                    'x_norm': <String, dynamic>{
                      'type': 'NUMBER',
                      'description': 'Horizontal normalized coordinate from 0.0 (left) to 1.0 (right).',
                    },
                    'y_norm': <String, dynamic>{
                      'type': 'NUMBER',
                      'description': 'Vertical normalized coordinate from 0.0 (top) to 1.0 (bottom).',
                    },
                  },
                  'required': const <String>['x_norm', 'y_norm'],
                },
              },
              <String, dynamic>{
                'name': longPressToolName,
                'description':
                    'Moves the visible virtual cursor to (x_norm, y_norm) and dispatches a press (default 600ms).',
                'parameters': <String, dynamic>{
                  'type': 'OBJECT',
                  'properties': <String, dynamic>{
                    'x_norm': <String, dynamic>{
                      'type': 'NUMBER',
                      'description': 'Horizontal normalized coordinate from 0.0 (left) to 1.0 (right).',
                    },
                    'y_norm': <String, dynamic>{
                      'type': 'NUMBER',
                      'description': 'Vertical normalized coordinate from 0.0 (top) to 1.0 (bottom).',
                    },
                    'duration_ms': <String, dynamic>{
                      'type': 'INTEGER',
                      'description': 'Press duration in milliseconds (default 600).',
                    },
                  },
                  'required': const <String>['x_norm', 'y_norm'],
                },
              },
              <String, dynamic>{
                'name': dragOrSwipeToolName,
                'description':
                    'Moves the visible virtual cursor along a smooth path from (x1, y1) to (x2, y2) '
                    'while dispatching a drag/swipe gesture.',
                'parameters': <String, dynamic>{
                  'type': 'OBJECT',
                  'properties': <String, dynamic>{
                    'x1': <String, dynamic>{
                      'type': 'NUMBER',
                      'description': 'Start horizontal normalized coordinate (0.0 to 1.0).',
                    },
                    'y1': <String, dynamic>{
                      'type': 'NUMBER',
                      'description': 'Start vertical normalized coordinate (0.0 to 1.0).',
                    },
                    'x2': <String, dynamic>{
                      'type': 'NUMBER',
                      'description': 'End horizontal normalized coordinate (0.0 to 1.0).',
                    },
                    'y2': <String, dynamic>{
                      'type': 'NUMBER',
                      'description': 'End vertical normalized coordinate (0.0 to 1.0).',
                    },
                    'duration_ms': <String, dynamic>{
                      'type': 'INTEGER',
                      'description': 'Gesture duration in milliseconds (default 350).',
                    },
                  },
                  'required': const <String>['x1', 'y1', 'x2', 'y2'],
                },
              },
              <String, dynamic>{
                'name': typeTextToolName,
                'description':
                    'Types text into the currently focused Android input field via ACTION_SET_TEXT '
                    '(with clipboard paste fallback) and optionally presses Enter/Search.',
                'parameters': <String, dynamic>{
                  'type': 'OBJECT',
                  'properties': <String, dynamic>{
                    'text': <String, dynamic>{
                      'type': 'STRING',
                      'description': 'Text to insert into the active editable field.',
                    },
                    'press_enter': <String, dynamic>{
                      'type': 'BOOLEAN',
                      'description': 'Whether to press Enter/Search/Send after typing (default false).',
                    },
                  },
                  'required': const <String>['text'],
                },
              },
              <String, dynamic>{
                'name': scrollScreenToolName,
                'description': 'Performs a smooth swipe on the current screen.',
                'parameters': <String, dynamic>{
                  'type': 'OBJECT',
                  'properties': <String, dynamic>{
                    'direction': <String, dynamic>{
                      'type': 'STRING',
                      'description': "Swipe direction: 'up', 'down', 'left', or 'right'.",
                    },
                  },
                  'required': const <String>['direction'],
                },
              },
              <String, dynamic>{
                'name': highlightElementToolName,
                'description':
                    'Draws a glowing touch-pass-through circle and text label on top of the screen '
                    'without clicking, to visually guide or teach the user where to tap.',
                'parameters': <String, dynamic>{
                  'type': 'OBJECT',
                  'properties': <String, dynamic>{
                    'x_norm': <String, dynamic>{
                      'type': 'NUMBER',
                      'description': 'Horizontal center coordinate from 0.0 to 1.0.',
                    },
                    'y_norm': <String, dynamic>{
                      'type': 'NUMBER',
                      'description': 'Vertical center coordinate from 0.0 to 1.0.',
                    },
                    'label': <String, dynamic>{
                      'type': 'STRING',
                      'description': "Short visual hint label, e.g. 'Tap Reply here'.",
                    },
                  },
                  'required': const <String>['x_norm', 'y_norm', 'label'],
                },
              },
              <String, dynamic>{
                'name': clearAnnotationsToolName,
                'description': 'Clears any highlights or labels currently drawn on the Skydive annotation overlay.',
                'parameters': <String, dynamic>{
                  'type': 'OBJECT',
                  'properties': const <String, dynamic>{},
                },
              },
            ],
          },
        ],
        'inputAudioTranscription': const <String, dynamic>{},
        'outputAudioTranscription': const <String, dynamic>{},
      },
    };
  }

  Future<bool> toggle() async {
    if (_running) {
      await stop();
      return false;
    }
    return start();
  }

  Future<bool> start() async {
    if (_running || _disposed) return _running;

    final apiKey = apiKeyProvider().trim();
    if (apiKey.isEmpty) {
      debugPrint('GEMINI_KEY_MISSING: Gemini Live requires a GEMINI_API_KEY.');
      _setState(GeminiLiveState.idle, 'Add Gemini API key to start');
      onFallbackToOffline?.call();
      return false;
    }

    final hasMicPermission = await _recorder.hasPermission();
    if (!hasMicPermission) {
      debugPrint('LIVE_ERR: microphone_permission_denied');
      _setState(GeminiLiveState.error, 'Microphone permission denied');
      onFallbackToOffline?.call();
      return false;
    }

    _manualStop = false;
    _stopping = false;
    _reconnecting = false;
    _reconnectAttempts = 0;
    _reconnectTimer?.cancel();
    _reconnectTimer = null;
    _lastInputTranscript = '';
    _lastOutputTranscript = '';
    _setState(GeminiLiveState.connecting, 'Connecting Live Voice...');

    try {
      await _ensurePcmOutputReady();

      final memoryPrompt = await brainContext.buildSystemPrompt(
        baseInstruction: baseSystemInstructionText,
      );
      final playbookSummary = await phonePlaybook.buildPlaybookSummary(limit: 16);
      _activeSystemInstruction = playbookSummary.isEmpty
          ? memoryPrompt
          : '$memoryPrompt\n\n$playbookSummary';

      await _openLiveSocket(apiKey);
      if (!_running || !_setupComplete || _stopping || _disposed) return false;

      await _startMicStream();
      _setState(GeminiLiveState.listening, 'Live Voice listening...');
      return true;
    } catch (err) {
      debugPrint('LIVE_ERR: start_failed=$err');
      await stop(
        notifyOfflineFallback: true,
        clearResumptionHandle: false,
        label: 'Live connection failed — tap mic to retry',
      );
      return false;
    }
  }

  Future<void> _openLiveSocket(String apiKey) async {
    final uri = Uri(
      scheme: 'wss',
      host: _liveEndpointHost,
      path: _liveEndpointPath,
    );

    final socket = await WebSocket.connect(
      uri.toString(),
      headers: <String, dynamic>{
        'x-goog-api-key': apiKey,
      },
    ).timeout(const Duration(seconds: 12));

    if (_stopping || _manualStop || _disposed) {
      await socket.close();
      return;
    }

    _socket = socket;
    _running = true;
    _setupComplete = false;
    _toolCalledThisTurn = false;
    _setupCompleter = Completer<void>();

    _socketSub = socket.listen(
      _handleSocketFrame,
      onError: (Object err) {
        debugPrint('LIVE_ERR: socket_error=$err');
        unawaited(_handleUnexpectedDisconnect('socket_error'));
      },
      onDone: () {
        if (!_stopping && !_manualStop && !_reconnecting) {
          unawaited(_handleUnexpectedDisconnect('socket_closed'));
        }
      },
      cancelOnError: false,
    );

    _sendJson(buildSetupPayload(systemInstruction: _activeSystemInstruction));
    debugPrint(
      'LIVE_SETUP_SENT: model=$model tools=16 resume=${_resumptionHandle != null}',
    );
    await _setupCompleter!.future.timeout(const Duration(seconds: 10));
  }

  Future<void> _ensurePcmOutputReady() async {
    if (_pcmInitialized) return;
    await FlutterPcmSound.setup(
      sampleRate: outputSampleRateHz,
      channelCount: 1,
    );
    await FlutterPcmSound.setFeedThreshold(2400);
    _pcmInitialized = true;
  }

  Future<void> _startMicStream() async {
    await _micSub?.cancel();
    _micSub = null;

    final stream = await _recorder.startStream(
      const RecordConfig(
        encoder: AudioEncoder.pcm16bits,
        sampleRate: inputSampleRateHz,
        numChannels: 1,
        autoGain: true,
        echoCancel: true,
        noiseSuppress: true,
        androidConfig: AndroidRecordConfig(
          audioSource: AndroidAudioSource.voiceCommunication,
        ),
      ),
    );

    _micSub = stream.listen(
      (Uint8List pcmBytes) {
        if (!_running ||
            !_setupComplete ||
            _stopping ||
            _reconnecting ||
            _activeToolCalls > 0 ||
            isSpeakerBusy ||
            pcmBytes.isEmpty) {
          return;
        }
        _updateMicRms(pcmBytes);
        _sendJson(<String, dynamic>{
          'realtimeInput': <String, dynamic>{
            'audio': <String, dynamic>{
              'mimeType': 'audio/pcm;rate=16000',
              'data': base64Encode(pcmBytes),
            },
          },
        });
      },
      onError: (Object err) {
        debugPrint('LIVE_ERR: mic_stream_error=$err');
      },
    );
  }

  void _updateMicRms(Uint8List pcmBytes) {
    final nowMs = DateTime.now().millisecondsSinceEpoch;
    if (nowMs - _lastRmsNotifyMs < 60) return;
    final evenLen = pcmBytes.length - (pcmBytes.length % 2);
    if (evenLen <= 0) return;
    final data = ByteData.sublistView(pcmBytes, 0, evenLen);
    final count = evenLen ~/ 2;
    double sumSq = 0;
    for (var i = 0; i < count; i++) {
      final sample = data.getInt16(i * 2, Endian.little) / 32768.0;
      sumSq += sample * sample;
    }
    _rms = (math.sqrt(sumSq / count) * 3.2).clamp(0.0, 1.0);
    _lastRmsNotifyMs = nowMs;
    onRmsChanged?.call(_rms);
  }

  void _handleSocketFrame(dynamic rawFrame) {
    if (!_running || _stopping || _disposed) return;

    String textPayload;
    if (rawFrame is String) {
      textPayload = rawFrame;
    } else if (rawFrame is List<int>) {
      textPayload = utf8.decode(rawFrame, allowMalformed: true);
    } else {
      return;
    }

    Map<String, dynamic> message;
    try {
      final decoded = json.decode(textPayload);
      if (decoded is! Map<String, dynamic>) return;
      message = decoded;
    } catch (err) {
      debugPrint('LIVE_ERR: invalid_json=$err');
      return;
    }

    final resumptionUpdate = message['sessionResumptionUpdate'];
    if (resumptionUpdate is Map<String, dynamic>) {
      final resumable = resumptionUpdate['resumable'] == true;
      final newHandle = (resumptionUpdate['newHandle'] ?? '').toString().trim();
      if (resumable && newHandle.isNotEmpty) {
        _resumptionHandle = newHandle;
        debugPrint('LIVE_RESUMPTION_HANDLE: saved len=${newHandle.length}');
      }
    }

    final goAway = message['goAway'] ?? message['GoAway'];
    if (goAway is Map<String, dynamic>) {
      final timeLeft = (goAway['timeLeft'] ?? '').toString();
      debugPrint('LIVE_GO_AWAY: timeLeft=$timeLeft hasHandle=${_resumptionHandle != null}');
      unawaited(_reconnectWithResumeHandle(reason: 'goAway'));
      return;
    }

    if (message.containsKey('setupComplete')) {
      _setupComplete = true;
      debugPrint('LIVE_SETUP_COMPLETE: model=$model tool=$openAnyAppToolName');
      final completer = _setupCompleter;
      if (completer != null && !completer.isCompleted) {
        completer.complete();
      }
      return;
    }

    final toolCall = message['toolCall'];
    if (toolCall is Map<String, dynamic>) {
      final functionCalls = toolCall['functionCalls'];
      if (functionCalls is List<dynamic> && functionCalls.isNotEmpty) {
        _toolCalledThisTurn = true;
        // Mic PCM is gated immediately via _activeToolCalls until toolResponse is sent.
        unawaited(_handleFunctionCalls(functionCalls));
      }
    }

    final serverContent = message['serverContent'];
    if (serverContent is Map<String, dynamic>) {
      _handleServerContent(serverContent);
    }
  }

  Future<void> _handleFunctionCalls(List<dynamic> calls) async {
    final generation = _toolGeneration;
    final responses = <Map<String, dynamic>>[];

    _activeToolCalls++;
    try {
      for (final rawCall in calls) {
        if (generation != _toolGeneration || !_running || _stopping || _disposed) {
          debugPrint('LIVE_TOOL_CANCELLED: instant_stop_override');
          return;
        }
        if (rawCall is! Map<String, dynamic>) continue;
        final callId = (rawCall['id'] ?? '').toString();
        final callName = (rawCall['name'] ?? '').toString();
        final args = rawCall['args'] is Map<String, dynamic>
            ? rawCall['args'] as Map<String, dynamic>
            : const <String, dynamic>{};

        debugPrint('LIVE_TOOL_CALL: $callName ${json.encode(args)} (mic paused)');
        String resultText;
        try {
        if (callName == openAnyAppToolName) {
          final appName = (args['app_name'] ?? '').toString().trim();
          final healer = selfHealer;
          resultText = appName.isEmpty
              ? 'No app_name was provided.'
              : (healer != null
                  ? (await healer.healOpenApp(appName)).output
                  : await phoneBrain.openAnyApp(appName));
        } else if (callName == openAnySettingToolName) {
          final settingName = (args['setting_name'] ?? '').toString().trim();
          final healer = selfHealer;
          resultText = settingName.isEmpty
              ? 'No setting_name was provided.'
              : (healer != null
                  ? (await healer.healOpenSetting(settingName)).output
                  : await phoneBrain.openAnySetting(settingName));
        } else if (callName == executePhoneCommandToolName) {
          final cmd = (args['command'] ?? '').toString().trim();
          if (cmd.isEmpty) {
            resultText = 'No phone command was provided.';
          } else {
            final healer = selfHealer;
            if (healer != null) {
              StepRouteOutput? lastOut;
              final healed = await healer.healRouteExecution(
                command: cmd,
                execute: () async {
                  lastOut = await hybridRouter.route(cmd);
                  return lastOut!.spokenResponse.trim();
                },
                shouldSkipRetry: () => lastOut?.tier == 'healed',
              );
              resultText = healed.spokenMessage.trim().isNotEmpty
                  ? healed.spokenMessage.trim()
                  : 'Command executed.';
              if (lastOut?.pausedForConfirmation == true) {
                debugPrint('LIVE_TOOL_GATE: awaiting_confirmation cmd="$cmd"');
              }
            } else {
              final routeOutput = await hybridRouter.route(cmd);
              resultText = routeOutput.spokenResponse.trim().isNotEmpty
                  ? routeOutput.spokenResponse.trim()
                  : 'Command executed.';
              if (routeOutput.pausedForConfirmation) {
                debugPrint('LIVE_TOOL_GATE: awaiting_confirmation cmd="$cmd"');
              }
            }
          }
        } else if (callName == saveMemoryToolName) {
          final keyTopic = (args['key_topic'] ?? '').toString().trim();
          final fact = (args['fact'] ?? '').toString().trim();
          if (keyTopic.isEmpty || fact.isEmpty) {
            resultText = 'Both key_topic and fact are required to save memory.';
          } else {
            await JarvisDatabase.saveMemory(keyTopic, fact);
            resultText = 'Saved memory for "$keyTopic": $fact';
          }
        } else if (callName == recallMemoryToolName) {
          final query = (args['query'] ?? '').toString().trim();
          final rows = await JarvisDatabase.searchMemories(query, limit: 6);
          if (rows.isEmpty) {
            resultText = query.isEmpty
                ? 'No personal memories are saved yet.'
                : 'No saved memory matched "$query".';
          } else {
            resultText = rows
                .map((r) => '${r['key_topic']}: ${r['fact']}')
                .join('; ');
          }
        } else if (callName == inspectScreenToolName) {
          resultText = await phoneBrain.getScreenSnapshot();
        } else if (callName == runPhoneActionToolName) {
          final action = (args['action'] ?? '').toString().trim().toLowerCase();
          final target = (args['target'] ?? '').toString().trim();
          resultText = await _runAtomicPhoneAction(action, target);
        } else if (callName == learnPhoneSkillToolName) {
          final intentKey = (args['intent_key'] ?? '').toString().trim();
          final description = (args['description'] ?? '').toString().trim();
          final stepsJson = (args['steps_json'] ?? '').toString().trim();
          await phonePlaybook.saveLearnedSkill(
            intentKey: intentKey,
            description: description,
            stepsJson: stepsJson,
          );
          resultText = 'Saved phone skill "$intentKey" to offline SQLite playbook.';
        } else if (callName == tapPointToolName) {
          final xNorm = (args['x_norm'] as num?)?.toDouble() ?? -1.0;
          final yNorm = (args['y_norm'] as num?)?.toDouble() ?? -1.0;
          if (xNorm < 0.0 || xNorm > 1.0 || yNorm < 0.0 || yNorm > 1.0) {
            resultText = 'error: x_norm and y_norm must be between 0.0 and 1.0';
          } else {
            onSkydiveCaption?.call('Tapping screen...');
            final ok = await phoneBrain.tapPoint(xNorm, yNorm);
            resultText = ok
                ? 'ok'
                : 'error: tap_point failed — ensure Accessibility Control is enabled';
          }
        } else if (callName == doubleTapToolName) {
          final xNorm = (args['x_norm'] as num?)?.toDouble() ?? -1.0;
          final yNorm = (args['y_norm'] as num?)?.toDouble() ?? -1.0;
          if (xNorm < 0.0 || xNorm > 1.0 || yNorm < 0.0 || yNorm > 1.0) {
            resultText = 'error: x_norm and y_norm must be between 0.0 and 1.0';
          } else {
            onSkydiveCaption?.call('Double tapping...');
            final ok = await phoneBrain.doubleTap(xNorm, yNorm);
            resultText = ok
                ? 'ok'
                : 'error: double_tap failed — ensure Accessibility Control is enabled';
          }
        } else if (callName == longPressToolName) {
          final xNorm = (args['x_norm'] as num?)?.toDouble() ?? -1.0;
          final yNorm = (args['y_norm'] as num?)?.toDouble() ?? -1.0;
          final durationMs = (args['duration_ms'] as num?)?.toInt() ?? 600;
          if (xNorm < 0.0 || xNorm > 1.0 || yNorm < 0.0 || yNorm > 1.0) {
            resultText = 'error: x_norm and y_norm must be between 0.0 and 1.0';
          } else {
            onSkydiveCaption?.call('Long pressing...');
            final ok = await phoneBrain.longPress(xNorm, yNorm, durationMs: durationMs);
            resultText = ok
                ? 'ok'
                : 'error: long_press failed — ensure Accessibility Control is enabled';
          }
        } else if (callName == dragOrSwipeToolName) {
          final x1 = (args['x1'] as num?)?.toDouble() ?? -1.0;
          final y1 = (args['y1'] as num?)?.toDouble() ?? -1.0;
          final x2 = (args['x2'] as num?)?.toDouble() ?? -1.0;
          final y2 = (args['y2'] as num?)?.toDouble() ?? -1.0;
          final durationMs = (args['duration_ms'] as num?)?.toInt() ?? 350;
          if (x1 < 0.0 || x1 > 1.0 || y1 < 0.0 || y1 > 1.0 ||
              x2 < 0.0 || x2 > 1.0 || y2 < 0.0 || y2 > 1.0) {
            resultText = 'error: x1, y1, x2, y2 must be between 0.0 and 1.0';
          } else {
            onSkydiveCaption?.call('Swiping screen...');
            final ok = await phoneBrain.dragOrSwipe(
              x1,
              y1,
              x2,
              y2,
              durationMs: durationMs,
            );
            resultText = ok
                ? 'ok'
                : 'error: drag_or_swipe failed — ensure Accessibility Control is enabled';
          }
        } else if (callName == typeTextToolName) {
          final text = (args['text'] ?? '').toString();
          final pressEnter = args['press_enter'] == true;
          onSkydiveCaption?.call('Typing text...');
          final ok = await phoneBrain.typeText(text, pressEnter: pressEnter);
          resultText = ok
              ? 'ok'
              : 'error: no editable input field focused or ACTION_SET_TEXT/paste failed';
        } else if (callName == scrollScreenToolName) {
          final direction = (args['direction'] ?? 'down').toString().trim().toLowerCase();
          onSkydiveCaption?.call('Scrolling $direction...');
          final ok = await phoneBrain.scroll(direction);
          resultText = ok
              ? 'Scrolled $direction.'
              : 'Could not scroll $direction. Ensure Accessibility Control is enabled.';
        } else if (callName == highlightElementToolName) {
          final xNorm = (args['x_norm'] as num?)?.toDouble() ?? 0.5;
          final yNorm = (args['y_norm'] as num?)?.toDouble() ?? 0.5;
          final label = (args['label'] ?? '').toString().trim();
          onSkydiveCaption?.call(label.isNotEmpty ? 'Look at: $label' : 'Highlighting item...');
          final ok = onHighlightElement != null
              ? await onHighlightElement!(xNorm.clamp(0.0, 1.0), yNorm.clamp(0.0, 1.0), label)
              : false;
          resultText = ok
              ? 'Highlighted ($xNorm, $yNorm) with label "$label".'
              : 'Skydive annotation overlay is not active.';
        } else if (callName == clearAnnotationsToolName) {
          onSkydiveCaption?.call('Watching screen...');
          if (onClearAnnotations != null) {
            await onClearAnnotations!();
            resultText = 'Cleared screen annotations.';
          } else {
            resultText = 'No active overlay to clear.';
          }
        } else {
          resultText = 'Unsupported tool: $callName';
          debugPrint('LIVE_TOOL_ERR: $resultText');
        }
        debugPrint('LIVE_TOOL_RESULT: $resultText');
      } catch (err) {
        resultText = 'Tool "$callName" failed: $err';
        debugPrint('LIVE_TOOL_ERR: "$resultText"');
      }

      responses.add(<String, dynamic>{
        'id': callId,
        'name': callName,
        'response': <String, dynamic>{'result': resultText},
      });
    }

    if (generation != _toolGeneration || responses.isEmpty || !_running || _stopping || _disposed) {
      return;
    }

    _sendJson(<String, dynamic>{
      'toolResponse': <String, dynamic>{
        'functionResponses': responses,
      },
    });
    debugPrint('LIVE_TOOL_RESPONSE_SENT: count=${responses.length} (mic resumed)');
    } finally {
      _activeToolCalls = (_activeToolCalls - 1).clamp(0, 99);
    }
  }

  void _handleServerContent(Map<String, dynamic> serverContent) {
    final inputTx = serverContent['inputTranscription'];
    if (inputTx is Map<String, dynamic>) {
      final text = (inputTx['text'] ?? '').toString().trim();
      if (text.isNotEmpty) {
        _lastInputTranscript = text;
        _pendingUserTurn = _pendingUserTurn.isEmpty ? text : '$_pendingUserTurn $text';
        final lower = text.toLowerCase();
        if (RegExp(r'\b(stop|cancel|abort)\b').hasMatch(lower)) {
          phoneBrain.requestAbortToggle();
          unawaited(phoneBrain.cancelGesturesAndHideCursor());
          onStopRequested?.call();
        }
        interceptor.pushChunk(
          text,
          onCommandSettled: _handleInterceptedLocalCommand,
        );
        notifyListeners();
      }
    }

    final outputTx = serverContent['outputTranscription'];
    if (outputTx is Map<String, dynamic>) {
      final text = (outputTx['text'] ?? '').toString().trim();
      if (text.isNotEmpty && !_suppressCurrentGeminiTurn) {
        _lastOutputTranscript = text;
        _pendingAssistantTurn =
            _pendingAssistantTurn.isEmpty ? text : '$_pendingAssistantTurn $text';
        onSkydiveCaption?.call(text);
        notifyListeners();
      }
    }

    if (serverContent['interrupted'] == true) {
      unawaited(_resetPlaybackBuffer());
      if (_state == GeminiLiveState.speaking) {
        _setState(GeminiLiveState.listening, 'Live Voice listening...');
      }
    }

    final modelTurn = serverContent['modelTurn'];
    if (modelTurn is Map<String, dynamic> && !_suppressCurrentGeminiTurn) {
      final parts = modelTurn['parts'];
      if (parts is List<dynamic>) {
        for (final part in parts) {
          if (part is! Map<String, dynamic>) continue;
          final inlineData = part['inlineData'];
          if (inlineData is Map<String, dynamic>) {
            final base64Audio = inlineData['data'];
            if (base64Audio is String && base64Audio.isNotEmpty) {
              _feedPcm24kBase64(base64Audio);
            }
          }
        }
      }
    }

    if (serverContent['turnComplete'] == true) {
      final completedUserMsg = _pendingUserTurn;
      interceptor.flushOnTurnComplete(
        onCommandSettled: _handleInterceptedLocalCommand,
      );
      final missedTool = !_toolCalledThisTurn &&
          !_localCommandDispatchedThisTurn &&
          completedUserMsg.isNotEmpty &&
          _looksLikeUnambiguousPhoneCommand(completedUserMsg);
      _toolCalledThisTurn = false;
      _localCommandDispatchedThisTurn = false;
      _suppressCurrentGeminiTurn = false;

      if (completedUserMsg.isNotEmpty) {
        _pendingUserTurn = '';
        unawaited(JarvisDatabase.logTurn('user', completedUserMsg));
      }
      if (missedTool) {
        debugPrint('LIVE_TOOL_MISSED: "$completedUserMsg" — running local safety net');
        unawaited(_handleInterceptedLocalCommand(completedUserMsg));
      }
      if (_pendingAssistantTurn.isNotEmpty) {
        final assistantMsg = _pendingAssistantTurn;
        _pendingAssistantTurn = '';
        unawaited(JarvisDatabase.logTurn('assistant', assistantMsg));
      }
      if (_activeToolCalls == 0 && !isSpeakerBusy) {
        _setState(GeminiLiveState.listening, 'Live Voice listening...');
      }
    }
  }

  /// Dual-System local intercept: flushes the current Gemini 24 kHz turn immediately,
  /// executes the command locally, and syncs context over the same open WebSocket
  /// without disconnecting or invoking offline voice models.
  Future<void> _handleInterceptedLocalCommand(String transcript) async {
    final cleaned = transcript.trim();
    if (cleaned.isEmpty || _localCommandDispatchedThisTurn) return;
    _localCommandDispatchedThisTurn = true;
    _suppressCurrentGeminiTurn = true;

    debugPrint('DUAL_ROUTE: LOCAL_INTERCEPT -> "$cleaned"');
    unawaited(_resetPlaybackBuffer());
    _setState(GeminiLiveState.listening, 'Live Voice listening...');

    String spoken = 'Done.';
    try {
      final healer = selfHealer;
      if (healer != null) {
        StepRouteOutput? lastOut;
        final healed = await healer.healRouteExecution(
          command: cleaned,
          execute: () async {
            lastOut = await hybridRouter.route(cleaned);
            return lastOut!.spokenResponse.trim();
          },
          shouldSkipRetry: () => lastOut?.tier == 'healed',
        );
        if (healed.spokenMessage.trim().isNotEmpty) {
          spoken = healed.spokenMessage.trim();
        }
      } else {
        final routeOutput = await hybridRouter.route(cleaned);
        if (routeOutput.spokenResponse.trim().isNotEmpty) {
          spoken = routeOutput.spokenResponse.trim();
        }
      }
    } catch (err) {
      spoken = 'Could not execute that command.';
      debugPrint('LIVE_ERR: local_intercept_failed=$err');
    }

    if (onLocalSpeak != null && spoken.isNotEmpty) {
      unawaited(onLocalSpeak!(spoken));
    }

    // Keep Gemini Live aware of the completed action on the same open socket.
    _sendJson(<String, dynamic>{
      'clientContent': <String, dynamic>{
        'turns': <Map<String, dynamic>>[
          <String, dynamic>{
            'role': 'user',
            'parts': <Map<String, String>>[
              <String, String>{
                'text':
                    '[System context: Local Android engine already handled "$cleaned" with result "$spoken". Do not say you cannot access the device; wait silently for the next user turn.]',
              },
            ],
          },
        ],
        'turnComplete': false,
      },
    });
    unawaited(JarvisDatabase.logTurn('assistant', spoken));
  }

  bool _looksLikeUnambiguousPhoneCommand(String raw) {
    return interceptor.isCommand(raw);
  }

  void _feedPcm24kBase64(String base64Audio) {
    if (!_pcmInitialized || _stopping || _disposed || _suppressCurrentGeminiTurn) return;
    try {
      final rawBytes = base64Decode(base64Audio);
      final evenLen = rawBytes.length - (rawBytes.length % 2);
      if (evenLen <= 0) return;
      final byteData = ByteData.sublistView(rawBytes, 0, evenLen);
      final samples = Int16List(evenLen ~/ 2);
      double sumSq = 0;
      for (var i = 0; i < samples.length; i++) {
        final s = byteData.getInt16(i * 2, Endian.little);
        samples[i] = s;
        final norm = s / 32768.0;
        sumSq += norm * norm;
      }

      final nowMs = DateTime.now().millisecondsSinceEpoch;
      final chunkDurationMs = ((samples.length * 1000) / outputSampleRateHz).ceil();
      _queuedAudioEndMs =
          (nowMs > _queuedAudioEndMs ? nowMs : _queuedAudioEndMs) + chunkDurationMs;
      _isSpeakingAudio = true;

      _rms = (math.sqrt(sumSq / samples.length) * 2.8).clamp(0.0, 1.0);
      onRmsChanged?.call(_rms);

      if (_state != GeminiLiveState.speaking) {
        _setState(GeminiLiveState.speaking, 'JARVIS speaking...');
      }

      final pcmChunk = PcmArrayInt16.fromList(samples);
      // Chain feeds serially so incoming 24 kHz chunks play smoothly without overlapping.
      _pcmFeedChain = _pcmFeedChain.then((_) async {
        if (!_pcmInitialized || _stopping || _disposed || _suppressCurrentGeminiTurn) {
          return;
        }
        await FlutterPcmSound.feed(pcmChunk);
      }).catchError((Object err) {
        debugPrint('LIVE_ERR: audio_feed_failed=$err');
      });

      _scheduleSpeakingEndCheck();
    } catch (err) {
      debugPrint('LIVE_ERR: audio_decode_failed=$err');
    }
  }

  void _scheduleSpeakingEndCheck() {
    _speakingResetTimer?.cancel();
    final remainingMs =
        (_queuedAudioEndMs + _speakerTailGuardMs) - DateTime.now().millisecondsSinceEpoch;
    final waitMs = remainingMs > 40 ? remainingMs : 40;
    _speakingResetTimer = Timer(Duration(milliseconds: waitMs), () {
      if (_disposed || _stopping) return;
      final nowMs = DateTime.now().millisecondsSinceEpoch;
      if (nowMs < _queuedAudioEndMs + _speakerTailGuardMs) {
        _scheduleSpeakingEndCheck();
        return;
      }
      _isSpeakingAudio = false;
      _rms = 0.0;
      onRmsChanged?.call(0.0);
      if (_running && !_reconnecting && _activeToolCalls == 0 && _state == GeminiLiveState.speaking) {
        _setState(GeminiLiveState.listening, 'Live Voice listening...');
      }
    });
  }

  Future<void> _resetPlaybackBuffer() async {
    _speakingResetTimer?.cancel();
    _speakingResetTimer = null;
    _queuedAudioEndMs = 0;
    _isSpeakingAudio = false;
    _pcmFeedChain = Future<void>.value();
    if (!_pcmInitialized) return;
    try {
      await FlutterPcmSound.release();
      _pcmInitialized = false;
      await _ensurePcmOutputReady();
    } catch (err) {
      debugPrint('LIVE_ERR: audio_reset_failed=$err');
    }
  }

  /// Streams an in-memory JPEG screen frame at 1-2 FPS over realtimeInput.mediaChunks.
  void sendScreenFrameBase64(String base64Jpeg) {
    final clean = base64Jpeg.trim();
    if (clean.isEmpty || !_running || !_setupComplete || _stopping || _disposed) return;
    _screenFramesSent++;
    if (_screenFramesSent == 1 || _screenFramesSent % 10 == 0) {
      debugPrint('SKYDIVE_FRAME_SENT: count=$_screenFramesSent bytes=${clean.length}');
    }
    _sendJson(<String, dynamic>{
      'realtimeInput': <String, dynamic>{
        'mediaChunks': <Map<String, String>>[
          <String, String>{
            'mimeType': 'image/jpeg',
            'data': clean,
          },
        ],
      },
    });
  }

  /// Sends a typed command/prompt into the active Gemini Live session after setupComplete.
  void sendText(String rawText) {
    final text = rawText.trim();
    if (text.isEmpty || !_running || !_setupComplete || _stopping) return;
    _sendJson(<String, dynamic>{
      'realtimeInput': <String, dynamic>{
        'text': text,
      },
    });
  }

  void _sendJson(Map<String, dynamic> payload) {
    final socket = _socket;
    if (socket == null || socket.readyState != WebSocket.open) return;
    try {
      socket.add(json.encode(payload));
    } catch (err) {
      debugPrint('LIVE_ERR: socket_send_failed=$err');
    }
  }

  Future<void> _handleUnexpectedDisconnect(String reason) async {
    if (_stopping || _disposed || _manualStop || _reconnecting) return;
    debugPrint('LIVE_DISCONNECT: reason=$reason hasHandle=${_resumptionHandle != null}');
    if (_reconnectAttempts < _maxReconnectAttempts) {
      await _reconnectWithResumeHandle(reason: reason);
      return;
    }
    await stop(
      notifyOfflineFallback: true,
      clearResumptionHandle: false,
      label: 'Live connection lost — tap mic to retry',
    );
  }

  Future<void> _reconnectWithResumeHandle({required String reason}) async {
    if (_reconnecting || _manualStop || _stopping || _disposed) return;

    final apiKey = apiKeyProvider().trim();
    if (apiKey.isEmpty) {
      await stop(notifyOfflineFallback: true, label: 'Add Gemini API key to start');
      return;
    }

    _reconnecting = true;
    _setupComplete = false;
    _reconnectTimer?.cancel();
    _reconnectTimer = null;
    _setState(GeminiLiveState.connecting, 'Refreshing Live session...');
    debugPrint(
      'LIVE_RECONNECTING: reason=$reason attempt=${_reconnectAttempts + 1} hasHandle=${_resumptionHandle != null}',
    );

    final pendingSetup = _setupCompleter;
    _setupCompleter = null;
    if (pendingSetup != null && !pendingSetup.isCompleted) {
      pendingSetup.completeError(StateError('Reconnecting Live session ($reason).'));
    }

    await _socketSub?.cancel();
    _socketSub = null;
    final oldSocket = _socket;
    _socket = null;
    if (oldSocket != null) {
      try {
        await oldSocket.close();
      } catch (_) {}
    }

    if (_manualStop || _stopping || _disposed) {
      _reconnecting = false;
      return;
    }

    try {
      await _ensurePcmOutputReady();
      await _openLiveSocket(apiKey);
      if (!_running || !_setupComplete || _manualStop || _stopping || _disposed) {
        _reconnecting = false;
        return;
      }
      if (_micSub == null) {
        await _startMicStream();
      }
      _reconnectAttempts = 0;
      _reconnecting = false;
      debugPrint('LIVE_RECONNECT_OK: reason=$reason');
      _setState(
        isSpeakerBusy ? GeminiLiveState.speaking : GeminiLiveState.listening,
        isSpeakerBusy ? 'JARVIS speaking...' : 'Live Voice listening...',
      );
    } catch (err) {
      _reconnectAttempts++;
      _reconnecting = false;
      debugPrint('LIVE_RECONNECT_ERR: attempt=$_reconnectAttempts err=$err');
      if (_manualStop || _stopping || _disposed) return;
      if (_reconnectAttempts <= _maxReconnectAttempts) {
        final delayMs = 600 * _reconnectAttempts;
        _reconnectTimer = Timer(Duration(milliseconds: delayMs), () {
          unawaited(_reconnectWithResumeHandle(reason: 'retry_$_reconnectAttempts'));
        });
      } else {
        await stop(
          notifyOfflineFallback: true,
          clearResumptionHandle: false,
          label: 'Live connection lost — tap mic to retry',
        );
      }
    }
  }

  Future<void> stop({
    bool notifyOfflineFallback = false,
    bool clearResumptionHandle = true,
    String label = 'Live Voice paused',
  }) async {
    if (_stopping) return;
    _stopping = true;
    _manualStop = notifyOfflineFallback == false;
    _reconnecting = false;
    _reconnectTimer?.cancel();
    _reconnectTimer = null;
    _speakingResetTimer?.cancel();
    _speakingResetTimer = null;
    _queuedAudioEndMs = 0;
    _isSpeakingAudio = false;
    _pcmFeedChain = Future<void>.value();
    _running = false;
    _setupComplete = false;
    _toolCalledThisTurn = false;
    _localCommandDispatchedThisTurn = false;
    _suppressCurrentGeminiTurn = false;
    _activeToolCalls = 0;
    _rms = 0.0;
    if (clearResumptionHandle) {
      _resumptionHandle = null;
    }
    unawaited(phoneBrain.cancelGesturesAndHideCursor());
    interceptor.resetTurn();

    final pendingSetup = _setupCompleter;
    _setupCompleter = null;
    if (pendingSetup != null && !pendingSetup.isCompleted) {
      pendingSetup.completeError(StateError('Gemini Live session stopped.'));
    }

    await _micSub?.cancel();
    _micSub = null;
    try {
      await _recorder.stop();
    } catch (_) {
      // Recorder may already be idle
    }

    await _socketSub?.cancel();
    _socketSub = null;
    final socket = _socket;
    _socket = null;
    if (socket != null) {
      try {
        await socket.close();
      } catch (_) {
        // Ignore close errors during teardown
      }
    }

    if (_pcmInitialized) {
      try {
        await FlutterPcmSound.release();
      } catch (_) {
        // Ignore audio release errors during teardown
      }
      _pcmInitialized = false;
    }

    _stopping = false;
    if (!_disposed) {
      onRmsChanged?.call(0.0);
      _setState(GeminiLiveState.idle, label);
      if (notifyOfflineFallback) {
        onFallbackToOffline?.call();
      }
    }
  }

  void _setState(GeminiLiveState next, String label) {
    if (_disposed) return;
    _state = next;
    _statusLabel = label;
    notifyListeners();
  }

  static bool _isDestructiveTarget(String action, String target) {
    final lower = target.toLowerCase();
    if (action == 'global' && (lower == 'lock' || lower == 'lock_screen')) {
      return true;
    }
    if (action == 'tap_text') {
      return RegExp(
        r'\b(delete|remove|uninstall|factory\s+reset|erase|wipe|pay|payment|purchase|buy\s+now|transfer|send\s+money|send)\b',
      ).hasMatch(lower);
    }
    return false;
  }

  Future<String> _runAtomicPhoneAction(String action, String target) async {
    if (_isDestructiveTarget(action, target)) {
      final prompt = gate.requestConfirmation(
        actionLabel: '$action "$target"',
        onConfirmed: () async {
          final ok = await _dispatchAtomicAction(action, target);
          return ok ? 'Completed $action "$target".' : 'Could not complete $action "$target".';
        },
      );
      debugPrint('LIVE_TOOL_GATE: awaiting_confirmation action="$action" target="$target"');
      return prompt;
    }

    final ok = await _dispatchAtomicAction(action, target);
    debugPrint('PHONE_ACTION: action="$action" target="$target" ok=$ok');
    await Future<void>.delayed(const Duration(milliseconds: 280));
    final snapshot = await phoneBrain.getScreenSnapshot();
    final summary = phoneBrain.summarizeScreenSnapshot(snapshot);
    return ok
        ? 'Action $action("$target") succeeded. Screen: $summary'
        : 'Action $action("$target") failed. Screen: $summary';
  }

  Future<bool> _dispatchAtomicAction(String action, String target) async {
    switch (action) {
      case 'open_app':
        return (await phoneBrain.openAnyApp(target)).startsWith('OPENED:');
      case 'open_setting':
        return (await phoneBrain.openAnySetting(target)).startsWith('OPENED:');
      case 'tap_text':
        return phoneBrain.tapText(target);
      case 'type_text':
        return phoneBrain.typeText(target);
      case 'scroll':
        return phoneBrain.scroll(target.isEmpty ? 'down' : target);
      case 'global':
        return phoneBrain.performGlobal(target);
      default:
        return false;
    }
  }

  @override
  void dispose() {
    _disposed = true;
    _manualStop = true;
    _reconnectTimer?.cancel();
    _speakingResetTimer?.cancel();
    interceptor.dispose();
    unawaited(stop());
    _recorder.dispose();
    super.dispose();
  }
}