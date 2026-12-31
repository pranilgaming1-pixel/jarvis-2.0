import type {
  AuditEntry,
  JarvisBrainState,
  LogTag,
  MultiCmdExecutionResult,
  OpenedAppInfo,
  PendingConfirmation,
  RouteDecision,
  VoiceState,
} from './types';

export const STATE_LABELS: Record<VoiceState, string> = {
  WAKE_IDLE: 'Waiting for "Jarvis"...',
  COMMAND_CAPTURE: 'Listening...',
  LOCAL_TRANSCRIBE: 'Running locally...',
  SPEAKING_LOCKED: 'Speaking...',
};

export function chunkForFastTts(rawText: string, maxChunkChars = 110): string[] {
  const cleaned = rawText
    .replace(/\s+/g, ' ')
    .replace(/[*_#`]+/g, '')
    .trim();
  if (!cleaned) return [];

  const sentences = cleaned
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  const chunks: string[] = [];
  for (const sentence of sentences) {
    if (sentence.length <= maxChunkChars) {
      chunks.push(sentence);
      continue;
    }
    const clauses = sentence
      .split(/(?<=[,;:])\s+/)
      .map((c) => c.trim())
      .filter((c) => c.length > 0);
    let buffer = '';
    for (const clause of clauses) {
      const candidate = buffer ? `${buffer} ${clause}` : clause;
      if (candidate.length > maxChunkChars && buffer) {
        chunks.push(buffer);
        buffer = clause;
      } else {
        buffer = candidate;
      }
    }
    if (buffer) chunks.push(buffer);
  }
  return chunks;
}

export function summarizeMultiSteps(phrases: string[]): string {
  const clean = phrases
    .map((p) => p.trim().replace(/[.!?]+$/, ''))
    .filter((p) => p.length > 0)
    .map((p) =>
      /^(Opening |Instagram|Facebook|Messenger|WhatsApp|YouTube|TikTok|Discord|X |Spotify|Gmail|Chrome|Google Maps|Calculator|Clock|Calendar|Telegram|Snapchat|Reddit|LinkedIn|Netflix|Zoom|Slack|Drive|Photos|Files|Notes|Settings|Camera|Play Store|Phone|Contacts|Messages|Weather|It is |Today is )/.test(
        p
      )
        ? p
        : p.charAt(0).toLowerCase() + p.slice(1)
    );
  if (clean.length === 0) return 'Done.';
  if (clean.length === 1) {
    return `${clean[0].charAt(0).toUpperCase()}${clean[0].slice(1)}.`;
  }
  return `Done: ${clean.join(', ')}.`;
}

export function formatLocalTime(now: Date = new Date()): string {
  return now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

export function formatLocalDate(now: Date = new Date()): string {
  return now.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

export const APP_PACKAGE_ALIASES: Record<
  string,
  { label: string; pkg: string; url?: string }
> = {
  insta: { label: 'Instagram', pkg: 'com.instagram.android', url: 'https://www.instagram.com/' },
  instagram: { label: 'Instagram', pkg: 'com.instagram.android', url: 'https://www.instagram.com/' },
  fb: { label: 'Facebook', pkg: 'com.facebook.katana', url: 'https://www.facebook.com/' },
  facebook: { label: 'Facebook', pkg: 'com.facebook.katana', url: 'https://www.facebook.com/' },
  messenger: { label: 'Messenger', pkg: 'com.facebook.orca', url: 'https://www.messenger.com/' },
  wa: { label: 'WhatsApp', pkg: 'com.whatsapp', url: 'https://web.whatsapp.com/' },
  whatsapp: { label: 'WhatsApp', pkg: 'com.whatsapp', url: 'https://web.whatsapp.com/' },
  yt: { label: 'YouTube', pkg: 'com.google.android.youtube', url: 'https://www.youtube.com/' },
  youtube: { label: 'YouTube', pkg: 'com.google.android.youtube', url: 'https://www.youtube.com/' },
  tt: { label: 'TikTok', pkg: 'com.zhiliaoapp.musically', url: 'https://www.tiktok.com/' },
  tiktok: { label: 'TikTok', pkg: 'com.zhiliaoapp.musically', url: 'https://www.tiktok.com/' },
  discord: { label: 'Discord', pkg: 'com.discord', url: 'https://discord.com/app' },
  x: { label: 'X', pkg: 'com.twitter.android', url: 'https://x.com/' },
  twitter: { label: 'X', pkg: 'com.twitter.android', url: 'https://x.com/' },
  spotify: { label: 'Spotify', pkg: 'com.spotify.music', url: 'https://open.spotify.com/' },
  gmail: { label: 'Gmail', pkg: 'com.google.android.gm', url: 'https://mail.google.com/' },
  mail: { label: 'Gmail', pkg: 'com.google.android.gm', url: 'https://mail.google.com/' },
  email: { label: 'Gmail', pkg: 'com.google.android.gm', url: 'https://mail.google.com/' },
  chrome: { label: 'Chrome', pkg: 'com.android.chrome' },
  browser: { label: 'Chrome', pkg: 'com.android.chrome' },
  maps: { label: 'Google Maps', pkg: 'com.google.android.apps.maps', url: 'https://maps.google.com/' },
  googlemaps: { label: 'Google Maps', pkg: 'com.google.android.apps.maps', url: 'https://maps.google.com/' },
  calendar: { label: 'Calendar', pkg: 'com.google.android.calendar', url: 'https://calendar.google.com/' },
  calculator: { label: 'Calculator', pkg: 'com.google.android.calculator' },
  calc: { label: 'Calculator', pkg: 'com.google.android.calculator' },
  clock: { label: 'Clock', pkg: 'com.google.android.deskclock' },
  alarm: { label: 'Clock', pkg: 'com.google.android.deskclock' },
  timer: { label: 'Clock', pkg: 'com.google.android.deskclock' },
  contacts: { label: 'Contacts', pkg: 'com.google.android.contacts', url: 'https://contacts.google.com/' },
  phone: { label: 'Phone', pkg: 'com.google.android.dialer' },
  dialer: { label: 'Phone', pkg: 'com.google.android.dialer' },
  messages: { label: 'Messages', pkg: 'com.google.android.apps.messaging' },
  sms: { label: 'Messages', pkg: 'com.google.android.apps.messaging' },
  photos: { label: 'Photos', pkg: 'com.google.android.apps.photos', url: 'https://photos.google.com/' },
  gallery: { label: 'Photos', pkg: 'com.google.android.apps.photos', url: 'https://photos.google.com/' },
  files: { label: 'Files', pkg: 'com.google.android.apps.nbu.files' },
  playstore: { label: 'Play Store', pkg: 'com.android.vending', url: 'https://play.google.com/store' },
  telegram: { label: 'Telegram', pkg: 'org.telegram.messenger', url: 'https://web.telegram.org/' },
  snapchat: { label: 'Snapchat', pkg: 'com.snapchat.android', url: 'https://web.snapchat.com/' },
  snap: { label: 'Snapchat', pkg: 'com.snapchat.android', url: 'https://web.snapchat.com/' },
  reddit: { label: 'Reddit', pkg: 'com.reddit.frontpage', url: 'https://www.reddit.com/' },
  linkedin: { label: 'LinkedIn', pkg: 'com.linkedin.android', url: 'https://www.linkedin.com/' },
  netflix: { label: 'Netflix', pkg: 'com.netflix.mediaclient', url: 'https://www.netflix.com/' },
  zoom: { label: 'Zoom', pkg: 'us.zoom.videomeetings', url: 'https://zoom.us/' },
  slack: { label: 'Slack', pkg: 'com.Slack', url: 'https://app.slack.com/' },
  notes: { label: 'Notes', pkg: 'com.google.android.keep', url: 'https://keep.google.com/' },
  keep: { label: 'Notes', pkg: 'com.google.android.keep', url: 'https://keep.google.com/' },
  drive: { label: 'Drive', pkg: 'com.google.android.apps.docs', url: 'https://drive.google.com/' },
  music: { label: 'Music', pkg: 'com.google.android.apps.youtube.music', url: 'https://music.youtube.com/' },
  weather: { label: 'Weather', pkg: 'com.google.android.apps.weather' },
  settings: { label: 'Settings', pkg: 'com.android.settings' },
  camera: { label: 'Camera', pkg: 'com.android.camera' },
};

export const FUZZY_WAKE_VARIANTS = ['jarvis', 'jar vis', 'chavis', 'service', 'jarviss'];

export function createInitialBrainState(): JarvisBrainState {
  const now = new Date().toISOString();
  return {
    torchOn: false,
    volume: 60,
    batteryLevel: 84,
    workingContext: {
      lastApp: null,
      lastRecipient: null,
      lastTopic: null,
    },
    conversationTurns: [],
    knowledgeBase: [
      {
        id: 1,
        topic: 'sherpa onnx wake word threshold',
        answer: 'KeywordSpotter uses threshold 0.1, keywordsScore 2.0, and maxActivePaths 4 for reliable hands-free wake detection.',
        confidence: 0.96,
        hits: 4,
        source: 'local_seed',
        updatedAt: now,
      },
      {
        id: 2,
        topic: 'silero vad settings',
        answer: 'Silero VAD runs locally at 16 kHz mono with threshold 0.5, min silence 2.0 seconds, min speech 0.2 seconds, and max speech 20 seconds.',
        confidence: 0.94,
        hits: 3,
        source: 'local_seed',
        updatedAt: now,
      },
      {
        id: 3,
        topic: 'nepal capital',
        answer: 'Kathmandu is the capital and largest city of Nepal.',
        confidence: 0.98,
        hits: 2,
        source: 'local_seed',
        updatedAt: now,
      },
    ],
    curiosityQueue: [
      {
        id: 1,
        query: 'piper int8 voice synthesis sample rate',
        status: 'queued',
        createdAt: now,
      },
    ],
    socialInbox: [
      {
        id: 1,
        app: 'WhatsApp',
        packageName: 'com.whatsapp',
        sender: 'Aarav',
        text: 'Are we still testing the offline build tonight?',
        timestamp: now,
        read: false,
      },
      {
        id: 2,
        app: 'Instagram',
        packageName: 'com.instagram.android',
        sender: 'Maya',
        text: 'Sent you the dark orb color tokens.',
        timestamp: now,
        read: false,
      },
      {
        id: 3,
        app: 'Discord',
        packageName: 'com.discord',
        sender: 'Suman',
        text: 'CI build passed with APK artifact ready.',
        timestamp: now,
        read: true,
      },
    ],
    actionAudit: [
      {
        id: 1,
        action: 'bootstrap_models',
        tier: 'tier1',
        outcome: 'executed',
        detail: 'Verified silero_vad.onnx, kws, asr, and tts assets on disk.',
        timestamp: now,
      },
    ],
  };
}

export function isWakeHit(transcript: string): boolean {
  const lower = transcript.toLowerCase();
  return FUZZY_WAKE_VARIANTS.some((variant) => lower.includes(variant));
}

export function normalizeCommand(raw: string): string {
  let cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/['’`]+/g, '')
    .replace(/[.!?,;:]+/g, ' ')
    .replace(/\s+/g, ' ');

  const prefixes = [
    /^(hey|hi|ok|okay)\s+jarvis\s*/i,
    /^jarvis\s*/i,
    /^(jar\s+vis|chavis|service)\s*/i,
    /^(please|kindly)\s+/i,
    /^(can|could|would|will)\s+you\s+/i,
    /^(please|kindly)\s+/i,
  ];

  let changed = true;
  while (changed) {
    changed = false;
    for (const re of prefixes) {
      const next = cleaned.replace(re, '').trim();
      if (next !== cleaned) {
        cleaned = next;
        changed = true;
      }
    }
  }
  return cleaned;
}

/**
 * Splits a single spoken sentence into ordered command steps.
 * Delimiters: "and then", "after that", "then", "also", "and", ",", ";"
 * Protected: text wrapped in single or double quotes is never split.
 */
export function splitMultiCommands(raw: string): string[] {
  const withoutWakePrefix = raw
    .trim()
    .replace(/^(?:(?:hey|hi|ok|okay)\s+)?(?:jarvis|jar\s+vis|chavis|service)[\s,!.:;-]*/i, '');

  const protectedChunks: string[] = [];
  const masked = withoutWakePrefix.replace(/"([^"]*)"|'([^']*)'/g, (match) => {
    const token = `__Q${protectedChunks.length}__`;
    protectedChunks.push(match);
    return token;
  });

  const segments = masked
    .split(/\s*(?:;|\band\s+then\b|\bafter\s+that\b|\bthen\b|\balso\b|\band\b|,)\s*/i)
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && normalizeCommand(s).length > 0);

  return segments.map((seg) =>
    seg.replace(/__Q(\d+)__/g, (_, idx) => protectedChunks[Number(idx)] ?? '')
  );
}

export function classifyConfirmationReply(
  reply: string
): 'yes' | 'no' | 'skip' | 'cancel_all' | 'unknown' {
  const norm = normalizeCommand(reply).replace(/,/g, '').trim();
  if (/^(cancel all|stop all|abort all|stop|abort)$/.test(norm)) {
    return 'cancel_all';
  }
  if (/^(skip|skip it|skip this|next)$/.test(norm)) {
    return 'skip';
  }
  if (/^(yes|yeah|yep|confirm|confirmed|okay|ok|do it|go ahead|sure)$/.test(norm)) {
    return 'yes';
  }
  if (/^(no|nope|cancel|don't|dont|negative)$/.test(norm)) {
    return 'no';
  }
  return 'unknown';
}

function appendAudit(
  state: JarvisBrainState,
  entry: Omit<AuditEntry, 'id' | 'timestamp'>
): JarvisBrainState {
  const nextId = state.actionAudit.reduce((m, item) => Math.max(m, item.id), 0) + 1;
  return {
    ...state,
    actionAudit: [
      {
        ...entry,
        id: nextId,
        timestamp: new Date().toISOString(),
      },
      ...state.actionAudit,
    ].slice(0, 40),
  };
}

function extractAppQuery(norm: string): string {
  return norm
    .replace(/^(?:open|launch|start)\s+/, '')
    .replace(/^(?:the|my)\s+/, '')
    .replace(/\s+app$/, '')
    .trim();
}

function titleCaseAppName(raw: string): string {
  return raw
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

function resolveAppAlias(text: string): { label: string; pkg: string; url?: string } | null {
  const compact = text.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (APP_PACKAGE_ALIASES[compact]) {
    return APP_PACKAGE_ALIASES[compact];
  }
  const tokens = text.split(/\s+/);
  for (const token of tokens) {
    const clean = token.replace(/[^a-z0-9]/g, '');
    if (APP_PACKAGE_ALIASES[clean]) {
      return APP_PACKAGE_ALIASES[clean];
    }
  }
  for (const [alias, info] of Object.entries(APP_PACKAGE_ALIASES)) {
    if (text.includes(alias) && alias.length > 2) {
      return info;
    }
  }
  return null;
}

export function routeCommand(
  rawStep: string,
  state: JarvisBrainState,
  confirmed = false,
  now: Date = new Date()
): RouteDecision {
  const norm = normalizeCommand(rawStep);

  // Destructive-action confirmation gate
  const ctx = state.workingContext ?? { lastApp: null, lastRecipient: null, lastTopic: null };
  if (!confirmed) {
    const replyMatch = /^(reply|respond|text back|message back)\b/i.test(norm);
    const sendMatch = /^(send|post|dm|message)\b/i.test(norm);
    const lockMatch = /\block\s+(the\s+)?screen\b|\block\s+phone\b/i.test(norm);
    const deleteMatch = /\bdelete\b|\bremove file\b/i.test(norm);
    const callMatch = /\bcall\b|\bdial\b/i.test(norm);

    if (lockMatch || deleteMatch || sendMatch || replyMatch || callMatch) {
      const targetWho = ctx.lastRecipient ?? 'last sender';
      const targetApp = ctx.lastApp ?? 'WhatsApp';
      const label = lockMatch
        ? 'Lock screen'
        : deleteMatch
          ? `Delete item (${norm})`
          : callMatch
            ? `Place call (${norm})`
            : replyMatch
              ? `Reply to ${targetWho} on ${targetApp} (${rawStep.trim()})`
              : `Send message (${rawStep.trim()})`;
      const nextState = appendAudit(
        {
          ...state,
          workingContext: {
            ...ctx,
            lastRecipient: replyMatch ? targetWho : ctx.lastRecipient,
            lastApp: replyMatch ? targetApp : ctx.lastApp,
          },
        },
        {
          action: 'confirmation_gate',
          tier: 'gate',
          outcome: 'queued',
          detail: `Paused for verbal confirmation: ${label}`,
        }
      );
      return {
        tier: 'gate',
        action: 'confirm_required',
        spokenResponse: `Confirm: ${label}. Say yes or no.`,
        requiresConfirmation: true,
        confirmationLabel: label,
        outcome: 'queued',
        nextState,
      };
    }
  }

  // Tier 1: Flashlight / Torch
  if (/\b(turn on|enable|switch on)\s+(the\s+)?(flashlight|torch|light)\b/.test(norm) || norm === 'flashlight on' || norm === 'torch on') {
    const nextState = appendAudit(
      { ...state, torchOn: true },
      { action: 'setTorch(true)', tier: 'tier1', outcome: 'executed', detail: 'Torch enabled via com.jarvis.app/system.' }
    );
    return {
      tier: 'tier1',
      action: 'setTorch(true)',
      spokenResponse: 'Flashlight on.',
      outcome: 'executed',
      nextState,
    };
  }

  if (/\b(turn off|disable|switch off)\s+(the\s+)?(flashlight|torch|light)\b/.test(norm) || norm === 'flashlight off' || norm === 'torch off') {
    const nextState = appendAudit(
      { ...state, torchOn: false },
      { action: 'setTorch(false)', tier: 'tier1', outcome: 'executed', detail: 'Torch disabled via com.jarvis.app/system.' }
    );
    return {
      tier: 'tier1',
      action: 'setTorch(false)',
      spokenResponse: 'Flashlight off.',
      outcome: 'executed',
      nextState,
    };
  }

  // Tier 1: Volume
  if (/\bvolume\s+up\b|\bturn\s+(the\s+)?volume\s+up\b|\blouder\b/.test(norm)) {
    const volume = Math.min(100, state.volume + 15);
    const nextState = appendAudit(
      { ...state, volume },
      { action: 'adjustVolume(+15)', tier: 'tier1', outcome: 'executed', detail: `Media volume set to ${volume}%.` }
    );
    return {
      tier: 'tier1',
      action: 'adjustVolume(+15)',
      spokenResponse: `Volume at ${volume}%.`,
      outcome: 'executed',
      nextState,
    };
  }
  if (/\bvolume\s+down\b|\bturn\s+(the\s+)?volume\s+down\b|\bquieter\b/.test(norm)) {
    const volume = Math.max(0, state.volume - 15);
    const nextState = appendAudit(
      { ...state, volume },
      { action: 'adjustVolume(-15)', tier: 'tier1', outcome: 'executed', detail: `Media volume set to ${volume}%.` }
    );
    return {
      tier: 'tier1',
      action: 'adjustVolume(-15)',
      spokenResponse: `Volume at ${volume}%.`,
      outcome: 'executed',
      nextState,
    };
  }

  if (/\b(mute|silence|volume zero)\b/.test(norm)) {
    const nextState = appendAudit(
      { ...state, volume: 0 },
      { action: 'muteVolume()', tier: 'tier1', outcome: 'executed', detail: 'Media volume muted (0%).' }
    );
    return {
      tier: 'tier1',
      action: 'muteVolume()',
      spokenResponse: 'Volume muted.',
      outcome: 'executed',
      nextState,
    };
  }

  // Tier 1: Time & Date (real local clock)
  if (
    /\b(whats\s+(?:the\s+)?(?:current\s+)?time|what\s+is\s+(?:the\s+)?(?:current\s+)?time|time is it|tell me the time|current time|time now|what time)\b/.test(
      norm
    ) ||
    norm === 'time'
  ) {
    const formatted = formatLocalTime(now);
    const nextState = appendAudit(state, {
      action: 'get_time()',
      tier: 'tier1',
      outcome: 'executed',
      detail: `Reported local time: ${formatted}.`,
    });
    return {
      tier: 'tier1',
      action: 'get_time()',
      spokenResponse: `It is ${formatted}.`,
      outcome: 'executed',
      nextState,
    };
  }

  if (
    /\b(whats\s+(?:todays\s+|the\s+|current\s+)?(?:date|day)|what\s+is\s+(?:todays\s+|the\s+|current\s+)?(?:date|day)|what\s+(?:day|date)\s+is\s+it|todays\s+date|today\s+date|date today|day today|tell me the date|what day is today|current date|date is it)\b/.test(
      norm
    ) ||
    norm === 'date' ||
    norm === 'today'
  ) {
    const formatted = formatLocalDate(now);
    const nextState = appendAudit(state, {
      action: 'get_date()',
      tier: 'tier1',
      outcome: 'executed',
      detail: `Reported local date: ${formatted}.`,
    });
    return {
      tier: 'tier1',
      action: 'get_date()',
      spokenResponse: `Today is ${formatted}.`,
      outcome: 'executed',
      nextState,
    };
  }

  // Tier 1: Conversational greetings & memory check (avoids queuing chit-chat into curiosity_queue)
  if (/^(hi|hello|hey|yo|good morning|good afternoon|good evening)$/.test(norm)) {
    const nextState = appendAudit(state, {
      action: 'conversation.greet',
      tier: 'tier2',
      outcome: 'answered',
      detail: 'Responded naturally from local brain.',
    });
    return {
      tier: 'tier2',
      action: 'conversation.greet',
      spokenResponse: 'Yes, I am listening. What would you like me to do?',
      outcome: 'answered',
      nextState,
    };
  }
  if (/\b(who are you|what can you do|help)\b/.test(norm)) {
    const nextState = appendAudit(state, {
      action: 'conversation.identity',
      tier: 'tier2',
      outcome: 'answered',
      detail: 'Explained offline capabilities.',
    });
    return {
      tier: 'tier2',
      action: 'conversation.identity',
      spokenResponse: 'I am JARVIS, your offline assistant. I control your phone, check unread messages, remember context, and confirm sensitive actions first.',
      outcome: 'answered',
      nextState,
    };
  }
  if (/\b(what do you remember|last context|who texted|last message)\b/.test(norm)) {
    const parts: string[] = [];
    if (ctx.lastRecipient) parts.push(`last contact was ${ctx.lastRecipient}`);
    if (ctx.lastApp) parts.push(`last app was ${ctx.lastApp}`);
    if (ctx.lastTopic) parts.push(`last topic was ${ctx.lastTopic}`);
    const reply = parts.length > 0 ? `I remember: ${parts.join(', ')}.` : 'My working memory is clear right now.';
    const nextState = appendAudit(state, {
      action: 'workingContext.read',
      tier: 'tier2',
      outcome: 'answered',
      detail: reply,
    });
    return {
      tier: 'tier2',
      action: 'workingContext.read',
      spokenResponse: reply,
      outcome: 'answered',
      nextState,
    };
  }
  if (/^(thanks|thank you|cool|nice|awesome)$/.test(norm)) {
    const nextState = appendAudit(state, {
      action: 'conversation.ack',
      tier: 'tier2',
      outcome: 'answered',
      detail: 'Acknowledged user.',
    });
    return {
      tier: 'tier2',
      action: 'conversation.ack',
      spokenResponse: 'Anytime.',
      outcome: 'answered',
      nextState,
    };
  }

  // Tier 1: Battery
  if (/\bbattery\b/.test(norm)) {
    const nextState = appendAudit(state, {
      action: 'getBatteryLevel()',
      tier: 'tier1',
      outcome: 'executed',
      detail: `Reported ${state.batteryLevel}% battery.`,
    });
    return {
      tier: 'tier1',
      action: 'getBatteryLevel()',
      spokenResponse: `Battery at ${state.batteryLevel}%.`,
      outcome: 'executed',
      nextState,
    };
  }

  // Tier 1: Wait step for multi-command pacing
  const waitMatch = norm.match(/\bwait\s+(\d+)\s*(?:second|seconds|sec|secs|s)?\b/);
  if (waitMatch) {
    const secs = Number(waitMatch[1]);
    const nextState = appendAudit(state, {
      action: `wait(${secs}s)`,
      tier: 'tier1',
      outcome: 'executed',
      detail: `Waited ${secs}s before running the next queued step.`,
    });
    return {
      tier: 'tier1',
      action: `wait(${secs}s)`,
      spokenResponse: `Waited ${secs} seconds.`,
      waitMs: secs * 1000,
      outcome: 'executed',
      nextState,
    };
  }

  // Tier 1: Confirmed destructive actions
  if (confirmed) {
    if (/\block\b/.test(norm)) {
      const nextState = appendAudit(state, {
        action: 'globalAction(LOCK_SCREEN)',
        tier: 'tier1',
        outcome: 'confirmed',
        detail: 'Locked screen via JarvisAccessibilityService after verbal confirmation.',
      });
      return {
        tier: 'tier1',
        action: 'globalAction(LOCK_SCREEN)',
        spokenResponse: 'Screen locked.',
        outcome: 'confirmed',
        nextState,
      };
    }
    if (/\b(send|reply|post|dm|message)\b/.test(norm)) {
      const nextState = appendAudit(state, {
        action: 'socialBridge.typeAndSend()',
        tier: 'tier1',
        outcome: 'confirmed',
        detail: `Drafted via ACTION_SET_TEXT and dispatched after confirmation: ${rawStep.trim()}`,
      });
      return {
        tier: 'tier1',
        action: 'socialBridge.typeAndSend()',
        spokenResponse: 'Message drafted and sent.',
        outcome: 'confirmed',
        nextState,
      };
    }
    if (/\bdelete\b|\bremove file\b/.test(norm)) {
      const nextState = appendAudit(state, {
        action: 'deleteConfirmedItem()',
        tier: 'tier1',
        outcome: 'confirmed',
        detail: `Confirmed delete action: ${norm}`,
      });
      return {
        tier: 'tier1',
        action: 'deleteConfirmedItem()',
        spokenResponse: 'Confirmed delete completed.',
        outcome: 'confirmed',
        nextState,
      };
    }
    if (/\bcall\b|\bdial\b/.test(norm)) {
      const nextState = appendAudit(state, {
        action: 'placeCall()',
        tier: 'tier1',
        outcome: 'confirmed',
        detail: `Confirmed call action: ${norm}`,
      });
      return {
        tier: 'tier1',
        action: 'placeCall()',
        spokenResponse: 'Placing call now.',
        outcome: 'confirmed',
        nextState,
      };
    }
  }

  // Tier 1: Global navigation / screenshot
  if (/\bgo home\b|\bhome screen\b/.test(norm)) {
    const nextState = appendAudit(state, {
      action: 'globalAction(HOME)',
      tier: 'tier1',
      outcome: 'executed',
      detail: 'Triggered Accessibility HOME action.',
    });
    return { tier: 'tier1', action: 'globalAction(HOME)', spokenResponse: 'Going home.', outcome: 'executed', nextState };
  }
  if (/\bgo back\b|\bback\b/.test(norm)) {
    const nextState = appendAudit(state, {
      action: 'globalAction(BACK)',
      tier: 'tier1',
      outcome: 'executed',
      detail: 'Triggered Accessibility BACK action.',
    });
    return { tier: 'tier1', action: 'globalAction(BACK)', spokenResponse: 'Going back.', outcome: 'executed', nextState };
  }
  if (/\bscreenshot\b|\btake a screenshot\b/.test(norm)) {
    const nextState = appendAudit(state, {
      action: 'globalAction(TAKE_SCREENSHOT)',
      tier: 'tier1',
      outcome: 'executed',
      detail: 'Captured screenshot via JarvisAccessibilityService.',
    });
    return { tier: 'tier1', action: 'globalAction(TAKE_SCREENSHOT)', spokenResponse: 'Screenshot captured.', outcome: 'executed', nextState };
  }

  // Tier 1: Social unread summary (updates working_context with latest sender & app)
  if (/\b(unread|messages|notifications|inbox)\b/.test(norm)) {
    const unread = state.socialInbox.filter((m) => !m.read);
    const updatedInbox = state.socialInbox.map((m) => ({ ...m, read: true }));
    const latest = unread[0];
    const summary =
      unread.length === 0
        ? 'You have no unread messages.'
        : `You have ${unread.length} unread ${unread.length === 1 ? 'message' : 'messages'}: ` +
          unread.map((m) => `${m.sender} on ${m.app} says "${m.text}"`).join('. ') +
          '.';
    const nextState = appendAudit(
      {
        ...state,
        socialInbox: updatedInbox,
        workingContext: latest
          ? { ...ctx, lastRecipient: latest.sender, lastApp: latest.app }
          : ctx,
      },
      {
        action: 'socialInbox.readUnread()',
        tier: 'tier1',
        outcome: 'executed',
        detail: `Summarized ${unread.length} unread notification(s) from SQLite social_inbox.`,
      }
    );
    return {
      tier: 'tier1',
      action: 'socialInbox.readUnread()',
      spokenResponse: summary,
      outcome: 'executed',
      nextState,
    };
  }

  // Tier 1: Open / Launch any app (supports aliases, "open it" via working_context, and fuzzy fallback)
  if (/^(open|launch|start)\s+\S+/.test(norm)) {
    const query = extractAppQuery(norm);
    if (query) {
      const target =
        query === 'it' && ctx.lastApp
          ? resolveAppAlias(ctx.lastApp.toLowerCase()) ?? {
              label: ctx.lastApp,
              pkg: `fuzzy:${ctx.lastApp.toLowerCase()}`,
            }
          : resolveAppAlias(query) ??
            (query !== 'it'
              ? {
                  label: titleCaseAppName(query),
                  pkg: `fuzzy:${query.toLowerCase()}`,
                }
              : null);

      if (target) {
        const isAliasMatch = !target.pkg.startsWith('fuzzy:');
        const action = isAliasMatch
          ? `openPackage(${target.pkg})`
          : `openApp(${target.label})`;
        const nextState = appendAudit(
          {
            ...state,
            workingContext: { ...ctx, lastApp: target.label },
          },
          {
            action,
            tier: 'tier1',
            outcome: 'executed',
            detail: isAliasMatch
              ? `Launched ${target.label} and awaited Accessibility window via waitForPackage.`
              : `Queued fuzzy launcher lookup for "${target.label}" via com.jarvis.app/system openApp().`,
          }
        );
        return {
          tier: 'tier1',
          action,
          spokenResponse: `Opening ${target.label}.`,
          targetPackage: target.pkg,
          targetUrl: target.url,
          targetAppLabel: target.label,
          outcome: 'executed',
          nextState,
        };
      }
    }
  }

  // Tier 1: Accessibility scroll
  if (/\bscroll\s+(down|up)\b/.test(norm)) {
    const dir = norm.includes('up') ? 'up' : 'down';
    const nextState = appendAudit(state, {
      action: `scrollScreen(${dir})`,
      tier: 'tier1',
      outcome: 'executed',
      detail: `Dispatched Accessibility gesture scroll ${dir}.`,
    });
    return {
      tier: 'tier1',
      action: `scrollScreen(${dir})`,
      spokenResponse: `Scrolling ${dir}.`,
      outcome: 'executed',
      nextState,
    };
  }

  // Tier 2: Offline SQLite knowledge_base recall + confidence reinforcement
  const normWords = norm
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2 && !['what', 'how', 'who', 'why', 'the', 'for', 'tell', 'about'].includes(w));

  let bestIndex = -1;
  let bestScore = 0;
  state.knowledgeBase.forEach((entry, idx) => {
    const hay = `${entry.topic} ${entry.answer}`.toLowerCase();
    const hits = normWords.filter((w) => hay.includes(w)).length;
    const score = normWords.length > 0 ? hits / normWords.length : 0;
    if (hits >= 1 && score > bestScore && score >= 0.45) {
      bestScore = score;
      bestIndex = idx;
    }
  });

  if (bestIndex >= 0) {
    const matched = state.knowledgeBase[bestIndex];
    const updatedKb = state.knowledgeBase.map((entry, idx) =>
      idx === bestIndex
        ? {
            ...entry,
            hits: entry.hits + 1,
            confidence: Math.min(1, Number((entry.confidence + 0.01).toFixed(2))),
            updatedAt: new Date().toISOString(),
          }
        : entry
    );
    const nextState = appendAudit(
      { ...state, knowledgeBase: updatedKb },
      {
        action: `knowledgeBase.recall(${matched.topic})`,
        tier: 'tier2',
        outcome: 'answered',
        detail: `Offline hit #${matched.hits + 1} (confidence ${Math.min(1, matched.confidence + 0.01).toFixed(2)}).`,
      }
    );
    return {
      tier: 'tier2',
      action: 'knowledgeBase.recall',
      spokenResponse: matched.answer,
      outcome: 'answered',
      nextState,
    };
  }

  // Tier 3: Offline fallback -> deduplicated queue in curiosity_queue for AutonomousSkillBrain / WebLearner
  const alreadyQueued = state.curiosityQueue.some(
    (item) => normalizeCommand(item.query) === norm
  );
  const nextCuriosityId = state.curiosityQueue.reduce((m, c) => Math.max(m, c.id), 0) + 1;
  const queuedState: JarvisBrainState = alreadyQueued
    ? state
    : {
        ...state,
        curiosityQueue: [
          {
            id: nextCuriosityId,
            query: norm,
            status: 'queued' as const,
            createdAt: new Date().toISOString(),
          },
          ...state.curiosityQueue,
        ].slice(0, 20),
      };
  const nextState = appendAudit(queuedState, {
    action: 'curiosityQueue.enqueue',
    tier: 'tier3',
    outcome: 'queued',
    detail: alreadyQueued
      ? `Already queued "${norm}" for live web learning.`
      : `Offline mode active — queued "${norm}" for live web learning.`,
  });

  return {
    tier: 'tier3',
    action: 'curiosityQueue.enqueue',
    spokenResponse: `I do not know that offline yet. I queued "${norm}" to learn when online.`,
    outcome: 'queued',
    nextState,
  };
}

export function executeMultiCommand(
  transcript: string,
  state: JarvisBrainState
): MultiCmdExecutionResult {
  const steps = splitMultiCommands(transcript);
  const logs: Array<{ tag: LogTag; message: string }> = [
    { tag: 'LOCAL_TRANSCRIPT', message: transcript },
    { tag: 'MULTI_CMD_STEPS', message: JSON.stringify(steps) },
  ];

  let current = state;
  const spokenLines: string[] = [];
  let openedApp: OpenedAppInfo | null = null;

  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    logs.push({ tag: 'MULTI_CMD_RUN', message: `step=${i + 1}/${steps.length} "${step}"` });
    const decision = routeCommand(step, current, false);
    logs.push({ tag: 'ROUTE', message: `tier=${decision.tier} action=${decision.action}` });
    current = decision.nextState;

    if (decision.targetPackage && decision.targetAppLabel) {
      openedApp = {
        label: decision.targetAppLabel,
        pkg: decision.targetPackage,
        url: decision.targetUrl,
      };
    }

    if (decision.requiresConfirmation) {
      const remainingSteps = steps.slice(i + 1);
      logs.push({
        tag: 'MULTI_CMD_PAUSED',
        message: `gate="${decision.confirmationLabel}" remaining=${remainingSteps.length}`,
      });
      spokenLines.push(decision.spokenResponse);
      return {
        steps,
        spokenLines,
        pendingConfirmation: {
          actionLabel: decision.confirmationLabel ?? step,
          command: step,
          remainingSteps,
          originalTranscript: transcript,
        },
        openedApp,
        nextState: current,
        logs,
      };
    }

    logs.push({ tag: 'ACTION_EXECUTED', message: decision.action });
    spokenLines.push(decision.spokenResponse);
  }

  logs.push({ tag: 'MULTI_CMD_DONE', message: `completed=${steps.length}` });
  const finalLines =
    spokenLines.length > 1 ? [summarizeMultiSteps(spokenLines)] : spokenLines;
  const chunks = chunkForFastTts(finalLines.join(' '));
  logs.push({ tag: 'RESPONSE_SENT', message: `chunks=${chunks.length} "${finalLines.join(' ')}"` });
  if (chunks.length > 0) {
    logs.push({ tag: 'TTS_QUEUE_START', message: `chunks=${chunks.length}` });
    chunks.forEach((c, idx) => logs.push({ tag: 'TTS_CHUNK_PLAY', message: `index=${idx} "${c}"` }));
    logs.push({ tag: 'TTS_DONE', message: `played=${chunks.length}` });
  }
  return {
    steps,
    spokenLines: finalLines,
    pendingConfirmation: null,
    openedApp,
    nextState: current,
    logs,
  };
}

export function resolveConfirmationGate(
  reply: string,
  pending: PendingConfirmation,
  state: JarvisBrainState
): MultiCmdExecutionResult {
  const intent = classifyConfirmationReply(reply);
  const logs: Array<{ tag: LogTag; message: string }> = [
    { tag: 'LOCAL_TRANSCRIPT', message: reply },
  ];
  let current = state;
  const spokenLines: string[] = [];

  if (intent === 'cancel_all') {
    current = appendAudit(current, {
      action: 'multi_cmd_cancel_all',
      tier: 'gate',
      outcome: 'cancelled',
      detail: `Aborted "${pending.actionLabel}" and ${pending.remainingSteps.length} remaining step(s).`,
    });
    logs.push({ tag: 'MULTI_CMD_DONE', message: 'aborted_by_user' });
    return {
      steps: [pending.command, ...pending.remainingSteps],
      spokenLines: ['Cancelled all queued actions.'],
      pendingConfirmation: null,
      nextState: current,
      logs,
    };
  }

  if (intent === 'no') {
    current = appendAudit(current, {
      action: 'confirmation_declined',
      tier: 'gate',
      outcome: 'cancelled',
      detail: `Declined: ${pending.actionLabel}`,
    });
    spokenLines.push(`Cancelled ${pending.actionLabel}.`);
  } else if (intent === 'skip') {
    current = appendAudit(current, {
      action: 'confirmation_skipped',
      tier: 'gate',
      outcome: 'skipped',
      detail: `Skipped: ${pending.actionLabel}`,
    });
    spokenLines.push(`Skipped ${pending.actionLabel}.`);
  } else if (intent === 'yes') {
    const executed = routeCommand(pending.command, current, true);
    current = executed.nextState;
    logs.push({ tag: 'ACTION_EXECUTED', message: executed.action });
    spokenLines.push(executed.spokenResponse);
  } else {
    logs.push({ tag: 'MULTI_CMD_PAUSED', message: `awaiting_clear_reply="${pending.actionLabel}"` });
    return {
      steps: [pending.command, ...pending.remainingSteps],
      spokenLines: [`Please say yes, no, skip, or cancel all for: ${pending.actionLabel}.`],
      pendingConfirmation: pending,
      nextState: current,
      logs,
    };
  }

  // Resume remaining steps if any
  let openedApp: OpenedAppInfo | null = null;
  for (let i = 0; i < pending.remainingSteps.length; i++) {
    const step = pending.remainingSteps[i];
    logs.push({ tag: 'MULTI_CMD_RUN', message: `resume="${step}"` });
    const decision = routeCommand(step, current, false);
    logs.push({ tag: 'ROUTE', message: `tier=${decision.tier} action=${decision.action}` });
    current = decision.nextState;

    if (decision.targetPackage && decision.targetAppLabel) {
      openedApp = {
        label: decision.targetAppLabel,
        pkg: decision.targetPackage,
        url: decision.targetUrl,
      };
    }

    if (decision.requiresConfirmation) {
      const rest = pending.remainingSteps.slice(i + 1);
      logs.push({
        tag: 'MULTI_CMD_PAUSED',
        message: `gate="${decision.confirmationLabel}" remaining=${rest.length}`,
      });
      spokenLines.push(decision.spokenResponse);
      return {
        steps: pending.remainingSteps,
        spokenLines,
        pendingConfirmation: {
          actionLabel: decision.confirmationLabel ?? step,
          command: step,
          remainingSteps: rest,
          originalTranscript: pending.originalTranscript,
        },
        openedApp,
        nextState: current,
        logs,
      };
    }

    logs.push({ tag: 'ACTION_EXECUTED', message: decision.action });
    spokenLines.push(decision.spokenResponse);
  }

  logs.push({ tag: 'MULTI_CMD_DONE', message: 'queue_resumed_and_completed' });
  return {
    steps: [pending.command, ...pending.remainingSteps],
    spokenLines,
    pendingConfirmation: null,
    openedApp,
    nextState: current,
    logs,
  };
}
