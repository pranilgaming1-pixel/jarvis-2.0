import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../brain/jarvis_mind.dart';
import '../voice/sherpa_jarvis_controller.dart';

class JarvisOrbScreen extends StatefulWidget {
  final SherpaJarvisController controller;
  final JarvisMind? mind;
  final String geminiKeySource;
  final String engineMode;
  final bool liveActive;
  final String liveStatusLabel;
  final bool skydiveActive;
  final String skydiveStatusLabel;
  final bool backgroundActive;
  final bool floatingOrbActive;
  final bool accessibilityEnabled;
  final Future<void> Function()? onOpenAccessibilitySettings;
  final Future<void> Function(BuildContext context)? onOpenPermissionsSheet;
  final Future<void> Function()? onToggleBackground;
  final Future<void> Function()? onToggleFloatingOrb;
  final Future<void> Function()? onToggleLive;
  final Future<void> Function()? onToggleSkydive;
  final Future<void> Function()? onCycleSkydiveColor;
  final Future<void> Function(String apiKey)? onSaveGeminiKey;
  final Future<void> Function()? onClearGeminiKey;

  const JarvisOrbScreen({
    super.key,
    required this.controller,
    this.mind,
    this.geminiKeySource = 'none',
    this.engineMode = 'LOCAL',
    this.liveActive = false,
    this.liveStatusLabel = '',
    this.skydiveActive = false,
    this.skydiveStatusLabel = '',
    this.backgroundActive = false,
    this.floatingOrbActive = false,
    this.accessibilityEnabled = false,
    this.onOpenAccessibilitySettings,
    this.onOpenPermissionsSheet,
    this.onToggleBackground,
    this.onToggleFloatingOrb,
    this.onToggleLive,
    this.onToggleSkydive,
    this.onCycleSkydiveColor,
    this.onSaveGeminiKey,
    this.onClearGeminiKey,
  });

  @override
  State<JarvisOrbScreen> createState() => _JarvisOrbScreenState();
}

class _JarvisOrbScreenState extends State<JarvisOrbScreen>
    with SingleTickerProviderStateMixin {
  late final AnimationController _rotation;
  bool _thoughtExpanded = false;

  @override
  void initState() {
    super.initState();
    _rotation = AnimationController(
      vsync: this,
      duration: const Duration(seconds: 6),
    )..repeat();
  }

  @override
  void dispose() {
    _rotation.dispose();
    super.dispose();
  }

  String get _keyStatusLabel {
    switch (widget.geminiKeySource) {
      case 'saved':
        return 'Using saved key from Android Keystore.';
      case 'build':
        return 'Using build-time key (--dart-define).';
      default:
        return 'Not set — add key to enable Gemini Live voice.';
    }
  }

  Future<void> _openGeminiKeySheet() async {
    final onSave = widget.onSaveGeminiKey;
    final onClear = widget.onClearGeminiKey;
    if (onSave == null || onClear == null) return;

    final textController = TextEditingController();
    var busy = false;

    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: const Color(0xFF1E1F20),
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (sheetContext) {
        return StatefulBuilder(
          builder: (context, setModalState) {
            return Padding(
              padding: EdgeInsets.only(
                left: 20,
                right: 20,
                top: 20,
                bottom: MediaQuery.of(context).viewInsets.bottom + 24,
              ),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: <Widget>[
                  const Text(
                    'Gemini API Key',
                    style: TextStyle(
                      color: Color(0xFFE3E3E3),
                      fontSize: 18,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  const SizedBox(height: 6),
                  Text(
                    _keyStatusLabel,
                    style: const TextStyle(
                      color: Color(0xFF9AA0A6),
                      fontSize: 13,
                    ),
                  ),
                  const SizedBox(height: 16),
                  TextField(
                    controller: textController,
                    obscureText: true,
                    enableSuggestions: false,
                    autocorrect: false,
                    style: const TextStyle(color: Color(0xFFE3E3E3)),
                    decoration: InputDecoration(
                      hintText: 'Paste AIza... key',
                      hintStyle: const TextStyle(color: Color(0xFF70757A)),
                      filled: true,
                      fillColor: const Color(0xFF131314),
                      border: OutlineInputBorder(
                        borderRadius: BorderRadius.circular(12),
                        borderSide: const BorderSide(color: Color(0xFF3C4043)),
                      ),
                      enabledBorder: OutlineInputBorder(
                        borderRadius: BorderRadius.circular(12),
                        borderSide: const BorderSide(color: Color(0xFF3C4043)),
                      ),
                    ),
                  ),
                  const SizedBox(height: 16),
                  Row(
                    children: <Widget>[
                      Expanded(
                        child: OutlinedButton(
                          onPressed: busy || widget.geminiKeySource != 'saved'
                              ? null
                              : () async {
                                  setModalState(() => busy = true);
                                  await onClear();
                                  if (sheetContext.mounted) {
                                    Navigator.of(sheetContext).pop();
                                  }
                                },
                          child: const Text('Clear saved'),
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: FilledButton(
                          onPressed: busy
                              ? null
                              : () async {
                                  final key = textController.text.trim();
                                  if (key.isEmpty) return;
                                  setModalState(() => busy = true);
                                  await onSave(key);
                                  if (sheetContext.mounted) {
                                    Navigator.of(sheetContext).pop();
                                  }
                                },
                          child: const Text('Save key'),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            );
          },
        );
      },
    );

    textController.dispose();
  }

  Future<void> _openAccessibilitySheet() async {
    final onOpen = widget.onOpenAccessibilitySettings;
    if (onOpen == null) return;

    await showModalBottomSheet<void>(
      context: context,
      backgroundColor: const Color(0xFF1E1F20),
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (sheetContext) {
        final active = widget.accessibilityEnabled;
        return Padding(
          padding: const EdgeInsets.fromLTRB(20, 20, 20, 28),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              Text(
                active ? 'Phone Control Active' : 'Enable Phone Control',
                style: const TextStyle(
                  color: Color(0xFFE3E3E3),
                  fontSize: 18,
                  fontWeight: FontWeight.w600,
                ),
              ),
              const SizedBox(height: 8),
              Text(
                active
                    ? 'JARVIS Accessibility Control is on. JARVIS can open apps, read screens, tap buttons, type text, and toggle Android settings.'
                    : 'Open Android Accessibility Settings and enable "JARVIS Accessibility Control" so JARVIS can control apps and system settings across your phone.',
                style: const TextStyle(
                  color: Color(0xFF9AA0A6),
                  fontSize: 13,
                  height: 1.4,
                ),
              ),
              const SizedBox(height: 18),
              FilledButton(
                onPressed: () async {
                  Navigator.of(sheetContext).pop();
                  await onOpen();
                },
                child: Text(
                  active ? 'Manage Accessibility Settings' : 'Open Accessibility Settings',
                ),
              ),
            ],
          ),
        );
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFF131314),
      body: SafeArea(
        child: AnimatedBuilder(
          animation: Listenable.merge(<Listenable>[
            _rotation,
            widget.controller,
            if (widget.mind != null) widget.mind!,
          ]),
          builder: (context, _) {
            final state = widget.controller.state;
            final rms = widget.controller.rms;
            final baseSize = switch (state) {
              JarvisVoiceState.wakeIdle => 156.0,
              JarvisVoiceState.commandCapture => 176.0,
              JarvisVoiceState.localTranscribe => 164.0,
              JarvisVoiceState.speakingLocked => 182.0,
            };
            final pulse = (rms * 42.0) + math.sin(_rotation.value * 2 * math.pi) * 6.0;
            final orbSize = (baseSize + pulse).clamp(140.0, 238.0);

            final hasKey = widget.geminiKeySource != 'none';
            final canEditKey =
                widget.onSaveGeminiKey != null && widget.onClearGeminiKey != null;

            return Stack(
              children: <Widget>[
                Center(
                  child: Column(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: <Widget>[
                      GestureDetector(
                        onTap: () {
                          if (!widget.controller.isInitialized &&
                              widget.onOpenPermissionsSheet != null) {
                            widget.onOpenPermissionsSheet!(context);
                          } else if (!hasKey && canEditKey) {
                            _openGeminiKeySheet();
                          } else if (widget.onToggleLive != null) {
                            widget.onToggleLive!();
                          }
                        },
                        onLongPress: canEditKey ? _openGeminiKeySheet : null,
                        child: SizedBox(
                          width: 260,
                          height: 260,
                          child: Center(
                            child: Container(
                              width: orbSize,
                              height: orbSize,
                              decoration: BoxDecoration(
                                shape: BoxShape.circle,
                                gradient: SweepGradient(
                                  transform: GradientRotation(_rotation.value * 2 * math.pi),
                                  colors: const <Color>[
                                    Color(0xFF4285F4),
                                    Color(0xFF7B61FF),
                                    Color(0xFFE066A6),
                                    Color(0xFF4285F4),
                                  ],
                                ),
                                boxShadow: <BoxShadow>[
                                  BoxShadow(
                                    color: const Color(0xFF7B61FF).withValues(alpha: 0.42),
                                    blurRadius: 56 + (rms * 40),
                                    spreadRadius: 6 + (rms * 14),
                                  ),
                                  BoxShadow(
                                    color: const Color(0xFF4285F4).withValues(alpha: 0.28),
                                    blurRadius: 84,
                                    spreadRadius: 2,
                                  ),
                                ],
                              ),
                            ),
                          ),
                        ),
                      ),
                      const SizedBox(height: 28),
                      Text(
                        widget.liveActive && widget.liveStatusLabel.isNotEmpty
                            ? widget.liveStatusLabel
                            : widget.controller.statusLabel,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                          color: Color(0xFFE3E3E3),
                          fontSize: 16,
                          fontWeight: FontWeight.w500,
                          letterSpacing: 0.2,
                        ),
                      ),
                      const SizedBox(height: 12),
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 3),
                        decoration: BoxDecoration(
                          borderRadius: BorderRadius.circular(999),
                          border: Border.all(
                            color: widget.engineMode == 'LIVE'
                                ? const Color(0xFF8AB4F8).withValues(alpha: 0.55)
                                : const Color(0xFF81C995).withValues(alpha: 0.45),
                          ),
                          color: widget.engineMode == 'LIVE'
                              ? const Color(0xFF8AB4F8).withValues(alpha: 0.12)
                              : const Color(0xFF81C995).withValues(alpha: 0.10),
                        ),
                        child: Text(
                          widget.engineMode == 'LIVE' ? 'LIVE' : 'LOCAL',
                          style: TextStyle(
                            color: widget.engineMode == 'LIVE'
                                ? const Color(0xFF8AB4F8)
                                : const Color(0xFF81C995),
                            fontSize: 10,
                            fontWeight: FontWeight.w600,
                            letterSpacing: 1.4,
                          ),
                        ),
                      ),
                      if (widget.mind != null &&
                          (widget.mind!.isThinking || widget.mind!.lastThought.isNotEmpty)) ...<Widget>[
                        const SizedBox(height: 14),
                        GestureDetector(
                          onTap: () => setState(() => _thoughtExpanded = !_thoughtExpanded),
                          child: AnimatedContainer(
                            duration: const Duration(milliseconds: 220),
                            constraints: const BoxConstraints(maxWidth: 300),
                            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
                            decoration: BoxDecoration(
                              borderRadius: BorderRadius.circular(_thoughtExpanded ? 14 : 999),
                              color: const Color(0xFF1E1F20),
                              border: Border.all(
                                color: widget.mind!.isThinking
                                    ? const Color(0xFF8AB4F8).withValues(alpha: 0.45)
                                    : const Color(0xFF3C4043),
                              ),
                            ),
                            child: Column(
                              mainAxisSize: MainAxisSize.min,
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: <Widget>[
                                Row(
                                  mainAxisSize: MainAxisSize.min,
                                  children: <Widget>[
                                    Icon(
                                      widget.mind!.isThinking
                                          ? Icons.psychology_rounded
                                          : Icons.lightbulb_outline_rounded,
                                      size: 13,
                                      color: widget.mind!.isThinking
                                          ? const Color(0xFF8AB4F8)
                                          : const Color(0xFF9AA0A6),
                                    ),
                                    const SizedBox(width: 6),
                                    Flexible(
                                      child: Text(
                                        widget.mind!.isThinking
                                            ? 'Thinking...'
                                            : widget.mind!.lastThought,
                                        maxLines: _thoughtExpanded ? 3 : 1,
                                        overflow: TextOverflow.ellipsis,
                                        style: const TextStyle(
                                          color: Color(0xFFBDC1C6),
                                          fontSize: 11,
                                          fontWeight: FontWeight.w500,
                                        ),
                                      ),
                                    ),
                                    const SizedBox(width: 4),
                                    Icon(
                                      _thoughtExpanded
                                          ? Icons.expand_less_rounded
                                          : Icons.expand_more_rounded,
                                      size: 14,
                                      color: const Color(0xFF70757A),
                                    ),
                                  ],
                                ),
                                if (_thoughtExpanded) ...<Widget>[
                                  const SizedBox(height: 8),
                                  ...widget.mind!.thoughtHistory.take(4).map(
                                        (entry) => Padding(
                                          padding: const EdgeInsets.only(bottom: 4),
                                          child: Text(
                                            '• $entry',
                                            maxLines: 2,
                                            overflow: TextOverflow.ellipsis,
                                            style: const TextStyle(
                                              color: Color(0xFF9AA0A6),
                                              fontSize: 10.5,
                                              height: 1.3,
                                            ),
                                          ),
                                        ),
                                      ),
                                  const SizedBox(height: 4),
                                  Row(
                                    mainAxisAlignment: MainAxisAlignment.end,
                                    children: <Widget>[
                                      TextButton.icon(
                                        style: TextButton.styleFrom(
                                          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                                          minimumSize: Size.zero,
                                          tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                                        ),
                                        onPressed: widget.mind!.toggleQuietMode,
                                        icon: Icon(
                                          widget.mind!.quietMode
                                              ? Icons.notifications_off_outlined
                                              : Icons.notifications_active_outlined,
                                          size: 13,
                                          color: const Color(0xFF9AA0A6),
                                        ),
                                        label: Text(
                                          widget.mind!.quietMode ? 'Quiet on' : 'Quiet',
                                          style: const TextStyle(fontSize: 10.5, color: Color(0xFF9AA0A6)),
                                        ),
                                      ),
                                      const SizedBox(width: 8),
                                      TextButton.icon(
                                        style: TextButton.styleFrom(
                                          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                                          minimumSize: Size.zero,
                                          tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                                        ),
                                        onPressed: widget.mind!.stopAll,
                                        icon: const Icon(
                                          Icons.stop_circle_outlined,
                                          size: 13,
                                          color: Color(0xFFF28B82),
                                        ),
                                        label: const Text(
                                          'Stop',
                                          style: TextStyle(fontSize: 10.5, color: Color(0xFFF28B82)),
                                        ),
                                      ),
                                    ],
                                  ),
                                ],
                              ],
                            ),
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
                if ((widget.onToggleLive != null && hasKey) ||
                    widget.onToggleSkydive != null ||
                    widget.onToggleBackground != null ||
                    widget.onToggleFloatingOrb != null)
                  Positioned(
                    top: 12,
                    left: 12,
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: <Widget>[
                        if (widget.onToggleBackground != null)
                          IconButton(
                            tooltip: widget.backgroundActive
                                ? 'Stop background listening'
                                : 'Start background listening',
                            onPressed: widget.onToggleBackground,
                            icon: Icon(
                              widget.backgroundActive
                                  ? Icons.hearing_rounded
                                  : Icons.hearing_disabled_rounded,
                              size: 21,
                              color: widget.backgroundActive
                                  ? const Color(0xFF81C995)
                                  : const Color(0xFF9AA0A6),
                            ),
                          ),
                        if (widget.onToggleFloatingOrb != null)
                          IconButton(
                            tooltip: widget.floatingOrbActive
                                ? 'Hide floating orb'
                                : 'Show floating orb over apps',
                            onPressed: widget.onToggleFloatingOrb,
                            icon: Icon(
                              Icons.bubble_chart_rounded,
                              size: 21,
                              color: widget.floatingOrbActive
                                  ? const Color(0xFF7B61FF)
                                  : const Color(0xFF9AA0A6),
                            ),
                          ),
                        if (widget.onToggleLive != null && hasKey)
                          IconButton(
                            tooltip: widget.liveActive ? 'Pause Gemini Live voice' : 'Start Gemini Live voice',
                            onPressed: widget.onToggleLive,
                            icon: Icon(
                              widget.liveActive ? Icons.graphic_eq_rounded : Icons.mic_none_rounded,
                              size: 22,
                              color: widget.liveActive
                                  ? const Color(0xFF8AB4F8)
                                  : const Color(0xFF9AA0A6),
                            ),
                          ),
                        if (widget.onToggleSkydive != null)
                          IconButton(
                            tooltip: widget.skydiveActive
                                ? 'Stop Skydive screen control'
                                : 'Start Skydive screen control',
                            onPressed: widget.onToggleSkydive,
                            icon: Icon(
                              widget.skydiveActive
                                  ? Icons.stop_screen_share_rounded
                                  : Icons.screen_share_rounded,
                              size: 22,
                              color: widget.skydiveActive
                                  ? const Color(0xFF4FC3F7)
                                  : const Color(0xFF9AA0A6),
                            ),
                          ),
                        if (widget.skydiveActive && widget.onCycleSkydiveColor != null)
                          IconButton(
                            tooltip: 'Change overlay color',
                            onPressed: widget.onCycleSkydiveColor,
                            icon: const Icon(
                              Icons.palette_outlined,
                              size: 20,
                              color: Color(0xFF4FC3F7),
                            ),
                          ),
                      ],
                    ),
                  ),
                if (canEditKey || widget.onOpenAccessibilitySettings != null)
                  Positioned(
                    top: 12,
                    right: 12,
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: <Widget>[
                        if (widget.onOpenPermissionsSheet != null ||
                            widget.onOpenAccessibilitySettings != null)
                          IconButton(
                            tooltip: widget.accessibilityEnabled
                                ? 'Permissions & phone control active'
                                : 'Open permissions checklist',
                            onPressed: () {
                              if (widget.onOpenPermissionsSheet != null) {
                                widget.onOpenPermissionsSheet!(context);
                              } else {
                                _openAccessibilitySheet();
                              }
                            },
                            icon: Icon(
                              Icons.accessibility_new_rounded,
                              size: 22,
                              color: widget.accessibilityEnabled
                                  ? const Color(0xFF81C995)
                                  : const Color(0xFF9AA0A6),
                            ),
                          ),
                        if (canEditKey)
                          IconButton(
                            tooltip: 'Gemini API key',
                            onPressed: _openGeminiKeySheet,
                            icon: Icon(
                              Icons.key_rounded,
                              size: 22,
                              color: hasKey
                                  ? const Color(0xFF8AB4F8)
                                  : const Color(0xFF9AA0A6),
                            ),
                          ),
                      ],
                    ),
                  ),
              ],
            );
          },
        ),
      ),
    );
  }
}