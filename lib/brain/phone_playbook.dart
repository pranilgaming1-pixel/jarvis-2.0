import 'dart:convert';

import 'package:flutter/foundation.dart';

import 'jarvis_database.dart';

class PhoneSkillEntry {
  final String intentKey;
  final String description;
  final List<Map<String, String>> steps;

  const PhoneSkillEntry({
    required this.intentKey,
    required this.description,
    required this.steps,
  });

  String get stepsJson => json.encode(steps);
}

class PhonePlaybook {
  static const List<PhoneSkillEntry> builtInSkills = <PhoneSkillEntry>[
    PhoneSkillEntry(
      intentKey: 'open_wifi_settings',
      description: 'Open Wi-Fi settings via Settings.ACTION_WIFI_SETTINGS with UI fallback.',
      steps: <Map<String, String>>[
        <String, String>{'action': 'open_setting', 'target': 'wifi'},
      ],
    ),
    PhoneSkillEntry(
      intentKey: 'open_bluetooth_settings',
      description: 'Open Bluetooth settings via Settings.ACTION_BLUETOOTH_SETTINGS.',
      steps: <Map<String, String>>[
        <String, String>{'action': 'open_setting', 'target': 'bluetooth'},
      ],
    ),
    PhoneSkillEntry(
      intentKey: 'open_hotspot_settings',
      description: 'Open Hotspot & tethering settings with Wireless settings fallback.',
      steps: <Map<String, String>>[
        <String, String>{'action': 'open_setting', 'target': 'hotspot'},
      ],
    ),
    PhoneSkillEntry(
      intentKey: 'open_mobile_data_settings',
      description: 'Open Mobile Data / Cellular settings.',
      steps: <Map<String, String>>[
        <String, String>{'action': 'open_setting', 'target': 'mobile_data'},
      ],
    ),
    PhoneSkillEntry(
      intentKey: 'open_airplane_mode_settings',
      description: 'Open Airplane Mode settings via Settings.ACTION_AIRPLANE_MODE_SETTINGS.',
      steps: <Map<String, String>>[
        <String, String>{'action': 'open_setting', 'target': 'airplane_mode'},
      ],
    ),
    PhoneSkillEntry(
      intentKey: 'open_display_settings',
      description: 'Open Display & brightness settings via Settings.ACTION_DISPLAY_SETTINGS.',
      steps: <Map<String, String>>[
        <String, String>{'action': 'open_setting', 'target': 'display'},
      ],
    ),
    PhoneSkillEntry(
      intentKey: 'open_battery_settings',
      description: 'Open Battery settings.',
      steps: <Map<String, String>>[
        <String, String>{'action': 'open_setting', 'target': 'battery'},
      ],
    ),
    PhoneSkillEntry(
      intentKey: 'open_sound_settings',
      description: 'Open Sound & vibration settings via Settings.ACTION_SOUND_SETTINGS.',
      steps: <Map<String, String>>[
        <String, String>{'action': 'open_setting', 'target': 'sound'},
      ],
    ),
    PhoneSkillEntry(
      intentKey: 'open_apps_settings',
      description: 'Open Installed Apps settings via Settings.ACTION_APPLICATION_SETTINGS.',
      steps: <Map<String, String>>[
        <String, String>{'action': 'open_setting', 'target': 'apps'},
      ],
    ),
    PhoneSkillEntry(
      intentKey: 'open_notifications',
      description: 'Pull down the Android notification shade.',
      steps: <Map<String, String>>[
        <String, String>{'action': 'global', 'target': 'notifications'},
      ],
    ),
    PhoneSkillEntry(
      intentKey: 'open_quick_settings',
      description: 'Open Android Quick Settings tiles.',
      steps: <Map<String, String>>[
        <String, String>{'action': 'global', 'target': 'quick_settings'},
      ],
    ),
    PhoneSkillEntry(
      intentKey: 'take_screenshot',
      description: 'Capture a screenshot using AccessibilityService global action.',
      steps: <Map<String, String>>[
        <String, String>{'action': 'global', 'target': 'screenshot'},
      ],
    ),
    PhoneSkillEntry(
      intentKey: 'go_home',
      description: 'Return to the Android home screen.',
      steps: <Map<String, String>>[
        <String, String>{'action': 'global', 'target': 'home'},
      ],
    ),
    PhoneSkillEntry(
      intentKey: 'go_back',
      description: 'Navigate back one screen.',
      steps: <Map<String, String>>[
        <String, String>{'action': 'global', 'target': 'back'},
      ],
    ),
    PhoneSkillEntry(
      intentKey: 'open_recents',
      description: 'Open the recent apps overview switcher.',
      steps: <Map<String, String>>[
        <String, String>{'action': 'global', 'target': 'recents'},
      ],
    ),
    PhoneSkillEntry(
      intentKey: 'set_alarm',
      description: 'Open the Android Clock alarms screen to set or review an alarm.',
      steps: <Map<String, String>>[
        <String, String>{'action': 'open_setting', 'target': 'alarm'},
      ],
    ),
    PhoneSkillEntry(
      intentKey: 'open_camera',
      description: 'Launch the device Camera app.',
      steps: <Map<String, String>>[
        <String, String>{'action': 'open_app', 'target': 'camera'},
      ],
    ),
    PhoneSkillEntry(
      intentKey: 'toggle_flashlight',
      description: 'Toggle the rear camera torch via Camera2 API.',
      steps: <Map<String, String>>[
        <String, String>{'action': 'command', 'target': 'turn on flashlight'},
      ],
    ),
    PhoneSkillEntry(
      intentKey: 'adjust_volume',
      description: 'Raise, lower, or mute media volume via AudioManager.',
      steps: <Map<String, String>>[
        <String, String>{'action': 'command', 'target': 'volume up'},
      ],
    ),
    PhoneSkillEntry(
      intentKey: 'open_app_by_name',
      description: 'Launch any installed app by fuzzy name match.',
      steps: <Map<String, String>>[
        <String, String>{'action': 'open_app', 'target': '<app_name>'},
      ],
    ),
    PhoneSkillEntry(
      intentKey: 'search_inside_app',
      description: 'Tap the visible Search button, type the query, and submit.',
      steps: <Map<String, String>>[
        <String, String>{'action': 'tap_text', 'target': 'Search'},
        <String, String>{'action': 'type_text', 'target': '<query>'},
      ],
    ),
    PhoneSkillEntry(
      intentKey: 'type_in_focused_field',
      description: 'Insert text into the focused or first editable EditText node.',
      steps: <Map<String, String>>[
        <String, String>{'action': 'type_text', 'target': '<text>'},
      ],
    ),
    PhoneSkillEntry(
      intentKey: 'scroll_down',
      description: 'Swipe down to reveal lower screen content.',
      steps: <Map<String, String>>[
        <String, String>{'action': 'scroll', 'target': 'down'},
      ],
    ),
    PhoneSkillEntry(
      intentKey: 'scroll_up',
      description: 'Swipe up to reveal higher screen content.',
      steps: <Map<String, String>>[
        <String, String>{'action': 'scroll', 'target': 'up'},
      ],
    ),
    PhoneSkillEntry(
      intentKey: 'tap_visible_text',
      description: 'Tap any button or row matching visible text or contentDescription.',
      steps: <Map<String, String>>[
        <String, String>{'action': 'tap_text', 'target': '<label>'},
      ],
    ),
    PhoneSkillEntry(
      intentKey: 'set_brightness',
      description: 'Set screen brightness directly (0-100%) or toggle auto-brightness.',
      steps: <Map<String, String>>[
        <String, String>{'action': 'command', 'target': 'set brightness to 50'},
      ],
    ),
    PhoneSkillEntry(
      intentKey: 'set_volume_percent',
      description: 'Set media, ring, alarm, notification, or call volume directly (0-100%).',
      steps: <Map<String, String>>[
        <String, String>{'action': 'command', 'target': 'set volume to 50'},
      ],
    ),
    PhoneSkillEntry(
      intentKey: 'set_ringer_mode',
      description: 'Switch phone ringer between normal, vibrate, and silent modes.',
      steps: <Map<String, String>>[
        <String, String>{'action': 'command', 'target': 'vibrate mode'},
      ],
    ),
    PhoneSkillEntry(
      intentKey: 'set_auto_rotate',
      description: 'Enable or disable screen auto-rotation directly.',
      steps: <Map<String, String>>[
        <String, String>{'action': 'command', 'target': 'turn on auto rotate'},
      ],
    ),
    PhoneSkillEntry(
      intentKey: 'set_timer',
      description: 'Start a countdown timer via Android AlarmClock.ACTION_SET_TIMER.',
      steps: <Map<String, String>>[
        <String, String>{'action': 'command', 'target': 'set timer for 5 minutes'},
      ],
    ),
    PhoneSkillEntry(
      intentKey: 'dial_number',
      description: 'Open the Android dialer pre-filled with a phone number.',
      steps: <Map<String, String>>[
        <String, String>{'action': 'command', 'target': 'dial <number>'},
      ],
    ),
    PhoneSkillEntry(
      intentKey: 'open_nfc_settings',
      description: 'Open NFC settings via Settings.ACTION_NFC_SETTINGS.',
      steps: <Map<String, String>>[
        <String, String>{'action': 'open_setting', 'target': 'nfc'},
      ],
    ),
    PhoneSkillEntry(
      intentKey: 'open_cast_settings',
      description: 'Open Cast / wireless display settings.',
      steps: <Map<String, String>>[
        <String, String>{'action': 'open_setting', 'target': 'cast'},
      ],
    ),
    PhoneSkillEntry(
      intentKey: 'open_vpn_settings',
      description: 'Open VPN settings via Settings.ACTION_VPN_SETTINGS.',
      steps: <Map<String, String>>[
        <String, String>{'action': 'open_setting', 'target': 'vpn'},
      ],
    ),
  ];

  const PhonePlaybook();

  /// Idempotently seeds built-in Android navigation recipes into SQLite phone_skills.
  Future<void> seedDefaults() async {
    for (final skill in builtInSkills) {
      await JarvisDatabase.savePhoneSkill(
        intentKey: skill.intentKey,
        description: skill.description,
        stepsJson: skill.stepsJson,
        ignoreIfExists: true,
      );
    }
    debugPrint('PLAYBOOK_SEEDED: count=${builtInSkills.length}');
  }

  /// Maps natural user phrasing to a direct Android Settings Intent key.
  String? matchSettingKey(String rawNorm) {
    final norm = rawNorm.trim().toLowerCase().replaceAll(RegExp(r'\s+'), ' ');
    if (norm.isEmpty) return null;
    if (RegExp(r'^(?:what|who|why|when|where|how|define|explain|tell me about)\b')
        .hasMatch(norm)) {
      return null;
    }
    if (RegExp(r'\b(wi[\s-]?fi|wireless network)\b').hasMatch(norm)) return 'wifi';
    if (RegExp(r'\bbluetooth\b').hasMatch(norm)) return 'bluetooth';
    if (RegExp(r'\b(hotspot|tether|tethering)\b').hasMatch(norm)) return 'hotspot';
    if (RegExp(r'\b(mobile data|cellular|data roaming)\b').hasMatch(norm)) return 'mobile_data';
    if (RegExp(r'\b(airplane mode|flight mode)\b').hasMatch(norm)) return 'airplane_mode';
    if (RegExp(r'\b(display|brightness|dark mode|screen settings)\b').hasMatch(norm)) {
      return 'display';
    }
    if (RegExp(r'\b(battery settings|power saver|open battery)\b').hasMatch(norm)) {
      return 'battery';
    }
    if (RegExp(r'\b(sound settings|ring volume|vibration settings|open sound)\b').hasMatch(norm)) {
      return 'sound';
    }
    if (RegExp(r'\b(apps settings|app settings|installed apps|manage apps)\b').hasMatch(norm)) {
      return 'apps';
    }
    if (RegExp(r'\b(set (?:an )?alarm|open alarm|alarms|timer)\b').hasMatch(norm)) return 'alarm';
    if (RegExp(r'\bnfc\b').hasMatch(norm)) return 'nfc';
    if (RegExp(r'\b(cast|screen mirror|mirroring)\b').hasMatch(norm)) return 'cast';
    if (RegExp(r'\bvpn\b').hasMatch(norm)) return 'vpn';
    if (RegExp(r'\bopen settings\b').hasMatch(norm)) return 'settings';
    return null;
  }

  /// Persists a newly discovered multi-step workflow into phone_skills.
  Future<void> saveLearnedSkill({
    required String intentKey,
    required String description,
    required String stepsJson,
  }) async {
    await JarvisDatabase.savePhoneSkill(
      intentKey: intentKey,
      description: description,
      stepsJson: stepsJson,
      ignoreIfExists: false,
    );
  }

  /// Formats top saved phone_skills for Gemini Live systemInstruction injection.
  Future<String> buildPlaybookSummary({int limit = 16}) async {
    try {
      final rows = await JarvisDatabase.getAllPhoneSkills(limit: limit);
      if (rows.isEmpty) return '';
      final buffer = StringBuffer('Available Android phone_skills playbook (prefer these first):');
      for (final row in rows) {
        final key = (row['intent_key'] ?? '').toString();
        final desc = (row['description'] ?? '').toString();
        final hits = row['success_count'] ?? 0;
        if (key.isNotEmpty) {
          buffer.writeln();
          buffer.write('- $key ($hits ok): $desc');
        }
      }
      return buffer.toString();
    } catch (err) {
      debugPrint('PLAYBOOK_ERR: summary=$err');
      return '';
    }
  }
}