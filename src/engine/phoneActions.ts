export interface PhoneAppEntry {
  id: string;
  label: string;
  pkg: string;
  scheme?: string;
  webUrl?: string;
  category: 'Social' | 'Media' | 'Google' | 'System' | 'Work';
  aliases: string[];
}

export interface PhoneSettingEntry {
  id: string;
  label: string;
  action: string;
  description: string;
  aliases: string[];
}

export interface PhoneActionResult {
  id: string;
  kind: 'app' | 'setting' | 'hardware' | 'dial' | 'sms' | 'url';
  title: string;
  detail: string;
  launchUrl?: string;
  fallbackUrl?: string;
  status: 'launched' | 'ready' | 'done' | 'unsupported';
  timestamp: number;
}

export const PHONE_APPS: PhoneAppEntry[] = [
  { id: 'whatsapp', label: 'WhatsApp', pkg: 'com.whatsapp', scheme: 'whatsapp://send', webUrl: 'https://web.whatsapp.com/', category: 'Social', aliases: ['wa', 'whats app'] },
  { id: 'youtube', label: 'YouTube', pkg: 'com.google.android.youtube', scheme: 'vnd.youtube://', webUrl: 'https://m.youtube.com/', category: 'Media', aliases: ['yt', 'you tube'] },
  { id: 'instagram', label: 'Instagram', pkg: 'com.instagram.android', scheme: 'instagram://app', webUrl: 'https://www.instagram.com/', category: 'Social', aliases: ['ig', 'insta'] },
  { id: 'facebook', label: 'Facebook', pkg: 'com.facebook.katana', scheme: 'fb://feed', webUrl: 'https://m.facebook.com/', category: 'Social', aliases: ['fb'] },
  { id: 'messenger', label: 'Messenger', pkg: 'com.facebook.orca', scheme: 'fb-messenger://', webUrl: 'https://www.messenger.com/', category: 'Social', aliases: [] },
  { id: 'telegram', label: 'Telegram', pkg: 'org.telegram.messenger', scheme: 'tg://', webUrl: 'https://web.telegram.org/', category: 'Social', aliases: ['tg'] },
  { id: 'snapchat', label: 'Snapchat', pkg: 'com.snapchat.android', scheme: 'snapchat://', webUrl: 'https://web.snapchat.com/', category: 'Social', aliases: ['snap'] },
  { id: 'tiktok', label: 'TikTok', pkg: 'com.zhiliaoapp.musically', webUrl: 'https://www.tiktok.com/', category: 'Social', aliases: ['tt'] },
  { id: 'x', label: 'X', pkg: 'com.twitter.android', scheme: 'twitter://timeline', webUrl: 'https://x.com/', category: 'Social', aliases: ['twitter'] },
  { id: 'discord', label: 'Discord', pkg: 'com.discord', scheme: 'discord://', webUrl: 'https://discord.com/app', category: 'Social', aliases: [] },
  { id: 'reddit', label: 'Reddit', pkg: 'com.reddit.frontpage', webUrl: 'https://www.reddit.com/', category: 'Social', aliases: [] },
  { id: 'linkedin', label: 'LinkedIn', pkg: 'com.linkedin.android', webUrl: 'https://www.linkedin.com/', category: 'Work', aliases: [] },
  { id: 'spotify', label: 'Spotify', pkg: 'com.spotify.music', scheme: 'spotify://', webUrl: 'https://open.spotify.com/', category: 'Media', aliases: [] },
  { id: 'ytmusic', label: 'YT Music', pkg: 'com.google.android.apps.youtube.music', webUrl: 'https://music.youtube.com/', category: 'Media', aliases: ['youtube music', 'music'] },
  { id: 'netflix', label: 'Netflix', pkg: 'com.netflix.mediaclient', webUrl: 'https://www.netflix.com/', category: 'Media', aliases: [] },
  { id: 'gmail', label: 'Gmail', pkg: 'com.google.android.gm', webUrl: 'https://mail.google.com/', category: 'Google', aliases: ['mail', 'email'] },
  { id: 'maps', label: 'Google Maps', pkg: 'com.google.android.apps.maps', scheme: 'geo:0,0?q=', webUrl: 'https://maps.google.com/', category: 'Google', aliases: ['google maps', 'gm'] },
  { id: 'chrome', label: 'Chrome', pkg: 'com.android.chrome', webUrl: 'https://www.google.com/', category: 'Google', aliases: ['browser'] },
  { id: 'photos', label: 'Photos', pkg: 'com.google.android.apps.photos', webUrl: 'https://photos.google.com/', category: 'Google', aliases: ['gallery'] },
  { id: 'drive', label: 'Drive', pkg: 'com.google.android.apps.docs', webUrl: 'https://drive.google.com/', category: 'Google', aliases: ['google drive'] },
  { id: 'calendar', label: 'Calendar', pkg: 'com.google.android.calendar', webUrl: 'https://calendar.google.com/', category: 'Google', aliases: [] },
  { id: 'keep', label: 'Notes', pkg: 'com.google.android.keep', webUrl: 'https://keep.google.com/', category: 'Google', aliases: ['google keep'] },
  { id: 'playstore', label: 'Play Store', pkg: 'com.android.vending', webUrl: 'https://play.google.com/store', category: 'Google', aliases: ['play store', 'store'] },
  { id: 'phone', label: 'Phone', pkg: 'com.google.android.dialer', scheme: 'tel:', category: 'System', aliases: ['dialer', 'call'] },
  { id: 'messages', label: 'Messages', pkg: 'com.google.android.apps.messaging', scheme: 'sms:', category: 'System', aliases: ['sms', 'texts'] },
  { id: 'contacts', label: 'Contacts', pkg: 'com.google.android.contacts', category: 'System', aliases: [] },
  { id: 'camera', label: 'Camera', pkg: 'com.android.camera', category: 'System', aliases: [] },
  { id: 'clock', label: 'Clock', pkg: 'com.google.android.deskclock', category: 'System', aliases: ['alarm', 'timer', 'alarms'] },
  { id: 'calculator', label: 'Calculator', pkg: 'com.google.android.calculator', category: 'System', aliases: ['calc'] },
  { id: 'files', label: 'Files', pkg: 'com.google.android.apps.nbu.files', category: 'System', aliases: ['file manager'] },
  { id: 'settings', label: 'Settings', pkg: 'com.android.settings', category: 'System', aliases: ['phone settings'] },
  { id: 'zoom', label: 'Zoom', pkg: 'us.zoom.videomeetings', webUrl: 'https://zoom.us/', category: 'Work', aliases: [] },
  { id: 'slack', label: 'Slack', pkg: 'com.Slack', webUrl: 'https://app.slack.com/', category: 'Work', aliases: [] },
];

export const PHONE_SETTINGS: PhoneSettingEntry[] = [
  { id: 'wifi', label: 'Wi-Fi', action: 'android.settings.WIFI_SETTINGS', description: 'Manage Wi-Fi networks', aliases: ['wi-fi', 'wireless', 'internet'] },
  { id: 'internet_panel', label: 'Internet Panel', action: 'android.settings.panel.action.INTERNET_CONNECTIVITY', description: 'Quick Wi-Fi & mobile data sheet', aliases: ['internet panel', 'network panel'] },
  { id: 'bluetooth', label: 'Bluetooth', action: 'android.settings.BLUETOOTH_SETTINGS', description: 'Paired devices & toggles', aliases: ['bt'] },
  { id: 'hotspot', label: 'Hotspot', action: 'android.settings.TETHER_SETTINGS', description: 'Mobile hotspot & tethering', aliases: ['tethering', 'tether'] },
  { id: 'mobile_data', label: 'Mobile Data', action: 'android.settings.DATA_ROAMING_SETTINGS', description: 'Cellular & roaming settings', aliases: ['cellular', 'data', 'sim'] },
  { id: 'airplane', label: 'Airplane Mode', action: 'android.settings.AIRPLANE_MODE_SETTINGS', description: 'Flight & wireless modes', aliases: ['flight mode'] },
  { id: 'display', label: 'Display & Brightness', action: 'android.settings.DISPLAY_SETTINGS', description: 'Brightness, dark mode, timeout', aliases: ['brightness', 'dark mode', 'dark theme', 'screen', 'auto rotate'] },
  { id: 'sound', label: 'Sound & Volume', action: 'android.settings.SOUND_SETTINGS', description: 'Media, ring, alarm & vibration', aliases: ['volume', 'ringtone', 'vibration', 'vibrate'] },
  { id: 'volume_panel', label: 'Volume Panel', action: 'android.settings.panel.action.VOLUME', description: 'Quick audio sliders sheet', aliases: ['sound panel'] },
  { id: 'dnd', label: 'Do Not Disturb', action: 'android.settings.ZEN_MODE_PRIORITY_SETTINGS', description: 'Silence & priority alerts', aliases: ['do not disturb', 'silent mode', 'zen'] },
  { id: 'battery', label: 'Battery', action: 'android.intent.action.POWER_USAGE_SUMMARY', description: 'Usage & battery saver', aliases: ['power', 'battery saver', 'power saver'] },
  { id: 'location', label: 'Location / GPS', action: 'android.settings.LOCATION_SOURCE_SETTINGS', description: 'GPS & app location access', aliases: ['gps'] },
  { id: 'nfc', label: 'NFC', action: 'android.settings.NFC_SETTINGS', description: 'Contactless & tap-to-pay', aliases: ['tap to pay'] },
  { id: 'cast', label: 'Cast Screen', action: 'android.settings.CAST_SETTINGS', description: 'Wireless display & mirroring', aliases: ['screen mirror', 'mirroring'] },
  { id: 'vpn', label: 'VPN', action: 'android.settings.VPN_SETTINGS', description: 'VPN profiles & connections', aliases: [] },
  { id: 'apps', label: 'Apps', action: 'android.settings.APPLICATION_SETTINGS', description: 'Installed apps & defaults', aliases: ['installed apps', 'manage apps'] },
  { id: 'notifications', label: 'Notifications', action: 'android.settings.ALL_APPS_NOTIFICATION_SETTINGS', description: 'App notification controls', aliases: ['notification'] },
  { id: 'privacy', label: 'Privacy & Permissions', action: 'android.settings.PRIVACY_SETTINGS', description: 'App permissions & privacy', aliases: ['permissions', 'permission'] },
  { id: 'accessibility', label: 'Accessibility', action: 'android.settings.ACCESSIBILITY_SETTINGS', description: 'Accessibility & JARVIS control', aliases: ['phone control'] },
  { id: 'storage', label: 'Storage', action: 'android.settings.INTERNAL_STORAGE_SETTINGS', description: 'Disk usage & cleanup', aliases: ['memory'] },
  { id: 'security', label: 'Security', action: 'android.settings.SECURITY_SETTINGS', description: 'Lock screen & biometrics', aliases: ['biometrics', 'fingerprint', 'face lock'] },
  { id: 'date_time', label: 'Date & Time', action: 'android.settings.DATE_SETTINGS', description: 'Time zone & clock format', aliases: ['timezone', 'time zone'] },
  { id: 'language', label: 'Language', action: 'android.settings.LOCALE_SETTINGS', description: 'System language & region', aliases: ['locale'] },
  { id: 'developer', label: 'Developer Options', action: 'android.settings.APPLICATION_DEVELOPMENT_SETTINGS', description: 'USB debugging & dev tools', aliases: ['usb debugging', 'dev options'] },
  { id: 'about', label: 'About Phone', action: 'android.settings.DEVICE_INFO_SETTINGS', description: 'Android version & model', aliases: ['device info'] },
  { id: 'settings', label: 'All Settings', action: 'android.settings.SETTINGS', description: 'Main Android Settings app', aliases: ['general', 'phone settings'] },
];

export function isAndroidDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Android/i.test(navigator.userAgent);
}

export function buildAndroidIntentUrl(params: {
  pkg?: string;
  action?: string;
  fallbackUrl?: string;
  scheme?: string;
  host?: string;
}): string {
  const parts: string[] = [];
  if (params.action) parts.push(`action=${params.action}`);
  if (params.pkg) parts.push(`package=${params.pkg}`);
  if (params.scheme) parts.push(`scheme=${params.scheme}`);
  if (params.fallbackUrl) {
    parts.push(`S.browser_fallback_url=${encodeURIComponent(params.fallbackUrl)}`);
  }
  const hostPath = params.host ?? '';
  return `intent://${hostPath}#Intent;${parts.join(';')};end`;
}

export function findPhoneApp(query: string): PhoneAppEntry | null {
  const norm = query
    .toLowerCase()
    .replace(/^(?:the|my)\s+/, '')
    .replace(/\s+app$/, '')
    .trim();
  if (!norm) return null;

  const compact = norm.replace(/[^a-z0-9]/g, '');

  for (const app of PHONE_APPS) {
    if (
      app.id === compact ||
      app.label.toLowerCase() === norm ||
      app.pkg.toLowerCase() === norm ||
      app.aliases.some((a) => a.toLowerCase() === norm || a.replace(/[^a-z0-9]/g, '') === compact)
    ) {
      return app;
    }
  }

  for (const app of PHONE_APPS) {
    const labelCompact = app.label.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (labelCompact.includes(compact) || compact.includes(labelCompact)) {
      return app;
    }
    if (app.aliases.some((a) => a.toLowerCase().includes(norm) || norm.includes(a.toLowerCase()))) {
      return app;
    }
  }
  return null;
}

export function findPhoneSetting(query: string): PhoneSettingEntry {
  const norm = query.toLowerCase().trim();
  if (norm) {
    for (const s of PHONE_SETTINGS) {
      if (
        s.id === norm ||
        s.label.toLowerCase() === norm ||
        s.aliases.some((a) => norm === a.toLowerCase())
      ) {
        return s;
      }
    }
    for (const s of PHONE_SETTINGS) {
      if (
        norm.includes(s.id.replace(/_/g, ' ')) ||
        norm.includes(s.label.toLowerCase()) ||
        s.aliases.some((a) => norm.includes(a.toLowerCase()))
      ) {
        return s;
      }
    }
  }
  return PHONE_SETTINGS[PHONE_SETTINGS.length - 1];
}

export function getAppLaunchUrls(app: PhoneAppEntry, searchQuery?: string): {
  launchUrl: string;
  fallbackUrl?: string;
} {
  const q = searchQuery?.trim();
  if (q && app.id === 'youtube') {
    const web = `https://m.youtube.com/results?search_query=${encodeURIComponent(q)}`;
    if (isAndroidDevice()) {
      return {
        launchUrl: buildAndroidIntentUrl({
          pkg: app.pkg,
          scheme: 'https',
          host: `m.youtube.com/results?search_query=${encodeURIComponent(q)}`,
          fallbackUrl: web,
        }),
        fallbackUrl: web,
      };
    }
    return { launchUrl: web, fallbackUrl: web };
  }

  if (q && app.id === 'maps') {
    const web = `https://maps.google.com/?q=${encodeURIComponent(q)}`;
    return {
      launchUrl: isAndroidDevice() ? `geo:0,0?q=${encodeURIComponent(q)}` : web,
      fallbackUrl: web,
    };
  }

  if (isAndroidDevice()) {
    if (app.scheme === 'tel:' || app.scheme === 'sms:') {
      return { launchUrl: app.scheme };
    }
    if (app.scheme && app.scheme.includes('://')) {
      const [schemeName, rest] = app.scheme.split('://');
      return {
        launchUrl: buildAndroidIntentUrl({
          pkg: app.pkg,
          scheme: schemeName,
          host: rest,
          fallbackUrl: app.webUrl,
        }),
        fallbackUrl: app.webUrl,
      };
    }
    return {
      launchUrl: buildAndroidIntentUrl({
        pkg: app.pkg,
        action: 'android.intent.action.MAIN',
        fallbackUrl: app.webUrl,
      }),
      fallbackUrl: app.webUrl,
    };
  }

  return {
    launchUrl: app.webUrl ?? app.scheme ?? buildAndroidIntentUrl({ pkg: app.pkg }),
    fallbackUrl: app.webUrl,
  };
}

export function getCustomPackageLaunchUrl(pkgOrName: string): {
  launchUrl: string;
  fallbackUrl: string;
} {
  const clean = pkgOrName.trim();
  const looksLikePkg = /^[a-zA-Z0-9_]+(\.[a-zA-Z0-9_]+)+$/.test(clean);
  if (looksLikePkg) {
    const storeUrl = `https://play.google.com/store/apps/details?id=${encodeURIComponent(clean)}`;
    return {
      launchUrl: buildAndroidIntentUrl({
        pkg: clean,
        action: 'android.intent.action.MAIN',
        fallbackUrl: storeUrl,
      }),
      fallbackUrl: storeUrl,
    };
  }
  const searchUrl = `https://play.google.com/store/search?q=${encodeURIComponent(clean)}&c=apps`;
  return {
    launchUrl: searchUrl,
    fallbackUrl: searchUrl,
  };
}

export function getSettingLaunchUrl(setting: PhoneSettingEntry): string {
  return buildAndroidIntentUrl({ action: setting.action });
}

export function attemptNavigate(url: string): boolean {
  try {
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.rel = 'noopener noreferrer';
    if (url.startsWith('http://') || url.startsWith('https://')) {
      anchor.target = '_blank';
    }
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    return true;
  } catch {
    return false;
  }
}

let activeTorchStream: MediaStream | null = null;

export async function setBrowserTorch(enabled: boolean): Promise<{ ok: boolean; message: string }> {
  if (!enabled) {
    if (activeTorchStream) {
      for (const track of activeTorchStream.getTracks()) {
        try {
          await (track as MediaStreamTrack & {
            applyConstraints: (constraints: Record<string, unknown>) => Promise<void>;
          }).applyConstraints({ advanced: [{ torch: false }] });
        } catch {
          // ignore
        }
        track.stop();
      }
      activeTorchStream = null;
      return { ok: true, message: 'Flashlight turned off.' };
    }
    return { ok: true, message: 'Flashlight is already off.' };
  }

  if (!navigator.mediaDevices?.getUserMedia) {
    return { ok: false, message: 'Camera flashlight API is unavailable on this browser. Use the Android APK for direct torch control.' };
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' } },
    });
    const track = stream.getVideoTracks()[0];
    if (!track) {
      stream.getTracks().forEach((t) => t.stop());
      return { ok: false, message: 'No rear camera found for flashlight.' };
    }
    const caps = (track.getCapabilities?.() ?? {}) as { torch?: boolean };
    if (!caps.torch) {
      stream.getTracks().forEach((t) => t.stop());
      return { ok: false, message: 'This device browser does not expose camera torch control. Use the Android APK.' };
    }
    await (track as MediaStreamTrack & {
      applyConstraints: (constraints: Record<string, unknown>) => Promise<void>;
    }).applyConstraints({ advanced: [{ torch: true }] });
    activeTorchStream = stream;
    return { ok: true, message: 'Flashlight turned on.' };
  } catch {
    return { ok: false, message: 'Camera permission denied or flashlight unsupported in this browser.' };
  }
}

export async function getBrowserBatteryStatus(): Promise<{ ok: boolean; level?: number; charging?: boolean; message: string }> {
  const nav = navigator as Navigator & {
    getBattery?: () => Promise<{ level: number; charging: boolean }>;
  };
  if (typeof nav.getBattery !== 'function') {
    return { ok: false, message: 'Battery status API is not exposed by this browser. Use the Android APK for exact battery info.' };
  }
  try {
    const battery = await nav.getBattery();
    const level = Math.round(battery.level * 100);
    return {
      ok: true,
      level,
      charging: battery.charging,
      message: `Battery is at ${level}% (${battery.charging ? 'charging' : 'not charging'}).`,
    };
  } catch {
    return { ok: false, message: 'Could not read battery status.' };
  }
}

export function triggerVibrate(): { ok: boolean; message: string } {
  if (typeof navigator.vibrate === 'function') {
    navigator.vibrate([120, 60, 120]);
    return { ok: true, message: 'Phone vibrated.' };
  }
  return { ok: false, message: 'Vibration API is unavailable on this browser.' };
}
