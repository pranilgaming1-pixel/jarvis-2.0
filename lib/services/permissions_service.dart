import 'dart:async';

import 'package:flutter/material.dart';
import 'package:permission_handler/permission_handler.dart';

import '../phone/phone_brain.dart';

class PermissionChecklistItem {
  final String id;
  final String title;
  final String description;
  final bool granted;
  final bool isSpecial;

  const PermissionChecklistItem({
    required this.id,
    required this.title,
    required this.description,
    required this.granted,
    required this.isSpecial,
  });
}

class PermissionsService {
  final PhoneBrain phoneBrain;
  Future<void> _requestQueue = Future<void>.value();

  PermissionsService({
    required this.phoneBrain,
  });

  static const List<Permission> _standardPermissions = <Permission>[
    Permission.microphone,
    Permission.camera,
    Permission.bluetoothConnect,
    Permission.notification,
    Permission.contacts,
    Permission.phone,
  ];

  Future<T> _serialized<T>(Future<T> Function() action) {
    final completer = Completer<T>();
    _requestQueue = _requestQueue.then((_) async {
      try {
        completer.complete(await action());
      } catch (err, st) {
        completer.completeError(err, st);
      }
    });
    return completer.future;
  }

  Permission? _standardPermissionForId(String id) {
    switch (id) {
      case 'microphone':
        return Permission.microphone;
      case 'camera':
        return Permission.camera;
      case 'bluetoothConnect':
        return Permission.bluetoothConnect;
      case 'notification':
        return Permission.notification;
      case 'contacts':
        return Permission.contacts;
      case 'phone':
        return Permission.phone;
      default:
        return null;
    }
  }

  /// Requests microphone permission safely through the shared request queue.
  Future<bool> requestMicrophonePermission() {
    return _serialized<bool>(() async {
      if (await Permission.microphone.isGranted) {
        return true;
      }
      final status = await Permission.microphone.request();
      return status.isGranted;
    });
  }

  /// Requests all ungranted Android runtime permissions safely without overlapping calls.
  Future<void> requestAllStandardPermissions() {
    return _serialized<void>(() async {
      final toRequest = <Permission>[];
      for (final perm in _standardPermissions) {
        try {
          if (!await perm.isGranted) {
            toRequest.add(perm);
          }
        } catch (_) {}
      }
      if (toRequest.isEmpty) return;

      try {
        await toRequest.request();
      } catch (_) {
        // Fallback: prompt individually so one unsupported ROM permission never blocks Microphone.
        for (final perm in toRequest) {
          try {
            if (!await perm.isGranted) {
              await perm.request();
            }
          } catch (_) {}
        }
      }
    });
  }

  /// Checks both runtime and special Android permissions for the checklist UI.
  Future<List<PermissionChecklistItem>> checkAllPermissions() async {
    final special = await phoneBrain.getSpecialPermissionStatus();
    final mic = await Permission.microphone.isGranted;
    final cam = await Permission.camera.isGranted;
    final bt = await Permission.bluetoothConnect.isGranted;
    final notif = await Permission.notification.isGranted;
    final contacts = await Permission.contacts.isGranted;
    final phone = await Permission.phone.isGranted;

    return <PermissionChecklistItem>[
      PermissionChecklistItem(
        id: 'microphone',
        title: 'Microphone',
        description: 'Offline wake word, speech recognition, and Live Voice.',
        granted: mic,
        isSpecial: false,
      ),
      PermissionChecklistItem(
        id: 'accessibility',
        title: 'Accessibility Service',
        description: 'Tap, scroll, type, and read screen controls across apps.',
        granted: special['accessibility'] == true,
        isSpecial: true,
      ),
      PermissionChecklistItem(
        id: 'writeSettings',
        title: 'Modify System Settings',
        description: 'Adjust brightness and device sound settings directly.',
        granted: special['writeSettings'] == true,
        isSpecial: true,
      ),
      PermissionChecklistItem(
        id: 'overlay',
        title: 'Display Over Other Apps',
        description: 'Show the floating JARVIS overlay while using other apps.',
        granted: special['overlay'] == true,
        isSpecial: true,
      ),
      PermissionChecklistItem(
        id: 'batteryOptimization',
        title: 'Ignore Battery Optimizations',
        description: 'Keep JARVIS awake reliably in the background.',
        granted: special['batteryOptimization'] == true,
        isSpecial: true,
      ),
      PermissionChecklistItem(
        id: 'camera',
        title: 'Camera & Flashlight',
        description: 'Toggle the rear torch and open camera tasks.',
        granted: cam,
        isSpecial: false,
      ),
      PermissionChecklistItem(
        id: 'bluetoothConnect',
        title: 'Bluetooth Devices',
        description: 'Control Bluetooth headset and accessory settings.',
        granted: bt,
        isSpecial: false,
      ),
      PermissionChecklistItem(
        id: 'notification',
        title: 'Notifications',
        description: 'Background status and reminder notifications.',
        granted: notif,
        isSpecial: false,
      ),
      PermissionChecklistItem(
        id: 'contacts',
        title: 'Contacts',
        description: 'Resolve contact names for calls and drafts.',
        granted: contacts,
        isSpecial: false,
      ),
      PermissionChecklistItem(
        id: 'phone',
        title: 'Phone Calls',
        description: 'Place hands-free phone calls when confirmed.',
        granted: phone,
        isSpecial: false,
      ),
    ];
  }

  /// Requests a standard runtime permission or opens the exact Android Settings screen for a special permission.
  Future<void> openPermissionSetting(String id) async {
    final standardPerm = _standardPermissionForId(id);
    if (standardPerm != null) {
      final status = await _serialized<PermissionStatus>(
        () => standardPerm.request(),
      );
      if (status.isPermanentlyDenied || status.isRestricted) {
        await openAppSettings();
      }
      return;
    }

    switch (id) {
      case 'accessibility':
        await phoneBrain.openAccessibilitySettings();
        return;
      case 'writeSettings':
        await phoneBrain.openWriteSettings();
        return;
      case 'overlay':
        await phoneBrain.openOverlaySettings();
        return;
      case 'batteryOptimization':
        await phoneBrain.requestIgnoreBatteryOptimizations();
        return;
      default:
        await openAppSettings();
        return;
    }
  }

  /// Opens the checklist sheet when any runtime or special permission is still missing.
  Future<void> showChecklistIfAnyMissing(
    BuildContext context, {
    Future<void> Function()? onPermissionsChanged,
  }) async {
    final items = await checkAllPermissions();
    final hasMissing = items.any((item) => !item.granted);
    if (hasMissing && context.mounted) {
      await showPermissionChecklistSheet(
        context,
        onPermissionsChanged: onPermissionsChanged,
      );
    }
  }

  /// Runs on first launch: prompts runtime permissions, then shows checklist if any permission is missing.
  Future<void> requestAllOnFirstLaunch(
    BuildContext context, {
    Future<void> Function()? onPermissionsChanged,
  }) async {
    await requestAllStandardPermissions();
    if (onPermissionsChanged != null) {
      await onPermissionsChanged();
    }
    if (!context.mounted) return;
    await showChecklistIfAnyMissing(
      context,
      onPermissionsChanged: onPermissionsChanged,
    );
  }

  /// Displays a clean Granted / Tap to Enable checklist bottom sheet that auto-refreshes on resume.
  Future<void> showPermissionChecklistSheet(
    BuildContext context, {
    Future<void> Function()? onPermissionsChanged,
  }) async {
    final initialItems = await checkAllPermissions();
    if (!context.mounted) return;

    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: const Color(0xFF1E1F20),
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (sheetContext) {
        return _PermissionChecklistSheet(
          service: this,
          initialItems: initialItems,
          onPermissionsChanged: onPermissionsChanged,
        );
      },
    );
  }
}

class _PermissionChecklistSheet extends StatefulWidget {
  final PermissionsService service;
  final List<PermissionChecklistItem> initialItems;
  final Future<void> Function()? onPermissionsChanged;

  const _PermissionChecklistSheet({
    required this.service,
    required this.initialItems,
    this.onPermissionsChanged,
  });

  @override
  State<_PermissionChecklistSheet> createState() =>
      _PermissionChecklistSheetState();
}

class _PermissionChecklistSheetState extends State<_PermissionChecklistSheet>
    with WidgetsBindingObserver {
  late List<PermissionChecklistItem> _items;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _items = widget.initialItems;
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
    final next = await widget.service.checkAllPermissions();
    if (mounted) {
      setState(() => _items = next);
    }
    if (widget.onPermissionsChanged != null) {
      await widget.onPermissionsChanged!();
    }
  }

  @override
  Widget build(BuildContext context) {
    return SafeArea(
      child: ConstrainedBox(
        constraints: BoxConstraints(
          maxHeight: MediaQuery.of(context).size.height * 0.78,
        ),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(20, 18, 20, 18),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              Row(
                children: <Widget>[
                  const Expanded(
                    child: Text(
                      'Android Permissions',
                      style: TextStyle(
                        color: Color(0xFFE3E3E3),
                        fontSize: 18,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                  TextButton(
                    onPressed: () async {
                      await widget.service.requestAllStandardPermissions();
                      await _refresh();
                    },
                    child: const Text('Grant All'),
                  ),
                ],
              ),
              const SizedBox(height: 6),
              Flexible(
                child: ListView.separated(
                  shrinkWrap: true,
                  itemCount: _items.length,
                  separatorBuilder: (_, __) => const Divider(
                    color: Color(0xFF2D2E30),
                    height: 1,
                  ),
                  itemBuilder: (_, index) {
                    final item = _items[index];
                    return ListTile(
                      contentPadding: const EdgeInsets.symmetric(vertical: 4),
                      title: Text(
                        item.title,
                        style: const TextStyle(
                          color: Color(0xFFE3E3E3),
                          fontSize: 14,
                          fontWeight: FontWeight.w500,
                        ),
                      ),
                      subtitle: Text(
                        item.description,
                        style: const TextStyle(
                          color: Color(0xFF9AA0A6),
                          fontSize: 12,
                        ),
                      ),
                      trailing: TextButton(
                        onPressed: () async {
                          await widget.service.openPermissionSetting(item.id);
                          await Future<void>.delayed(
                            const Duration(milliseconds: 350),
                          );
                          await _refresh();
                        },
                        child: Text(
                          item.granted ? 'Granted' : 'Tap to Enable',
                          style: TextStyle(
                            color: item.granted
                                ? const Color(0xFF81C995)
                                : const Color(0xFF8AB4F8),
                            fontSize: 12,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                    );
                  },
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}