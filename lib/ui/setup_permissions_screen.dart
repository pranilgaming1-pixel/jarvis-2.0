import 'dart:async';

import 'package:flutter/material.dart';

import '../phone/phone_brain.dart';
import '../services/permissions_service.dart';

/// Guided full-screen "Setup Permissions" checklist screen covering:
///  a) Display over other apps (ACTION_MANAGE_OVERLAY_PERMISSION)
///  b) Accessibility Service (ACTION_ACCESSIBILITY_SETTINGS)
///  c) Battery / Unrestricted background usage
///  d) Notifications & Microphone
/// plus live Background Listening and Floating Orb Overlay toggles.
class SetupPermissionsScreen extends StatefulWidget {
  final PermissionsService permissionsService;
  final PhoneBrain phoneBrain;
  final bool backgroundActive;
  final bool floatingOrbActive;
  final Future<void> Function(bool enabled) onToggleBackground;
  final Future<void> Function(bool enabled) onToggleFloatingOrb;
  final Future<void> Function()? onPermissionsChanged;

  const SetupPermissionsScreen({
    super.key,
    required this.permissionsService,
    required this.phoneBrain,
    required this.backgroundActive,
    required this.floatingOrbActive,
    required this.onToggleBackground,
    required this.onToggleFloatingOrb,
    this.onPermissionsChanged,
  });

  @override
  State<SetupPermissionsScreen> createState() => _SetupPermissionsScreenState();
}

class _SetupPermissionsScreenState extends State<SetupPermissionsScreen>
    with WidgetsBindingObserver {
  List<PermissionChecklistItem> _items = const <PermissionChecklistItem>[];
  bool _loading = true;
  late bool _bgActive;
  late bool _orbActive;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _bgActive = widget.backgroundActive;
    _orbActive = widget.floatingOrbActive;
    unawaited(_refresh());
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      unawaited(_refresh());
    }
  }

  Future<void> _refresh() async {
    final items = await widget.permissionsService.checkAllPermissions();
    final bg = await widget.phoneBrain.isBackgroundListeningActive();
    final orb = await widget.phoneBrain.isFloatingOrbActive();
    if (!mounted) return;
    setState(() {
      _items = items;
      _bgActive = bg;
      _orbActive = orb;
      _loading = false;
    });
    if (widget.onPermissionsChanged != null) {
      await widget.onPermissionsChanged!();
    }
  }

  PermissionChecklistItem? _findById(String id) {
    for (final item in _items) {
      if (item.id == id) return item;
    }
    return null;
  }

  Future<void> _handleOpenSetting(String id) async {
    if (id == 'notification') {
      await widget.permissionsService.openPermissionSetting('notification');
      final next = _findById('notification');
      if (next != null && !next.granted) {
        await widget.phoneBrain.openNotificationSettings();
      }
    } else {
      await widget.permissionsService.openPermissionSetting(id);
    }
    await Future<void>.delayed(const Duration(milliseconds: 300));
    await _refresh();
  }

  Future<void> _handleBackgroundToggle(bool value) async {
    final micGranted = _findById('microphone')?.granted == true;
    if (value && !micGranted) {
      await widget.permissionsService.openPermissionSetting('microphone');
      await _refresh();
      return;
    }
    await widget.onToggleBackground(value);
    await _refresh();
  }

  Future<void> _handleOrbToggle(bool value) async {
    final overlayGranted = _findById('overlay')?.granted == true;
    if (value && !overlayGranted) {
      await widget.phoneBrain.openOverlaySettings();
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Enable "Display over other apps" first, then turn on the Floating Orb.'),
            backgroundColor: Color(0xFF282A2D),
          ),
        );
      }
      return;
    }
    await widget.onToggleFloatingOrb(value);
    await _refresh();
  }

  @override
  Widget build(BuildContext context) {
    final coreIds = const <String>[
      'overlay',
      'accessibility',
      'batteryOptimization',
      'notification',
      'microphone',
    ];
    final coreItems = coreIds
        .map(_findById)
        .whereType<PermissionChecklistItem>()
        .toList();
    final extraItems = _items
        .where((item) => !coreIds.contains(item.id))
        .toList();

    final grantedCore = coreItems.where((i) => i.granted).length;
    final totalCore = coreItems.length;

    return Scaffold(
      backgroundColor: const Color(0xFF131314),
      appBar: AppBar(
        backgroundColor: const Color(0xFF131314),
        foregroundColor: const Color(0xFFE3E3E3),
        elevation: 0,
        title: const Text(
          'Setup Permissions',
          style: TextStyle(fontSize: 18, fontWeight: FontWeight.w600),
        ),
        actions: <Widget>[
          TextButton(
            onPressed: () async {
              await widget.permissionsService.requestAllStandardPermissions();
              await _refresh();
            },
            child: const Text(
              'Grant All',
              style: TextStyle(color: Color(0xFF8AB4F8)),
            ),
          ),
        ],
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : RefreshIndicator(
              onRefresh: _refresh,
              child: ListView(
                padding: const EdgeInsets.fromLTRB(16, 8, 16, 28),
                children: <Widget>[
                  _ProgressBanner(granted: grantedCore, total: totalCore),
                  const SizedBox(height: 16),
                  const _SectionHeader('Background & Floating Orb'),
                  const SizedBox(height: 8),
                  _ToggleCard(
                    icon: Icons.hearing_rounded,
                    title: 'Background Listening',
                    subtitle: 'Keep JARVIS ready with a persistent notification when you leave the app or lock the screen.',
                    value: _bgActive,
                    onChanged: _handleBackgroundToggle,
                  ),
                  const SizedBox(height: 8),
                  _ToggleCard(
                    icon: Icons.bubble_chart_rounded,
                    title: 'Floating Orb Overlay',
                    subtitle: 'Show a draggable glowing JARVIS button on top of any app to summon instantly.',
                    value: _orbActive,
                    onChanged: _handleOrbToggle,
                  ),
                  const SizedBox(height: 20),
                  const _SectionHeader('Required System Permissions'),
                  const SizedBox(height: 8),
                  ...coreItems.map(
                    (item) => Padding(
                      padding: const EdgeInsets.only(bottom: 10),
                      child: _PermissionCard(
                        item: item,
                        hint: _hintForItem(item.id),
                        onTap: () => _handleOpenSetting(item.id),
                      ),
                    ),
                  ),
                  const SizedBox(height: 12),
                  const _BatteryTipCard(),
                  if (extraItems.isNotEmpty) ...<Widget>[
                    const SizedBox(height: 20),
                    const _SectionHeader('Additional Phone Controls'),
                    const SizedBox(height: 8),
                    ...extraItems.map(
                      (item) => Padding(
                        padding: const EdgeInsets.only(bottom: 8),
                        child: _PermissionCard(
                          item: item,
                          hint: '',
                          onTap: () => _handleOpenSetting(item.id),
                        ),
                      ),
                    ),
                  ],
                ],
              ),
            ),
    );
  }

  String _hintForItem(String id) {
    switch (id) {
      case 'overlay':
        return 'Opens Display over other apps settings (required for Floating Orb & Skydive HUD).';
      case 'accessibility':
        return 'Turn on "JARVIS Accessibility Control" for Back, Home, Recents, Screenshot, scroll & tap.';
      case 'batteryOptimization':
        return 'Set Battery to Unrestricted so Android does not kill background listening.';
      case 'notification':
        return 'Needed for the persistent foreground notification and Start/Stop controls.';
      case 'microphone':
        return 'Needed for wake word, offline speech, and Gemini Live voice.';
      default:
        return '';
    }
  }
}

class _ProgressBanner extends StatelessWidget {
  final int granted;
  final int total;

  const _ProgressBanner({required this.granted, required this.total});

  @override
  Widget build(BuildContext context) {
    final allReady = total > 0 && granted == total;
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: allReady ? const Color(0xFF17261B) : const Color(0xFF1E1F20),
        borderRadius: BorderRadius.circular(14),
        border: Border.all(
          color: allReady
              ? const Color(0xFF81C995).withValues(alpha: 0.45)
              : const Color(0xFF3C4043),
        ),
      ),
      child: Row(
        children: <Widget>[
          Icon(
            allReady ? Icons.verified_rounded : Icons.security_rounded,
            color: allReady ? const Color(0xFF81C995) : const Color(0xFF8AB4F8),
            size: 24,
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Text(
                  allReady ? 'All core permissions ready' : '$granted of $total core permissions enabled',
                  style: const TextStyle(
                    color: Color(0xFFE3E3E3),
                    fontSize: 14,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  allReady
                      ? 'Background listening, floating orb, and phone-wide controls are ready.'
                      : 'Tap any item below to open its exact Android system settings page.',
                  style: const TextStyle(
                    color: Color(0xFF9AA0A6),
                    fontSize: 12,
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _SectionHeader extends StatelessWidget {
  final String title;

  const _SectionHeader(this.title);

  @override
  Widget build(BuildContext context) {
    return Text(
      title.toUpperCase(),
      style: const TextStyle(
        color: Color(0xFF9AA0A6),
        fontSize: 11,
        fontWeight: FontWeight.w700,
        letterSpacing: 1.1,
      ),
    );
  }
}

class _ToggleCard extends StatelessWidget {
  final IconData icon;
  final String title;
  final String subtitle;
  final bool value;
  final ValueChanged<bool> onChanged;

  const _ToggleCard({
    required this.icon,
    required this.title,
    required this.subtitle,
    required this.value,
    required this.onChanged,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
      decoration: BoxDecoration(
        color: const Color(0xFF1E1F20),
        borderRadius: BorderRadius.circular(14),
        border: Border.all(
          color: value
              ? const Color(0xFF7B61FF).withValues(alpha: 0.5)
              : const Color(0xFF2D2E30),
        ),
      ),
      child: Row(
        children: <Widget>[
          Icon(
            icon,
            color: value ? const Color(0xFF8AB4F8) : const Color(0xFF9AA0A6),
            size: 22,
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Text(
                  title,
                  style: const TextStyle(
                    color: Color(0xFFE3E3E3),
                    fontSize: 14,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  subtitle,
                  style: const TextStyle(
                    color: Color(0xFF9AA0A6),
                    fontSize: 12,
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(width: 8),
          Switch(
            value: value,
            activeColor: const Color(0xFF8AB4F8),
            onChanged: onChanged,
          ),
        ],
      ),
    );
  }
}

class _PermissionCard extends StatelessWidget {
  final PermissionChecklistItem item;
  final String hint;
  final VoidCallback onTap;

  const _PermissionCard({
    required this.item,
    required this.hint,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: const Color(0xFF1E1F20),
        borderRadius: BorderRadius.circular(14),
        border: Border.all(
          color: item.granted
              ? const Color(0xFF81C995).withValues(alpha: 0.35)
              : const Color(0xFF2D2E30),
        ),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.center,
        children: <Widget>[
          Icon(
            item.granted ? Icons.check_circle_rounded : Icons.error_outline_rounded,
            color: item.granted ? const Color(0xFF81C995) : const Color(0xFFF28B82),
            size: 20,
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Text(
                  item.title,
                  style: const TextStyle(
                    color: Color(0xFFE3E3E3),
                    fontSize: 14,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  hint.isNotEmpty ? hint : item.description,
                  style: const TextStyle(
                    color: Color(0xFF9AA0A6),
                    fontSize: 12,
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(width: 8),
          FilledButton.tonal(
            style: FilledButton.styleFrom(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
              backgroundColor: item.granted
                  ? const Color(0xFF1E3224)
                  : const Color(0xFF2A3242),
              foregroundColor: item.granted
                  ? const Color(0xFF81C995)
                  : const Color(0xFF8AB4F8),
            ),
            onPressed: onTap,
            child: Text(
              item.granted ? 'Enabled' : 'Open',
              style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
            ),
          ),
        ],
      ),
    );
  }
}

class _BatteryTipCard extends StatelessWidget {
  const _BatteryTipCard();

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: const Color(0xFF1A1D24),
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: const Color(0xFF333B4D)),
      ),
      child: const Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Icon(Icons.battery_saver_rounded, color: Color(0xFFFDD663), size: 20),
          SizedBox(width: 10),
          Expanded(
            child: Text(
              'Tip for Android 14–16 & custom ROMs (Samsung, Xiaomi, OnePlus, Vivo): '
              'set JARVIS Battery usage to "Unrestricted" and allow Auto-start so the OS does not kill background listening or the Floating Orb.',
              style: TextStyle(color: Color(0xFFBDC1C6), fontSize: 12, height: 1.38),
            ),
          ),
        ],
      ),
    );
  }
}
