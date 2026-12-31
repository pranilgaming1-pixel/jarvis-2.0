import type { JarvisBrainState, LogTag } from './types';
import {
  buildSearchQueries,
  classifyQuestionIntent,
  extractBestAnswer,
  extractFirstSentence,
  extractFromWikitextInfobox,
  formatIncumbentSentence,
  formatRoleTitle,
  formatWikidataDate,
  inferRoleLabel,
  type AnswerCandidate,
} from './answerExtractor';
import { normalizeCommand } from './jarvisEngine';

export interface LiveResearchHit {
  provider: string;
  directAnswer: string;
  summary: string;
  personBio?: string;
  entityName?: string;
  sourceUrl: string;
  confidence: number;
  usedFallback: boolean;
}

interface WikidataClaim {
  rank?: string;
  mainsnak?: { datavalue?: { value?: { id?: string } } };
  qualifiers?: {
    P580?: Array<{ datavalue?: { value?: { time?: string } } }>;
    P582?: Array<{ datavalue?: { value?: { time?: string } } }>;
  };
}

interface WikidataEntity {
  labels?: { en?: { value?: string } };
  claims?: {
    P6?: WikidataClaim[];
    P1308?: WikidataClaim[];
    P17?: WikidataClaim[];
    P1001?: WikidataClaim[];
  };
}

function stripHtml(input: string): string {
  return input
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs: number): Promise<T | null> {
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    globalThis.clearTimeout(timer);
  }
}

function extractP580Iso(claim?: WikidataClaim | null): string | undefined {
  const raw = claim?.qualifiers?.P580?.[0]?.datavalue?.value?.time;
  if (!raw) return undefined;
  const m = raw.match(/^\+?(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : undefined;
}

function pickCurrentClaim(claims?: WikidataClaim[]): WikidataClaim | null {
  if (!claims || claims.length === 0) return null;
  // Exclude claims that already have an end date (P582) when active claims exist
  const active = claims.filter((c) => !c.qualifiers?.P582?.length);
  const pool = active.length > 0 ? [...active] : [...claims];
  pool.sort((a, b) => {
    const aIso = extractP580Iso(a) ?? '';
    const bIso = extractP580Iso(b) ?? '';
    if (aIso !== bIso) return bIso.localeCompare(aIso);
    if (a.rank === 'preferred' && b.rank !== 'preferred') return -1;
    if (b.rank === 'preferred' && a.rank !== 'preferred') return 1;
    return 0;
  });
  return pool[0] ?? null;
}

async function fetchEntityLabel(entityId: string, timeoutMs: number): Promise<string | null> {
  const url =
    'https://www.wikidata.org/w/api.php?' +
    new URLSearchParams({
      action: 'wbgetentities',
      ids: entityId,
      props: 'labels',
      languages: 'en',
      format: 'json',
      origin: '*',
    }).toString();

  const json = await fetchJsonWithTimeout<{ entities?: Record<string, WikidataEntity> }>(
    url,
    timeoutMs
  );
  const label = json?.entities?.[entityId]?.labels?.en?.value?.trim();
  return label && label.length >= 2 ? label : null;
}

async function fetchWikiInfoboxIncumbent(
  pageTitle: string,
  roleLabel: string,
  timeoutMs: number
): Promise<AnswerCandidate | null> {
  const url =
    'https://en.wikipedia.org/w/api.php?' +
    new URLSearchParams({
      action: 'query',
      prop: 'revisions',
      rvprop: 'content',
      rvsection: '0',
      rvslots: 'main',
      redirects: '1',
      titles: pageTitle,
      format: 'json',
      formatversion: '2',
      origin: '*',
    }).toString();

  const data = await fetchJsonWithTimeout<{
    query?: {
      pages?: Array<{
        revisions?: Array<{ slots?: { main?: { content?: string } } }>;
      }>;
    };
  }>(url, timeoutMs);

  const wikitext = data?.query?.pages?.[0]?.revisions?.[0]?.slots?.main?.content ?? '';
  const match = extractFromWikitextInfobox(wikitext, roleLabel);
  if (!match) return null;

  return {
    source: 'wikipedia_infobox',
    text: formatIncumbentSentence(match, roleLabel),
    url: `https://en.wikipedia.org/wiki/${encodeURIComponent(pageTitle.replace(/\s+/g, '_'))}`,
    baseConfidence: 0.94,
    isStructuredEntity: true,
    entityName: match.name,
    roleLabel: match.role || roleLabel,
    sinceDate: match.sinceDate,
  };
}

async function resolveWikidataClaimCandidate(
  claim: WikidataClaim | null,
  source: string,
  entityId: string,
  roleLabel: string,
  baseConfidence: number,
  timeoutMs: number
): Promise<AnswerCandidate | null> {
  const personId = claim?.mainsnak?.datavalue?.value?.id;
  if (!personId) return null;
  const name = await fetchEntityLabel(personId, timeoutMs);
  if (!name) return null;

  const rawStart = claim?.qualifiers?.P580?.[0]?.datavalue?.value?.time;
  const sinceIso = extractP580Iso(claim);
  const sinceDate = formatWikidataDate(rawStart);
  const titleRole = formatRoleTitle(roleLabel);

  return {
    source,
    text: formatIncumbentSentence({ name, role: titleRole, sinceDate }, titleRole),
    url: `https://www.wikidata.org/wiki/${entityId}`,
    baseConfidence,
    isStructuredEntity: true,
    entityName: name,
    roleLabel: titleRole,
    sinceDate,
    sinceIso,
  };
}

async function fetchWikidataOfficeholders(
  roleLabel: string,
  timeoutMs: number
): Promise<AnswerCandidate[]> {
  if (!roleLabel) return [];
  const out: AnswerCandidate[] = [];

  const searchUrl =
    'https://www.wikidata.org/w/api.php?' +
    new URLSearchParams({
      action: 'wbsearchentities',
      search: roleLabel,
      language: 'en',
      limit: '1',
      format: 'json',
      origin: '*',
    }).toString();

  const searchJson = await fetchJsonWithTimeout<{ search?: Array<{ id?: string }> }>(
    searchUrl,
    timeoutMs
  );
  const entityId = searchJson?.search?.[0]?.id;
  if (!entityId) return out;

  const claimsUrl =
    'https://www.wikidata.org/w/api.php?' +
    new URLSearchParams({
      action: 'wbgetentities',
      ids: entityId,
      props: 'claims',
      format: 'json',
      origin: '*',
    }).toString();

  const claimsJson = await fetchJsonWithTimeout<{ entities?: Record<string, WikidataEntity> }>(
    claimsUrl,
    timeoutMs
  );
  const entity = claimsJson?.entities?.[entityId];
  if (!entity?.claims) return out;

  // P1308: officeholder directly on the position entity
  const p1308Claim = pickCurrentClaim(entity.claims.P1308);
  const p1308Hit = await resolveWikidataClaimCandidate(
    p1308Claim,
    'wikidata_p1308',
    entityId,
    roleLabel,
    0.94,
    timeoutMs
  );
  if (p1308Hit) out.push(p1308Hit);

  // P6: head of government directly on entity or on its country/jurisdiction (P17 / P1001)
  const directP6 = pickCurrentClaim(entity.claims.P6);
  if (directP6) {
    const p6Hit = await resolveWikidataClaimCandidate(
      directP6,
      'wikidata_p6',
      entityId,
      roleLabel,
      0.94,
      timeoutMs
    );
    if (p6Hit) out.push(p6Hit);
  } else if (/\b(prime\s+minister|head\s+of\s+government|chancellor)\b/i.test(roleLabel)) {
    const jurisdictionId =
      entity.claims.P17?.[0]?.mainsnak?.datavalue?.value?.id ??
      entity.claims.P1001?.[0]?.mainsnak?.datavalue?.value?.id;
    if (jurisdictionId) {
      const jurUrl =
        'https://www.wikidata.org/w/api.php?' +
        new URLSearchParams({
          action: 'wbgetentities',
          ids: jurisdictionId,
          props: 'claims',
          format: 'json',
          origin: '*',
        }).toString();
      const jurJson = await fetchJsonWithTimeout<{ entities?: Record<string, WikidataEntity> }>(
        jurUrl,
        timeoutMs
      );
      const jurP6 = pickCurrentClaim(jurJson?.entities?.[jurisdictionId]?.claims?.P6);
      const p6Hit = await resolveWikidataClaimCandidate(
        jurP6,
        'wikidata_p6',
        jurisdictionId,
        roleLabel,
        0.94,
        timeoutMs
      );
      if (p6Hit) out.push(p6Hit);
    }
  }

  return out;
}

async function fetchPersonBioOneSentence(
  personName: string,
  timeoutMs: number
): Promise<string | undefined> {
  const cleanName = personName.trim();
  if (!cleanName) return undefined;
  const summaryUrl = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(
    cleanName.replace(/\s+/g, '_')
  )}`;
  const sumJson = await fetchJsonWithTimeout<{ extract?: string }>(summaryUrl, timeoutMs);
  const extract = stripHtml(sumJson?.extract ?? '');
  if (extract.length < 25) return undefined;
  return extractFirstSentence(extract);
}

export async function searchWikipediaLive(
  rawQuery: string,
  timeoutMs = 7000
): Promise<LiveResearchHit | null> {
  const topic = normalizeCommand(rawQuery);
  if (!topic) return null;

  const intent = classifyQuestionIntent(topic);
  const roleLabel = inferRoleLabel(topic);
  const queries = buildSearchQueries(topic, intent);
  const candidates: AnswerCandidate[] = [];
  const seenTitles = new Set<string>();
  let officeContext = '';

  // Source A: Wikidata structured claims first (P6 head of government + P1308 officeholder + P580 start time)
  if (intent === 'incumbent') {
    const wdHits = await fetchWikidataOfficeholders(roleLabel, timeoutMs);
    candidates.push(...wdHits);
  }

  // Source B: Wikipedia Search API + Wikitext Infobox + REST Summary (office/background context)
  for (const q of queries.slice(0, 2)) {
    const searchUrl =
      'https://en.wikipedia.org/w/api.php?' +
      new URLSearchParams({
        action: 'query',
        list: 'search',
        srsearch: q,
        srlimit: '3',
        utf8: '1',
        format: 'json',
        origin: '*',
      }).toString();

    const searchJson = await fetchJsonWithTimeout<{
      query?: { search?: Array<{ title?: string; snippet?: string }> };
    }>(searchUrl, timeoutMs);

    const hits = searchJson?.query?.search ?? [];
    for (const item of hits.slice(0, 2)) {
      const title = item.title?.trim();
      if (!title || seenTitles.has(title)) continue;
      seenTitles.add(title);

      const snippet = stripHtml(item.snippet ?? '');
      if (snippet.length >= 24) {
        candidates.push({
          source: 'wikipedia_search',
          text: snippet,
          url: searchUrl,
          baseConfidence: 0.7,
        });
      }

      if (intent === 'incumbent') {
        const infobox = await fetchWikiInfoboxIncumbent(title, roleLabel, timeoutMs);
        if (infobox) candidates.push(infobox);
      }

      const summaryUrl = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(
        title.replace(/\s+/g, '_')
      )}`;
      const sumJson = await fetchJsonWithTimeout<{ extract?: string }>(summaryUrl, timeoutMs);
      const extract = stripHtml(sumJson?.extract ?? '');
      if (extract.length >= 30) {
        if (!officeContext && title.toLowerCase().includes(roleLabel.toLowerCase().split(' ')[0])) {
          officeContext = extract;
        }
        candidates.push({
          source: 'wikipedia_summary',
          text: extract,
          url: summaryUrl,
          baseConfidence: intent === 'definition' ? 0.88 : 0.74,
        });
      }
    }
  }

  const best = extractBestAnswer(topic, intent, candidates);
  if (!best) return null;

  // Second hop for entity/incumbent questions: fetch a 1-sentence bio for the resolved person
  let personBio: string | undefined;
  if (intent === 'incumbent' && best.entityName) {
    personBio = await fetchPersonBioOneSentence(best.entityName, timeoutMs);
  }

  return {
    provider: best.provider,
    directAnswer: best.directAnswer,
    summary: officeContext || best.summary,
    personBio,
    entityName: best.entityName,
    sourceUrl: best.sourceUrl,
    confidence: best.confidence,
    usedFallback: best.usedFallback,
  };
}

export function applyLearnedKnowledge(
  state: JarvisBrainState,
  rawTopic: string,
  hit: LiveResearchHit
): JarvisBrainState {
  const topic = normalizeCommand(rawTopic);
  const now = new Date().toISOString();

  const existingIdx = state.knowledgeBase.findIndex(
    (entry) => normalizeCommand(entry.topic) === topic
  );
  const nextKb =
    existingIdx >= 0
      ? state.knowledgeBase.map((entry, idx) =>
          idx === existingIdx
            ? {
                ...entry,
                answer: hit.directAnswer,
                directAnswer: hit.directAnswer,
                summary: hit.summary,
                personBio: hit.personBio ?? entry.personBio,
                confidence: Math.max(entry.confidence, hit.confidence),
                hits: entry.hits + 1,
                source: 'web_learner' as const,
                updatedAt: now,
              }
            : entry
        )
      : [
          {
            id: state.knowledgeBase.reduce((m, e) => Math.max(m, e.id), 0) + 1,
            topic,
            answer: hit.directAnswer,
            directAnswer: hit.directAnswer,
            summary: hit.summary,
            personBio: hit.personBio,
            confidence: hit.confidence,
            hits: 1,
            source: 'web_learner' as const,
            updatedAt: now,
          },
          ...state.knowledgeBase,
        ].slice(0, 80);

  const nextCuriosity = state.curiosityQueue.map((item) =>
    normalizeCommand(item.query) === topic ? { ...item, status: 'learned' as const } : item
  );

  const nextAuditId = state.actionAudit.reduce((m, item) => Math.max(m, item.id), 0) + 1;
  return {
    ...state,
    knowledgeBase: nextKb,
    curiosityQueue: nextCuriosity,
    actionAudit: [
      {
        id: nextAuditId,
        action: `webLearn(${hit.provider})`,
        tier: 'tier3' as const,
        outcome: 'answered' as const,
        detail: hit.personBio
          ? `Extracted "${hit.directAnswer}" via ${hit.provider} + 2nd-hop bio.`
          : `Extracted direct answer for "${topic}" via ${hit.provider} and saved to knowledgeBase.`,
        timestamp: now,
      },
      ...state.actionAudit,
    ].slice(0, 40),
  };
}

export function buildBgLearnLog(
  tag: Extract<
    LogTag,
    | 'BG_LEARN_START'
    | 'BG_LEARN_DONE'
    | 'BG_LEARN_ERR'
    | 'QA_EXTRACT_HIT'
    | 'QA_EXTRACT_FALLBACK'
    | 'QA_CACHE_REFRESH'
    | 'QA_BIO_HOP'
  >,
  message: string
): { tag: LogTag; message: string } {
  return { tag, message };
}
