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

  const PermissionsService({
    required this.phoneBrain,
  });

  /// Requests all standard Android runtime permissions in one clean onboarding batch.
  Future<void> requestAllStandardPermissions() async {
    await <Permission>[
      Permission.microphone,
      Permission.camera,
      Permission.bluetoothConnect,
      Permission.notification,
      Permission.contacts,
      Permission.phone,
    ].request();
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
        id: 'microphone',
        title: 'Microphone',
        description: 'Offline wake word, speech recognition, and Live Voice.',
        granted: mic,
        isSpecial: false,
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

  /// Opens the exact Android Settings screen for a special permission item.
  Future<void> openPermissionSetting(String id) async {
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

  /// Runs on first launch: prompts runtime permissions, then shows checklist if any special permission is missing.
  Future<void> requestAllOnFirstLaunch(BuildContext context) async {
    await requestAllStandardPermissions();
    final items = await checkAllPermissions();
    final hasMissingSpecial = items.any((item) => item.isSpecial && !item.granted);
    if (hasMissingSpecial && context.mounted) {
      await showPermissionChecklistSheet(context);
    }
  }

  /// Displays a clean Granted / Tap to Enable checklist bottom sheet.
  Future<void> showPermissionChecklistSheet(BuildContext context) async {
    var items = await checkAllPermissions();
    if (!context.mounted) return;

    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: const Color(0xFF1E1F20),
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (sheetContext) {
        return StatefulBuilder(
          builder: (ctx, setModalState) {
            Future<void> refresh() async {
              final next = await checkAllPermissions();
              setModalState(() => items = next);
            }

            return SafeArea(
              child: ConstrainedBox(
                constraints: BoxConstraints(
                  maxHeight: MediaQuery.of(ctx).size.height * 0.78,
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
                              await requestAllStandardPermissions();
                              await refresh();
                            },
                            child: const Text('Grant All'),
                          ),
                        ],
                      ),
                      const SizedBox(height: 6),
                      Flexible(
                        child: ListView.separated(
                          shrinkWrap: true,
                          itemCount: items.length,
                          separatorBuilder: (_, __) => const Divider(
                            color: Color(0xFF2D2E30),
                            height: 1,
                          ),
                          itemBuilder: (_, index) {
                            final item = items[index];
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
                                  await openPermissionSetting(item.id);
                                  await Future<void>.delayed(const Duration(milliseconds: 500));
                                  await refresh();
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
          },
        );
      },
    );
  }
}