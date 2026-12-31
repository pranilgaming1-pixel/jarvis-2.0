export type QuestionIntent = 'incumbent' | 'definition' | 'howTo' | 'fact';

export interface AnswerCandidate {
  source: string;
  text: string;
  url: string;
  baseConfidence: number;
  isStructuredEntity?: boolean;
  entityName?: string;
  roleLabel?: string;
  sinceDate?: string;
  sinceIso?: string;
}

export interface ExtractedAnswer {
  intent: QuestionIntent;
  directAnswer: string;
  summary: string;
  personBio?: string;
  entityName?: string;
  sinceDate?: string;
  roleLabel?: string;
  sourceUrl: string;
  provider: string;
  confidence: number;
  usedFallback: boolean;
  steps: string[];
}

export interface IncumbentMatch {
  name: string;
  role?: string;
  sinceDate?: string;
}

const REFRESH_RE = /^(?:refresh|update|recheck|re-check)\s+(.+)$/i;
const INCUMBENT_RE =
  /\b(who\s+is|whos|who\s+are|current|incumbent|prime\s+minister|president|ceo|chief\s+executive|mayor|governor|chancellor|head\s+of\s+state|leader|chairperson|director|foreign\s+minister|home\s+minister|finance\s+minister)\b/i;
const HOWTO_RE = /^(?:how\s+to|how\s+do\s+i|how\s+can\s+i|steps\s+to|guide\s+to)\b/i;
const DEFINITION_RE = /^(?:what\s+is|whats|define|explain|meaning\s+of|what\s+does)\b/i;
const DEF_BOILERPLATE_RE =
  /\b(is\s+the\s+head\s+of\s+government|is\s+the\s+head\s+of\s+state|is\s+an?\s+(?:office|position|role|title|political\s+office|highest-ranking)|refers\s+to|is\s+a\s+type\s+of|leads\s+the\s+council\s+of\s+ministers|holds\s+the\s+chief\s+executive\s+authority)\b/i;

const SMALL_WORDS = new Set(['of', 'the', 'and', 'in', 'for', 'to', 'at', 'on', 'by']);
const ACRONYMS = new Set(['ceo', 'cfo', 'cto', 'pm', 'us', 'usa', 'uk', 'un', 'eu']);
const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export function formatRoleTitle(role: string): string {
  const clean = role.trim().replace(/\s+/g, ' ');
  if (!clean) return '';
  return clean
    .split(' ')
    .map((word, idx) => {
      const lower = word.toLowerCase();
      if (ACRONYMS.has(lower)) return lower.toUpperCase();
      if (idx > 0 && SMALL_WORDS.has(lower)) return lower;
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(' ');
}

export function formatWikidataDate(rawTime?: string | null): string | undefined {
  if (!rawTime) return undefined;
  const m = rawTime.match(/^\+?(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return undefined;
  const year = m[1];
  const monthNum = Number(m[2]);
  const dayNum = Number(m[3]);
  if (monthNum < 1 || monthNum > 12 || dayNum === 0) return year;
  return `${dayNum} ${MONTHS[monthNum - 1]} ${year}`;
}

export function extractFirstSentence(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const match = clean.match(/^(.{20,260}?[.!?])(?:\s+|$)/);
  if (match && match[1]) return match[1].trim();
  return clean.length > 220 ? `${clean.slice(0, 217).trim()}...` : clean;
}

export function stripRefreshPrefix(normalized: string): {
  forceRefresh: boolean;
  cleanQuery: string;
} {
  const clean = normalized.trim();
  const match = clean.match(REFRESH_RE);
  if (match && match[1].trim()) {
    return { forceRefresh: true, cleanQuery: match[1].trim() };
  }
  return { forceRefresh: false, cleanQuery: clean };
}

export function classifyQuestionIntent(query: string): QuestionIntent {
  const q = query.trim().toLowerCase();
  if (HOWTO_RE.test(q)) return 'howTo';
  if (INCUMBENT_RE.test(q)) return 'incumbent';
  if (DEFINITION_RE.test(q)) return 'definition';
  return 'fact';
}

export function inferRoleLabel(query: string): string {
  return query
    .trim()
    .replace(/^(?:who\s+is|whos|tell\s+me\s+who\s+is)\s+(?:the\s+)?(?:current\s+|incumbent\s+)?/i, '')
    .replace(/[?.!]+$/, '')
    .trim();
}

export function buildSearchQueries(query: string, intent: QuestionIntent): string[] {
  const base = query.trim();
  if (!base) return [];
  if (intent === 'incumbent') {
    const coreRole = base
      .replace(/^(?:who\s+is|whos|who\s+was|tell\s+me\s+who\s+is)\s+(?:the\s+)?(?:current\s+)?/i, '')
      .trim();
    return Array.from(
      new Set(
        [
          coreRole ? `${coreRole} incumbent officeholder` : '',
          coreRole ? `current ${coreRole} assumed office` : '',
          base,
          coreRole,
        ].filter(Boolean)
      )
    );
  }
  if (intent === 'howTo') {
    return [base, `${base} steps`];
  }
  return [base];
}

function cleanWikitextValue(raw: string): string {
  let out = raw
    .replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, ' ')
    .replace(/<ref[^/>]*\/>/gi, ' ')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/\[\[(?:[^|\]]*\|)?([^\]]+)\]\]/g, '$1');

  const startDate = out.match(
    /\{\{start\s+date(?:[^|}]*)\|(\d{4})\|(\d{1,2})\|(\d{1,2})/i
  );
  if (startDate) {
    const year = startDate[1];
    const month = MONTHS[Math.min(11, Math.max(0, Number(startDate[2]) - 1))];
    const day = Number(startDate[3]);
    return `${day} ${month} ${year}`;
  }

  out = out
    .replace(/\{\{[^}]*\}\}/g, ' ')
    .replace(/''/g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s*\([^)]{20,}\)\s*$/, '')
    .trim();
  return out;
}

function looksLikePersonName(value: string): boolean {
  if (value.length < 4 || value.length > 60) return false;
  if (
    /\b(office|vacant|none|unknown|government|republic|ministry|position|wikipedia|prime minister|president)\b/i.test(
      value
    )
  ) {
    return false;
  }
  if (/^(?:Incumbent|Current|Interim|Acting|Former|The|New)\b/.test(value)) {
    return false;
  }
  const words = value.split(/\s+/);
  return words.length >= 2 && words.length <= 5 && /^[A-Z]/.test(words[0]);
}

export function formatIncumbentSentence(match: IncumbentMatch, fallbackRole: string): string {
  const roleText = formatRoleTitle((match.role || fallbackRole).trim());
  const date = match.sinceDate?.trim();
  if (roleText && date) {
    return `The current ${roleText} is ${match.name} (since ${date}).`;
  }
  if (roleText) {
    return `The current ${roleText} is ${match.name}.`;
  }
  return `${match.name}.`;
}

export function extractFromWikitextInfobox(
  wikitext: string,
  fallbackRole?: string
): IncumbentMatch | null {
  if (!wikitext) return null;
  const incMatch = wikitext.match(
    /^\s*\|\s*(?:incumbent|officeholder|leader_name1?|ceo|president|current_holder)\s*=\s*(.+)$/im
  );
  if (!incMatch) return null;
  const name = cleanWikitextValue(incMatch[1]);
  if (!looksLikePersonName(name)) return null;

  const sinceMatch = wikitext.match(
    /^\s*\|\s*(?:incumbentsince|incumbent_since|since|term_start1?|assumed_office)\s*=\s*(.+)$/im
  );
  const rawSince = sinceMatch ? cleanWikitextValue(sinceMatch[1]) : '';
  const sinceDate = rawSince.length >= 4 && rawSince.length <= 36 ? rawSince : undefined;

  return { name, role: fallbackRole, sinceDate };
}

export function extractIncumbentFromProse(
  text: string,
  fallbackRole?: string
): IncumbentMatch | null {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return null;

  const namePart = "([A-Z][a-zA-Z.'-]+(?:\\s+[A-Z][a-zA-Z.'-]+){1,4})";
  const datePart =
    '([0-9]{1,2}\\s+[A-Z][a-z]+\\s+[0-9]{4}|[A-Z][a-z]+\\s+[0-9]{1,2},?\\s+[0-9]{4}|[0-9]{4})';

  const patterns: Array<{ re: RegExp; roleIdx?: number; dateIdx?: number }> = [
    {
      re: new RegExp(
        `[Ii]ncumbent(?:\\s+is)?\\s+${namePart}(?:,?\\s+(?:who\\s+)?(?:assumed\\s+office|since|serving\\s+since)\\s+(?:on\\s+)?${datePart})?`
      ),
      dateIdx: 2,
    },
    {
      re: new RegExp(
        `${namePart}\\s+(?:assumed\\s+office|took\\s+office|has\\s+served\\s+as)\\s+(?:as\\s+)?(?:the\\s+)?(?:[^.,;]{2,60}?)?(?:on|since)\\s+${datePart}`
      ),
      dateIdx: 2,
    },
    {
      re: new RegExp(`${namePart}\\s+is\\s+(?:the\\s+)?(?:current|incumbent)\\s+([^.,;]{3,60})`),
      roleIdx: 2,
    },
    {
      re: new RegExp(`[Aa]ppointed\\s+${namePart}\\s+as\\s+(?:the\\s+)?([^.,;]{3,60})`),
      roleIdx: 2,
    },
    {
      re: new RegExp(`${namePart}\\s+assumed\\s+office`),
    },
  ];

  for (const spec of patterns) {
    const m = clean.match(spec.re);
    if (!m || !looksLikePersonName(m[1])) continue;
    return {
      name: m[1].trim(),
      role: spec.roleIdx && m[spec.roleIdx] ? m[spec.roleIdx].trim() : fallbackRole,
      sinceDate: spec.dateIdx && m[spec.dateIdx] ? m[spec.dateIdx].trim() : undefined,
    };
  }
  return null;
}

export function extractOrderedSteps(text: string): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];

  const numbered = Array.from(clean.matchAll(/(?:^|\s)(?:\d+[.)])\s+([^.!?]+[.!?]?)/g))
    .map((m) => (m[1] ?? '').trim())
    .filter((s) => s.length >= 8)
    .slice(0, 6);
  if (numbered.length >= 2) return numbered;

  return clean
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) =>
      /^(?:open|tap|click|select|go to|navigate|press|scroll|toggle|enable|disable|type|enter|swipe|download|install|run|check)\b/i.test(
        s
      )
    )
    .slice(0, 5);
}

function trimText(text: string, maxChars: number): string {
  const clean = text.trim();
  if (clean.length <= maxChars) return clean;
  const cut = clean.slice(0, maxChars);
  const lastPeriod = cut.lastIndexOf('.');
  return lastPeriod > 60 ? cut.slice(0, lastPeriod + 1) : `${cut}...`;
}

export function extractBestAnswer(
  query: string,
  intent: QuestionIntent,
  candidates: AnswerCandidate[]
): ExtractedAnswer | null {
  if (candidates.length === 0) return null;
  const roleLabel = inferRoleLabel(query);

  let summaryText = '';
  let best: {
    candidate: AnswerCandidate;
    directAnswer: string;
    score: number;
    isDirectHit: boolean;
    steps: string[];
    entityName?: string;
    sinceDate?: string;
    role?: string;
  } | null = null;

  for (const candidate of candidates) {
    if (!summaryText && candidate.text.length >= 40 && !candidate.isStructuredEntity) {
      summaryText = trimText(candidate.text, 420);
    }

    let score = candidate.baseConfidence;
    let directText = candidate.text.trim();
    let isDirectHit = false;
    let steps: string[] = [];
    let entityName = candidate.entityName;
    let sinceDate = candidate.sinceDate;
    let role = candidate.roleLabel || roleLabel;

    if (intent === 'incumbent') {
      if (candidate.isStructuredEntity) {
        score += 0.8 + (candidate.sinceDate ? 0.14 : 0);
        isDirectHit = true;
        if (entityName) {
          directText = formatIncumbentSentence(
            { name: entityName, role, sinceDate },
            roleLabel
          );
        }
      } else {
        const parsed = extractIncumbentFromProse(candidate.text, roleLabel);
        if (parsed) {
          entityName = parsed.name;
          sinceDate = parsed.sinceDate;
          role = parsed.role || roleLabel;
          directText = formatIncumbentSentence(parsed, roleLabel);
          score += parsed.sinceDate ? 0.55 : 0.42;
          isDirectHit = true;
        } else if (DEF_BOILERPLATE_RE.test(candidate.text)) {
          score -= 0.55;
        }
      }
    } else if (intent === 'howTo') {
      steps = extractOrderedSteps(candidate.text);
      if (steps.length >= 2) {
        directText = steps.map((s, idx) => `${idx + 1}. ${s}`).join(' ');
        score += 0.4;
        isDirectHit = true;
      }
    } else if (intent === 'definition') {
      if (candidate.text.length >= 40) {
        score += 0.2;
        isDirectHit = true;
      }
    } else if (candidate.text.length >= 24) {
      isDirectHit = true;
    }

    if (
      !best ||
      (intent === 'incumbent' &&
        candidate.isStructuredEntity &&
        best.candidate.isStructuredEntity &&
        candidate.sinceIso &&
        best.candidate.sinceIso &&
        candidate.sinceIso !== best.candidate.sinceIso
        ? candidate.sinceIso > best.candidate.sinceIso
        : score > best.score)
    ) {
      best = {
        candidate,
        directAnswer: trimText(directText, 240),
        score,
        isDirectHit,
        steps,
        entityName,
        sinceDate,
        role,
      };
    }
  }

  if (!best) return null;
  return {
    intent,
    directAnswer: best.directAnswer,
    summary: summaryText || trimText(best.candidate.text, 420),
    entityName: best.entityName,
    sinceDate: best.sinceDate,
    roleLabel: best.role ? formatRoleTitle(best.role) : undefined,
    sourceUrl: best.candidate.url,
    provider: best.candidate.source,
    confidence: Math.min(0.99, Math.max(0.1, best.score)),
    usedFallback: !best.isDirectHit,
    steps: best.steps,
  };
}
