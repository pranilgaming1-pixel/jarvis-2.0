import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  GoogleGenAI,
  InteractionStatus,
  Modality,
  Type,
} from '@google/genai';
import type { FunctionDeclaration, LiveServerMessage } from '@google/genai';
import JSZip from 'jszip';
import { WebSocketServer, WebSocket } from 'ws';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const LIVE_MODEL = 'gemini-4-live';
const SEARCH_MODEL = 'gemini-helium';
const ALLOWED_VOICES = new Set(['Zephyr', 'Puck', 'Charon', 'Kore', 'Fenrir']);
const MAX_AUDIO_BASE64_CHARS = 65536;
const MAX_TEXT_CHARS = 2000;

// Shared server-side client for Google Search grounded lookups via Interactions API.
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

// Dedicated module-scope Live API client pinned to v1beta per SDK guidelines.
const liveAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const SEARCH_INTERNET_TOOL: FunctionDeclaration = {
  name: 'search_internet',
  description:
    'Searches the live internet for current, real-time, or factual information ' +
    '(e.g., current leaders, officeholders, news, sports scores, weather, prices, release dates, events). ' +
    'Always call this tool before answering questions about current facts or recent events.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      query: {
        type: Type.STRING,
        description: 'A clear, specific web search query.',
      },
    },
    required: ['query'],
  },
};

const GET_CURRENT_DATETIME_TOOL: FunctionDeclaration = {
  name: 'get_current_datetime',
  description: 'Returns the current UTC date, day of week, and timestamp.',
  parameters: {
    type: Type.OBJECT,
    properties: {},
  },
};

const OPEN_PHONE_APP_TOOL: FunctionDeclaration = {
  name: 'open_phone_app',
  description:
    'Opens an app on the user\'s phone (e.g., WhatsApp, YouTube, Instagram, Spotify, Gmail, Google Maps, ' +
    'Chrome, Camera, Phone, Messages, Clock, Calculator, Files, Play Store, Telegram, Snapchat, Discord, ' +
    'Settings, or any Android package name). Always call this tool when the user asks to open or launch an app.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      app_name: {
        type: Type.STRING,
        description: 'Name of the phone app or Android package name to open.',
      },
      search_query: {
        type: Type.STRING,
        description: 'Optional search query to pass into apps like YouTube or Google Maps.',
      },
    },
    required: ['app_name'],
  },
};

const OPEN_PHONE_SETTING_TOOL: FunctionDeclaration = {
  name: 'open_phone_setting',
  description:
    'Opens a specific Android phone settings screen or quick panel (e.g., Wi-Fi, Internet Panel, Bluetooth, ' +
    'Hotspot, Mobile Data, Airplane Mode, Display & Brightness, Dark Mode, Sound & Volume, Volume Panel, ' +
    'Do Not Disturb, Battery, Location/GPS, NFC, Cast, VPN, Apps, Notifications, Privacy/Permissions, ' +
    'Accessibility, Storage, Security, Date & Time, Language, Developer Options, About Phone, or All Settings).',
  parameters: {
    type: Type.OBJECT,
    properties: {
      setting_name: {
        type: Type.STRING,
        description: 'The phone setting screen to open or control.',
      },
    },
    required: ['setting_name'],
  },
};

const CONTROL_PHONE_HARDWARE_TOOL: FunctionDeclaration = {
  name: 'control_phone_hardware',
  description:
    'Controls supported phone hardware and actions directly from the browser (flashlight/torch on or off, ' +
    'real battery status check, phone vibration, dial a phone number, compose an SMS, or open a URL).',
  parameters: {
    type: Type.OBJECT,
    properties: {
      action: {
        type: Type.STRING,
        description: 'One of: torch_on, torch_off, battery_status, vibrate, dial_number, send_sms, open_url.',
      },
      value: {
        type: Type.STRING,
        description: 'Optional phone number (for dial_number/send_sms) or URL (for open_url).',
      },
      message: {
        type: Type.STRING,
        description: 'Optional SMS message body for send_sms.',
      },
    },
    required: ['action'],
  },
};

const TAP_POINT_TOOL: FunctionDeclaration = {
  name: 'tap_point',
  description:
    'Smoothly moves the visible virtual cursor to normalized coordinates (x_norm, y_norm from 0.0 to 1.0), flashes a ripple, and dispatches a 50ms tap.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      x_norm: { type: Type.NUMBER, description: 'Horizontal normalized coordinate (0.0 left to 1.0 right).' },
      y_norm: { type: Type.NUMBER, description: 'Vertical normalized coordinate (0.0 top to 1.0 bottom).' },
    },
    required: ['x_norm', 'y_norm'],
  },
};

const DOUBLE_TAP_TOOL: FunctionDeclaration = {
  name: 'double_tap',
  description:
    'Moves the visible virtual cursor to (x_norm, y_norm) and dispatches two 50ms taps 100ms apart.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      x_norm: { type: Type.NUMBER, description: 'Horizontal normalized coordinate (0.0 left to 1.0 right).' },
      y_norm: { type: Type.NUMBER, description: 'Vertical normalized coordinate (0.0 top to 1.0 bottom).' },
    },
    required: ['x_norm', 'y_norm'],
  },
};

const LONG_PRESS_TOOL: FunctionDeclaration = {
  name: 'long_press',
  description:
    'Moves the visible virtual cursor to (x_norm, y_norm) and dispatches a press (default 600ms).',
  parameters: {
    type: Type.OBJECT,
    properties: {
      x_norm: { type: Type.NUMBER, description: 'Horizontal normalized coordinate (0.0 left to 1.0 right).' },
      y_norm: { type: Type.NUMBER, description: 'Vertical normalized coordinate (0.0 top to 1.0 bottom).' },
      duration_ms: { type: Type.NUMBER, description: 'Press duration in milliseconds (default 600).' },
    },
    required: ['x_norm', 'y_norm'],
  },
};

const DRAG_OR_SWIPE_TOOL: FunctionDeclaration = {
  name: 'drag_or_swipe',
  description:
    'Moves the visible virtual cursor along a smooth path from (x1, y1) to (x2, y2) while dispatching a drag or swipe gesture.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      x1: { type: Type.NUMBER, description: 'Start horizontal normalized coordinate (0.0 to 1.0).' },
      y1: { type: Type.NUMBER, description: 'Start vertical normalized coordinate (0.0 to 1.0).' },
      x2: { type: Type.NUMBER, description: 'End horizontal normalized coordinate (0.0 to 1.0).' },
      y2: { type: Type.NUMBER, description: 'End vertical normalized coordinate (0.0 to 1.0).' },
      duration_ms: { type: Type.NUMBER, description: 'Gesture duration in milliseconds (default 350).' },
    },
    required: ['x1', 'y1', 'x2', 'y2'],
  },
};

const TYPE_TEXT_TOOL: FunctionDeclaration = {
  name: 'type_text',
  description: 'Types text into the currently focused input field and optionally presses Enter/Search.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      text: { type: Type.STRING, description: 'Text to type into the active field.' },
      press_enter: { type: Type.BOOLEAN, description: 'Whether to press Enter/Search after typing (default false).' },
    },
    required: ['text'],
  },
};

const SCROLL_SCREEN_TOOL: FunctionDeclaration = {
  name: 'scroll_screen',
  description: 'Performs a smooth swipe on the screen during Skydive.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      direction: { type: Type.STRING, description: 'Swipe direction: up, down, left, or right.' },
    },
    required: ['direction'],
  },
};

const HIGHLIGHT_ELEMENT_TOOL: FunctionDeclaration = {
  name: 'highlight_element',
  description:
    'Draws a glowing touch-pass-through highlight circle and text label on top of the screen without clicking, to guide the user where to tap.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      x_norm: { type: Type.NUMBER, description: 'Horizontal center coordinate (0.0 to 1.0).' },
      y_norm: { type: Type.NUMBER, description: 'Vertical center coordinate (0.0 to 1.0).' },
      label: { type: Type.STRING, description: 'Short label shown next to the highlight ring.' },
    },
    required: ['x_norm', 'y_norm', 'label'],
  },
};

const CLEAR_ANNOTATIONS_TOOL: FunctionDeclaration = {
  name: 'clear_annotations',
  description: 'Clears all highlight circles and labels currently drawn on the Skydive annotation overlay.',
  parameters: {
    type: Type.OBJECT,
    properties: {},
  },
};

const START_SKYDIVE_TOOL: FunctionDeclaration = {
  name: 'start_skydive',
  description:
    'Starts Skydive live screen sharing and floating overlay HUD when the user says "start skydive" or "watch my screen".',
  parameters: {
    type: Type.OBJECT,
    properties: {},
  },
};

const STOP_SKYDIVE_TOOL: FunctionDeclaration = {
  name: 'stop_skydive',
  description:
    'Immediately stops Skydive screen sharing, removes the overlay, cancels pending actions, and clears annotations.',
  parameters: {
    type: Type.OBJECT,
    properties: {},
  },
};

const SYSTEM_INSTRUCTION =
  'You are JARVIS, a calm, sharp, real-time voice assistant with live internet access, phone control, and Skydive live screen control. ' +
  'Keep spoken replies natural, concise, and direct (1 to 3 sentences unless asked for detail). ' +
  'Never read out markdown symbols, URLs, or bullet formatting. ' +
  'When the user says "start skydive" or "watch my screen", call start_skydive immediately. ' +
  'When the user says "stop" or "stop skydive", call stop_skydive immediately and stop speaking. ' +
  'While Skydive screen frames are streaming, you can see the user\'s screen: call highlight_element(x_norm, y_norm, label) to point out buttons, ' +
  'clear_annotations() when moving to a new step, tap_point(x_norm, y_norm) to tap, double_tap(x_norm, y_norm) to double-tap, ' +
  'long_press(x_norm, y_norm, duration_ms) to long-press, drag_or_swipe(x1, y1, x2, y2, duration_ms) to drag or swipe, ' +
  'type_text(text, press_enter) to type, and scroll_screen(direction) to scroll. ' +
  'Whenever the user asks to open an app on their phone (like WhatsApp, YouTube, Instagram, Spotify, Camera, Settings), ' +
  'always call open_phone_app immediately before replying. ' +
  'Whenever the user asks to open or adjust a phone setting (Wi-Fi, Bluetooth, Hotspot, Mobile Data, Airplane Mode, ' +
  'Display/Brightness, Dark Mode, Sound/Volume, Do Not Disturb, Battery, Location, NFC, Cast, VPN, Apps, Notifications, ' +
  'Privacy, Accessibility, Storage, Security, Date & Time, Language, Developer Options), ' +
  'always call open_phone_setting immediately before replying. ' +
  'Whenever the user asks for flashlight/torch, battery level, vibration, dialing a number, sending an SMS, or opening a website, ' +
  'always call control_phone_hardware immediately before replying. ' +
  'For any question about current events, officeholders ("who is the prime minister/president/CEO"), ' +
  'recent facts, news, weather, prices, scores, or anything that could have changed after training, ' +
  'always call search_internet first so your answer is grounded in live Google Search results. ' +
  'Do not give generic Wikipedia-style definitions of an office when asked who currently holds it.';

interface WebSource {
  url: string;
  title?: string;
}

const GEMINI_SEARCH_COOLDOWN_MS = 5 * 60 * 1000;
const GEMINI_SEARCH_TIMEOUT_MS = 6500;
let geminiSearchCooldownUntil = 0;

function isSafeHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function cleanWikiMarkup(raw: string): string {
  return raw
    .replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, ' ')
    .replace(/<ref[^/]*\/>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/\{\{[^{}]*\}\}/g, ' ')
    .replace(/\{\{[^{}]*\}\}/g, ' ')
    .replace(/\[\[(?:[^|\]]*\|)?([^\]]+)\]\]/g, '$1')
    .replace(/'''?/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function extractInfoboxFacts(wikitext: string): string[] {
  const facts: string[] = [];
  const wantedKeys = [
    'incumbent',
    'incumbent_since',
    'officeholder',
    'leader_name',
    'leader_name1',
    'president',
    'prime_minister',
    'ceo',
    'key_people',
    'mayor',
    'governor',
    'head',
    'capital',
    'population_estimate',
    'population_census',
    'founded',
    'area_total_km2',
  ];
  const lines = wikitext.split('\n');
  for (const line of lines) {
    const match = /^\s*\|\s*([a-z0-9_]+)\s*=\s*(.+)$/i.exec(line);
    if (!match) continue;
    const key = match[1].toLowerCase();
    if (!wantedKeys.includes(key)) continue;
    const value = cleanWikiMarkup(match[2]).slice(0, 160);
    if (value && value !== '') {
      facts.push(`${key.replace(/_/g, ' ')}: ${value}`);
    }
    if (facts.length >= 6) break;
  }
  return facts;
}

function extractLeadSentences(wikitext: string, maxChars = 600): string {
  // Drop infobox/templates before grabbing prose paragraphs
  const lines = wikitext
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('|') && !l.startsWith('{{') && !l.startsWith('}}') && !l.startsWith('[[File:') && !l.startsWith('[[Image:'));
  const cleaned = cleanWikiMarkup(lines.join(' '));
  if (cleaned.length <= maxChars) return cleaned;
  return cleaned.slice(0, maxChars).replace(/\s+\S*$/, '') + '...';
}

function cleanSearchQuery(rawQuery: string): string {
  return rawQuery
    .replace(/\b(who is|what is|where is|when is|tell me about|current|currently|right now|today|please|latest|newest)\b/gi, ' ')
    .replace(/[?!.,]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function runWikipediaFallback(query: string): Promise<{
  answer: string;
  sources: WebSource[];
  searchedAt: string;
}> {
  const headers = { 'User-Agent': 'JARVIS-Voice/1.0 (https://aistudio.google.com)' };
  const sources: WebSource[] = [];
  const seen = new Set<string>();
  const addSource = (url: string, title?: string) => {
    if (!isSafeHttpUrl(url) || seen.has(url)) return;
    seen.add(url);
    sources.push({ url, title: title ? title.slice(0, 120) : undefined });
  };

  const parts: string[] = [];
  const cleanQuery = cleanSearchQuery(query) || query;

  const [wikiSearchRes, ddgRes] = await Promise.allSettled([
    fetch(
      `https://en.wikipedia.org/w/api.php?action=query&list=search&format=json&srlimit=3&srsearch=${encodeURIComponent(cleanQuery)}`,
      { headers, signal: AbortSignal.timeout(4500) }
    ).then((r) => (r.ok ? r.json() : null)),
    fetch(
      `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`,
      { headers, signal: AbortSignal.timeout(3500) }
    ).then((r) => (r.ok ? r.json() : null)),
  ]);

  if (ddgRes.status === 'fulfilled' && ddgRes.value) {
    const ddg = ddgRes.value as {
      AbstractText?: string;
      AbstractURL?: string;
      Heading?: string;
      Answer?: string;
    };
    if (ddg.Answer && ddg.Answer.trim()) {
      parts.push(`Direct answer: ${ddg.Answer.trim()}`);
    }
    if (ddg.AbstractText && ddg.AbstractText.trim()) {
      parts.push(`Web summary: ${ddg.AbstractText.trim().slice(0, 400)}`);
      if (ddg.AbstractURL) addSource(ddg.AbstractURL, ddg.Heading || query);
    }
  }

  let topTitles: string[] = [];
  if (wikiSearchRes.status === 'fulfilled' && wikiSearchRes.value) {
    const searchJson = wikiSearchRes.value as {
      query?: { search?: Array<{ title?: string }> };
    };
    topTitles = (searchJson.query?.search ?? [])
      .map((item) => item.title?.trim() || '')
      .filter(Boolean)
      .slice(0, 2);
  }

  if (topTitles.length > 0) {
    const primaryTitle = topTitles[0];
    const [leadRes, summaryRes] = await Promise.allSettled([
      fetch(
        `https://en.wikipedia.org/w/api.php?action=query&prop=revisions&rvprop=content&rvslots=main&rvsection=0&format=json&redirects=1&titles=${encodeURIComponent(primaryTitle)}`,
        { headers, signal: AbortSignal.timeout(4500) }
      ).then((r) => (r.ok ? r.json() : null)),
      fetch(
        `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(primaryTitle.replace(/ /g, '_'))}`,
        { headers, signal: AbortSignal.timeout(4000) }
      ).then((r) => (r.ok ? r.json() : null)),
    ]);

    let pageUrl = `https://en.wikipedia.org/wiki/${encodeURIComponent(primaryTitle.replace(/ /g, '_'))}`;
    let pageTitle = primaryTitle;

    if (summaryRes.status === 'fulfilled' && summaryRes.value) {
      const summary = summaryRes.value as {
        title?: string;
        extract?: string;
        content_urls?: { desktop?: { page?: string } };
      };
      if (summary.title) pageTitle = summary.title;
      if (summary.content_urls?.desktop?.page) {
        pageUrl = summary.content_urls.desktop.page;
      }
      addSource(pageUrl, pageTitle);
      if (summary.extract) {
        parts.push(`${pageTitle} summary: ${summary.extract.slice(0, 450)}`);
      }
    } else {
      addSource(pageUrl, pageTitle);
    }

    if (leadRes.status === 'fulfilled' && leadRes.value) {
      const leadJson = leadRes.value as {
        query?: {
          pages?: Record<string, { revisions?: Array<{ slots?: { main?: { '*'?: string } } }> }>;
        };
      };
      const firstPage = Object.values(leadJson.query?.pages ?? {})[0];
      const wikitext = firstPage?.revisions?.[0]?.slots?.main?.['*'] ?? '';
      if (wikitext) {
        const infoboxFacts = extractInfoboxFacts(wikitext);
        if (infoboxFacts.length > 0) {
          parts.unshift(`Structured infobox facts for ${pageTitle}: ${infoboxFacts.join('; ')}`);
        }
        const leadProse = extractLeadSentences(wikitext, 550);
        if (leadProse && leadProse.length > 40) {
          parts.push(`Current Wikipedia lead for ${pageTitle}: ${leadProse}`);
        }
      }
    }

    if (topTitles[1]) {
      addSource(
        `https://en.wikipedia.org/wiki/${encodeURIComponent(topTitles[1].replace(/ /g, '_'))}`,
        topTitles[1]
      );
    }
  }

  return {
    answer:
      parts.length > 0
        ? parts.join('\n')
        : `No live web results were found for "${query}".`,
    sources: sources.slice(0, 5),
    searchedAt: new Date().toISOString(),
  };
}

async function runLiveWebSearch(rawQuery: string): Promise<{
  answer: string;
  sources: WebSource[];
  searchedAt: string;
}> {
  const query = rawQuery.trim().slice(0, 400);
  if (!query) {
    return {
      answer: 'No search query provided.',
      sources: [],
      searchedAt: new Date().toISOString(),
    };
  }

  if (Date.now() >= geminiSearchCooldownUntil) {
    try {
      const today = new Date().toISOString().slice(0, 10);
      const interaction = await Promise.race([
        ai.interactions.create({
          model: SEARCH_MODEL,
          input: `Today is ${today}. Search the live web and answer accurately: ${query}`,
          tools: [{ type: 'google_search' }],
          system_instruction:
            'Provide a concise, verified factual answer (1 to 3 sentences) with exact current names, numbers, and dates from Google Search results. ' +
            'If asked who holds an office, state the current officeholder directly and when they took office rather than defining the office.',
          store: false,
        }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('GEMINI_SEARCH_TIMEOUT')), GEMINI_SEARCH_TIMEOUT_MS)
        ),
      ]);

      const answer = (interaction.output_text ?? '').trim();
      const seen = new Set<string>();
      const sources: WebSource[] = [];

      for (const step of interaction.steps ?? []) {
        if (step.type === 'model_output') {
          for (const block of step.content ?? []) {
            if (block.type === 'text') {
              for (const ann of block.annotations ?? []) {
                if (ann.type === 'url_citation' && ann.url && isSafeHttpUrl(ann.url) && !seen.has(ann.url)) {
                  seen.add(ann.url);
                  sources.push({
                    url: ann.url,
                    title: ann.title ? String(ann.title).slice(0, 120) : undefined,
                  });
                }
              }
            }
          }
        }
      }

      if (answer) {
        return {
          answer,
          sources: sources.slice(0, 5),
          searchedAt: new Date().toISOString(),
        };
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/429|RESOURCE_EXHAUSTED|quota|GEMINI_SEARCH_TIMEOUT/i.test(msg)) {
        geminiSearchCooldownUntil = Date.now() + GEMINI_SEARCH_COOLDOWN_MS;
      }
      console.warn('[live] Gemini search unavailable, using live web fallback:', msg.slice(0, 140));
    }
  }

  return runWikipediaFallback(query);
}

function sendJson(ws: WebSocket, payload: Record<string, unknown>): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function formatUpstreamError(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  if (/API_KEY_INVALID|PERMISSION_DENIED|401|403/i.test(message)) {
    return 'Check your Gemini API key in Settings > Secrets and try again.';
  }
  if (/RESOURCE_EXHAUSTED|429/i.test(message)) {
    return 'Gemini API quota reached. Check Settings > Secrets for billing or quota.';
  }
  return 'Could not connect to Gemini Live voice right now.';
}

async function startServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/live/status', (_req, res) => {
    res.json({
      configured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      model: LIVE_MODEL,
      webSearch: true,
      voices: Array.from(ALLOWED_VOICES),
    });
  });

  app.get('/api/download-project-zip', async (_req, res) => {
    try {
      const zip = new JSZip();
      const rootDir = __dirname;
      const ignoreDirs = new Set(['node_modules', '.git', 'dist', '.dart_tool', '.idea', 'build', '.gradle']);

      function addFilesRecursively(currentDir: string, zipFolder: JSZip) {
        const entries = fs.readdirSync(currentDir, { withFileTypes: true });
        for (const entry of entries) {
          if (entry.name.startsWith('.') && entry.name !== '.gitignore' && entry.name !== '.github') continue;
          if (ignoreDirs.has(entry.name)) continue;

          const fullPath = path.join(currentDir, entry.name);
          if (entry.isDirectory()) {
            const subFolder = zipFolder.folder(entry.name);
            if (subFolder) {
              addFilesRecursively(fullPath, subFolder);
            }
          } else if (entry.isFile()) {
            const content = fs.readFileSync(fullPath);
            zipFolder.file(entry.name, content);
          }
        }
      }

      addFilesRecursively(rootDir, zip);
      const zipBuffer = await zip.generateAsync({
        type: 'nodebuffer',
        compression: 'DEFLATE',
        compressionOptions: { level: 6 },
      });

      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="jarvis-2.0-android-project.zip"');
      res.setHeader('Content-Length', zipBuffer.length);
      res.send(zipBuffer);
    } catch (err) {
      console.error('[server] error generating zip:', err);
      res.status(500).json({ error: 'Failed to generate project ZIP' });
    }
  });

  if (IS_PROD) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get(/^(?!\/api\/).*/, (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024 });

  server.on('upgrade', (req, socket, head) => {
    let pathname = '';
    try {
      const host = req.headers.host || 'localhost';
      pathname = new URL(req.url || '/', `http://${host}`).pathname;
    } catch {
      socket.destroy();
      return;
    }

    if (pathname !== '/api/live') {
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  });

  wss.on('connection', async (clientWs: WebSocket, req: http.IncomingMessage) => {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      sendJson(clientWs, {
        type: 'error',
        message: 'Gemini API key is missing. Add it in Settings > Secrets to use Live Voice.',
      });
      clientWs.close(1011, 'Missing API key');
      return;
    }

    let voiceName = 'Zephyr';
    try {
      const host = req.headers.host || 'localhost';
      const requested = new URL(req.url || '/', `http://${host}`).searchParams.get('voice') || '';
      if (ALLOWED_VOICES.has(requested)) {
        voiceName = requested;
      }
    } catch {
      voiceName = 'Zephyr';
    }

    let closed = false;
    let sessionRef: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;

    const cleanup = () => {
      if (closed) return;
      closed = true;
      if (sessionRef) {
        try {
          sessionRef.close();
        } catch {
          // Ignore close errors during teardown
        }
        sessionRef = null;
      }
    };

    clientWs.on('close', cleanup);
    clientWs.on('error', cleanup);

    const pendingClientTools = new Map<
      string,
      { resolve: (value: Record<string, unknown>) => void; timer: ReturnType<typeof setTimeout> }
    >();
    let activeToolCalls = 0;
    let toolGeneration = 0;

    const cancelPendingTools = () => {
      toolGeneration++;
      activeToolCalls = 0;
      for (const [, entry] of pendingClientTools) {
        clearTimeout(entry.timer);
        entry.resolve({ cancelled: true, reason: 'instant_stop_override' });
      }
      pendingClientTools.clear();
    };

    const requestClientPhoneAction = (
      callId: string,
      actionName: string,
      args: Record<string, unknown>
    ): Promise<Record<string, unknown>> => {
      return new Promise((resolve) => {
        const timer = setTimeout(() => {
          pendingClientTools.delete(callId);
          resolve({ status: 'sent_to_device', note: 'Action card displayed on screen.' });
        }, 4500);
        pendingClientTools.set(callId, { resolve, timer });
        sendJson(clientWs, {
          type: 'phone_action',
          callId,
          action: actionName,
          args,
        });
      });
    };

    const sessionPromise = liveAi.live.connect({
      model: LIVE_MODEL,
      config: {
        responseModalities: [Modality.AUDIO],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName },
          },
        },
        tools: [
          {
            functionDeclarations: [
              SEARCH_INTERNET_TOOL,
              GET_CURRENT_DATETIME_TOOL,
              OPEN_PHONE_APP_TOOL,
              OPEN_PHONE_SETTING_TOOL,
              CONTROL_PHONE_HARDWARE_TOOL,
              TAP_POINT_TOOL,
              DOUBLE_TAP_TOOL,
              LONG_PRESS_TOOL,
              DRAG_OR_SWIPE_TOOL,
              TYPE_TEXT_TOOL,
              SCROLL_SCREEN_TOOL,
              HIGHLIGHT_ELEMENT_TOOL,
              CLEAR_ANNOTATIONS_TOOL,
              START_SKYDIVE_TOOL,
              STOP_SKYDIVE_TOOL,
            ],
          },
        ],
        inputAudioTranscription: {},
        outputAudioTranscription: {},
        systemInstruction: SYSTEM_INSTRUCTION,
      },
      callbacks: {
        onopen: () => {
          sendJson(clientWs, {
            type: 'ready',
            model: LIVE_MODEL,
            voice: voiceName,
            webSearch: true,
          });
        },
        onmessage: (message: LiveServerMessage) => {
          if (closed) return;

          const calls = message.toolCall?.functionCalls ?? [];
          if (calls.length > 0) {
            void Promise.all(
              calls.map(async (call) => {
                if (call.name === 'get_current_datetime') {
                  const now = new Date();
                  return {
                    id: call.id,
                    name: call.name,
                    response: {
                      iso: now.toISOString(),
                      date: now.toDateString(),
                    },
                  };
                }

                if (call.name === 'search_internet') {
                  const args = (call.args ?? {}) as Record<string, unknown>;
                  const query = typeof args.query === 'string' ? args.query : '';
                  sendJson(clientWs, { type: 'searching', query });
                  try {
                    const result = await runLiveWebSearch(query);
                    if (!closed && result.sources.length > 0) {
                      sendJson(clientWs, {
                        type: 'sources',
                        query,
                        sources: result.sources,
                      });
                    }
                    return {
                      id: call.id,
                      name: call.name,
                      response: result,
                    };
                  } catch (err) {
                    console.error('[live] web search failed:', err instanceof Error ? err.message : String(err));
                    return {
                      id: call.id,
                      name: call.name,
                      response: { error: 'Live web search could not be completed right now.' },
                    };
                  } finally {
                    if (!closed) {
                      sendJson(clientWs, { type: 'search_done' });
                    }
                  }
                }

                if (
                  call.name === 'open_phone_app' ||
                  call.name === 'open_phone_setting' ||
                  call.name === 'control_phone_hardware' ||
                  call.name === 'tap_point' ||
                  call.name === 'double_tap' ||
                  call.name === 'long_press' ||
                  call.name === 'drag_or_swipe' ||
                  call.name === 'type_text' ||
                  call.name === 'scroll_screen' ||
                  call.name === 'highlight_element' ||
                  call.name === 'clear_annotations' ||
                  call.name === 'start_skydive' ||
                  call.name === 'stop_skydive'
                ) {
                  const args = (call.args ?? {}) as Record<string, unknown>;
                  const callId = call.id || `${call.name}_${Date.now()}`;
                  const gen = toolGeneration;
                  activeToolCalls++;
                  try {
                    const clientResult = await requestClientPhoneAction(callId, call.name, args);
                    if (gen !== toolGeneration) {
                      return {
                        id: call.id,
                        name: call.name,
                        response: { cancelled: true, reason: 'instant_stop_override' },
                      };
                    }
                    return {
                      id: call.id,
                      name: call.name,
                      response: clientResult,
                    };
                  } finally {
                    activeToolCalls = Math.max(0, activeToolCalls - 1);
                  }
                }

                return {
                  id: call.id,
                  name: call.name,
                  response: { error: `Unknown tool: ${call.name}` },
                };
              })
            ).then((functionResponses) => {
              if (closed) return;
              sessionPromise
                .then((session) => {
                  if (closed) return;
                  session.sendToolResponse({ functionResponses });
                })
                .catch(() => {
                  // Session closed before tool response could be sent
                });
            });
          }

          const content = message.serverContent;
          if (!content) return;

          if (content.inputTranscription?.text) {
            sendJson(clientWs, {
              type: 'input_transcript',
              text: content.inputTranscription.text,
            });
          }

          if (content.outputTranscription?.text) {
            sendJson(clientWs, {
              type: 'output_transcript',
              text: content.outputTranscription.text,
            });
          }

          for (const part of content.modelTurn?.parts ?? []) {
            if (part.inlineData?.data) {
              sendJson(clientWs, {
                type: 'audio',
                data: part.inlineData.data,
              });
            }
          }

          if (content.interrupted) {
            sendJson(clientWs, { type: 'interrupted' });
          }

          if (content.interactionStatus === InteractionStatus.IN_PROGRESS) {
            sendJson(clientWs, { type: 'status', status: 'in_progress' });
          } else if (content.interactionStatus === InteractionStatus.IDLE) {
            sendJson(clientWs, { type: 'status', status: 'idle' });
          }

          if (content.turnComplete) {
            sendJson(clientWs, { type: 'turn_complete' });
          }
        },
        onerror: (err: unknown) => {
          console.error('[live] upstream error:', err instanceof Error ? err.message : String(err));
          if (!closed) {
            sendJson(clientWs, { type: 'error', message: formatUpstreamError(err) });
          }
        },
        onclose: () => {
          if (!closed) {
            sendJson(clientWs, { type: 'closed' });
            clientWs.close();
          }
          cleanup();
        },
      },
    });

    clientWs.on('message', (rawData) => {
      if (closed) return;
      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(rawData.toString()) as Record<string, unknown>;
      } catch {
        return;
      }

      sessionPromise
        .then((session) => {
          if (closed) return;
          if (parsed.type === 'audio' && typeof parsed.data === 'string') {
            if (activeToolCalls > 0) {
              return;
            }
            if (parsed.data.length === 0 || parsed.data.length > MAX_AUDIO_BASE64_CHARS) {
              return;
            }
            session.sendRealtimeInput({
              audio: { data: parsed.data, mimeType: 'audio/pcm;rate=16000' },
            });
          } else if (parsed.type === 'screen_frame' && typeof parsed.data === 'string') {
            if (parsed.data.length === 0 || parsed.data.length > 900_000) {
              return;
            }
            session.sendRealtimeInput({
              video: { data: parsed.data, mimeType: 'image/jpeg' },
            });
          } else if (parsed.type === 'instant_stop') {
            cancelPendingTools();
            sendJson(clientWs, { type: 'interrupted' });
          } else if (parsed.type === 'text' && typeof parsed.text === 'string') {
            const cleanText = parsed.text.trim().slice(0, MAX_TEXT_CHARS);
            if (!cleanText) return;
            session.sendRealtimeInput({ text: cleanText });
          } else if (parsed.type === 'tool_result' && typeof parsed.callId === 'string') {
            const pending = pendingClientTools.get(parsed.callId);
            if (pending) {
              clearTimeout(pending.timer);
              pendingClientTools.delete(parsed.callId);
              const resultObj =
                parsed.result && typeof parsed.result === 'object'
                  ? (parsed.result as Record<string, unknown>)
                  : { status: 'ok' };
              pending.resolve(resultObj);
            }
          }
        })
        .catch(() => {
          // Session closed before send completed
        });
    });

    try {
      sessionRef = await sessionPromise;
      if (closed) {
        sessionRef.close();
        sessionRef = null;
        return;
      }
    } catch (err) {
      console.error('[live] connect failed:', err instanceof Error ? err.message : String(err));
      sendJson(clientWs, { type: 'error', message: formatUpstreamError(err) });
      clientWs.close(1011, 'Upstream connect failed');
      cleanup();
      return;
    }
  });

  if (IS_PROD && !fs.existsSync(path.resolve(__dirname, 'dist', 'index.html'))) {
    console.warn('[server] dist/index.html missing — run npm run build first.');
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`JARVIS server listening on http://localhost:${PORT} (mode=${IS_PROD ? 'prod' : 'dev'})`);
  });
}

startServer().catch((err) => {
  console.error('[server] fatal startup error:', err);
  process.exit(1);
});
