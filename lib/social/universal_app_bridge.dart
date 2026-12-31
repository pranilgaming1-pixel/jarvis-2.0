import 'package:flutter/services.dart';

class UniversalAppBridge {
  static const MethodChannel _channel = MethodChannel('com.jarvis.app/social');

  static const Map<String, String> fuzzyAliases = <String, String>{
    'insta': 'com.instagram.android',
    'instagram': 'com.instagram.android',
    'fb': 'com.facebook.katana',
    'facebook': 'com.facebook.katana',
    'messenger': 'com.facebook.orca',
    'wa': 'com.whatsapp',
    'whatsapp': 'com.whatsapp',
    'yt': 'com.google.android.youtube',
    'youtube': 'com.google.android.youtube',
    'tt': 'com.zhiliaoapp.musically',
    'tiktok': 'com.zhiliaoapp.musically',
    'discord': 'com.discord',
    'x': 'com.twitter.android',
    'twitter': 'com.twitter.android',
    'spotify': 'com.spotify.music',
    'gmail': 'com.google.android.gm',
    'mail': 'com.google.android.gm',
    'email': 'com.google.android.gm',
    'chrome': 'com.android.chrome',
    'browser': 'com.android.chrome',
    'maps': 'com.google.android.apps.maps',
    'googlemaps': 'com.google.android.apps.maps',
    'calendar': 'com.google.android.calendar',
    'calculator': 'com.google.android.calculator',
    'calc': 'com.google.android.calculator',
    'clock': 'com.google.android.deskclock',
    'alarm': 'com.google.android.deskclock',
    'timer': 'com.google.android.deskclock',
    'contacts': 'com.google.android.contacts',
    'phone': 'com.google.android.dialer',
    'dialer': 'com.google.android.dialer',
    'messages': 'com.google.android.apps.messaging',
    'sms': 'com.google.android.apps.messaging',
    'photos': 'com.google.android.apps.photos',
    'gallery': 'com.google.android.apps.photos',
    'files': 'com.google.android.apps.nbu.files',
    'playstore': 'com.android.vending',
    'telegram': 'org.telegram.messenger',
    'snapchat': 'com.snapchat.android',
    'snap': 'com.snapchat.android',
    'reddit': 'com.reddit.frontpage',
    'linkedin': 'com.linkedin.android',
    'netflix': 'com.netflix.mediaclient',
    'zoom': 'us.zoom.videomeetings',
    'slack': 'com.Slack',
    'notes': 'com.google.android.keep',
    'keep': 'com.google.android.keep',
    'drive': 'com.google.android.apps.docs',
    'music': 'com.google.android.apps.youtube.music',
    'weather': 'com.google.android.apps.weather',
    'settings': 'com.android.settings',
    'camera': 'com.android.camera',
  };

  Future<bool> openPackage(String packageOrAlias) async {
    final pkg = fuzzyAliases[packageOrAlias.toLowerCase().trim()] ?? packageOrAlias;
    final ok = await _channel.invokeMethod<bool>('openPackage', <String, dynamic>{
      'packageName': pkg,
    });
    return ok ?? false;
  }

  Future<bool> waitForPackage(
    String packageOrAlias, {
    int timeoutMs = 4500,
  }) async {
    final pkg = fuzzyAliases[packageOrAlias.toLowerCase().trim()] ?? packageOrAlias;
    final ok = await _channel.invokeMethod<bool>('waitForPackage', <String, dynamic>{
      'packageName': pkg,
      'timeoutMs': timeoutMs,
    });
    return ok ?? false;
  }

  Future<List<Map<String, dynamic>>> dumpUiNodes() async {
    final raw = await _channel.invokeMethod<List<dynamic>>('dumpUiNodes');
    if (raw == null) return <Map<String, dynamic>>[];
    return raw.whereType<Map<dynamic, dynamic>>().map((e) => Map<String, dynamic>.from(e)).toList();
  }

  Future<bool> clickNodeByText(String text) async {
    final ok = await _channel.invokeMethod<bool>('clickNodeByText', <String, dynamic>{
      'text': text,
    });
    return ok ?? false;
  }

  Future<bool> typeText(String text) async {
    final ok = await _channel.invokeMethod<bool>('typeText', <String, dynamic>{
      'text': text,
    });
    return ok ?? false;
  }

  Future<bool> scrollScreen({String direction = 'down'}) async {
    final ok = await _channel.invokeMethod<bool>('scrollScreen', <String, dynamic>{
      'direction': direction,
    });
    return ok ?? false;
  }
}