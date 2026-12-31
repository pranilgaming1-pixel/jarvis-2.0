import test from 'node:test';
import assert from 'node:assert/strict';
import {
  stripRefreshPrefix,
  classifyQuestionIntent,
  buildSearchQueries,
  extractFromWikitextInfobox,
  extractIncumbentFromProse,
  extractOrderedSteps,
  extractBestAnswer,
  formatRoleTitle,
  formatWikidataDate,
  extractFirstSentence,
  formatIncumbentSentence,
} from './answerExtractor';
import { normalizeCommand } from './jarvisEngine';

test('stripRefreshPrefix strips refresh/update prefixes and flags forceRefresh', () => {
  assert.deepEqual(stripRefreshPrefix('refresh who is the prime minister of nepal'), {
    forceRefresh: true,
    cleanQuery: 'who is the prime minister of nepal',
  });
  assert.deepEqual(
    stripRefreshPrefix(normalizeCommand('Jarvis, refresh who is the prime minister of nepal')),
    {
      forceRefresh: true,
      cleanQuery: 'who is the prime minister of nepal',
    }
  );
  assert.deepEqual(stripRefreshPrefix('update current ceo of apple'), {
    forceRefresh: true,
    cleanQuery: 'current ceo of apple',
  });
  assert.deepEqual(stripRefreshPrefix('who is the prime minister of nepal'), {
    forceRefresh: false,
    cleanQuery: 'who is the prime minister of nepal',
  });
});

test('formatRoleTitle, formatWikidataDate, extractFirstSentence, and formatIncumbentSentence', () => {
  assert.equal(formatRoleTitle('prime minister of nepal'), 'Prime Minister of Nepal');
  assert.equal(formatRoleTitle('ceo of apple'), 'CEO of Apple');
  assert.equal(formatWikidataDate('+2026-03-27T00:00:00Z'), '27 March 2026');
  assert.equal(
    extractFirstSentence(
      'Balendra Shah is a Nepali politician and rapper. He previously served as Mayor of Kathmandu.'
    ),
    'Balendra Shah is a Nepali politician and rapper.'
  );
  assert.equal(
    formatIncumbentSentence(
      { name: 'Balendra Shah', role: 'prime minister of nepal', sinceDate: '27 March 2026' },
      'prime minister of nepal'
    ),
    'The current Prime Minister of Nepal is Balendra Shah (since 27 March 2026).'
  );
});

test('classifyQuestionIntent distinguishes incumbent, howTo, definition, and fact', () => {
  assert.equal(classifyQuestionIntent('Who is the Prime Minister of Nepal?'), 'incumbent');
  assert.equal(classifyQuestionIntent('current CEO of Apple'), 'incumbent');
  assert.equal(classifyQuestionIntent('How to clear cache on Android'), 'howTo');
  assert.equal(classifyQuestionIntent('What is photosynthesis'), 'definition');
  assert.equal(classifyQuestionIntent('Mount Everest height'), 'fact');
});

test('buildSearchQueries rewrites incumbent queries with officeholder terms', () => {
  const queries = buildSearchQueries('who is the prime minister of nepal', 'incumbent');
  assert.ok(queries.some((q) => /incumbent/i.test(q) && /officeholder/i.test(q)));
  assert.ok(queries.some((q) => /assumed office/i.test(q)));
  assert.ok(queries.includes('who is the prime minister of nepal'));
});

test('extractFromWikitextInfobox parses incumbent name and start date template', () => {
  const wikitext = `
{{Infobox official post
| post = Prime Minister
| incumbent = [[Sushila Karki]]
| incumbentsince = {{start date|2025|9|12}}
}}
`;
  const match = extractFromWikitextInfobox(wikitext, 'Prime Minister of Nepal');
  assert.ok(match);
  assert.equal(match.name, 'Sushila Karki');
  assert.equal(match.sinceDate, '12 September 2025');
});

test('extractIncumbentFromProse handles Incumbent, assumed office, and appointed patterns', () => {
  const m1 = extractIncumbentFromProse(
    'Incumbent Sushila Karki assumed office on 12 September 2025.',
    'Prime Minister of Nepal'
  );
  assert.ok(m1);
  assert.equal(m1.name, 'Sushila Karki');
  assert.equal(m1.sinceDate, '12 September 2025');

  const m2 = extractIncumbentFromProse(
    'The president appointed Ram Prasad as the finance minister yesterday.'
  );
  assert.ok(m2);
  assert.equal(m2.name, 'Ram Prasad');
});

test('extractOrderedSteps extracts numbered or imperative steps', () => {
  const numbered = extractOrderedSteps(
    '1. Open Settings app. 2. Tap Storage options. 3. Press Clear Cache.'
  );
  assert.equal(numbered.length, 3);
  assert.match(numbered[0], /^Open Settings/);

  const imperative = extractOrderedSteps(
    'Open Settings. Tap Display. Toggle Dark Theme.'
  );
  assert.equal(imperative.length, 3);
});

test('extractBestAnswer prefers freshest structured claim over stale claim and definition boilerplate', () => {
  const extracted = extractBestAnswer(
    'Who is the Prime Minister of Nepal?',
    'incumbent',
    [
      {
        source: 'wikipedia_summary',
        text: 'The Prime Minister of Nepal is the head of government of Nepal and leads the Council of Ministers.',
        url: 'https://en.wikipedia.org/wiki/Prime_Minister_of_Nepal',
        baseConfidence: 0.74,
      },
      {
        source: 'wikidata_p6',
        text: 'The current Prime Minister of Nepal is Pushpa Kamal Dahal (since 26 December 2022).',
        url: 'https://www.wikidata.org/wiki/Q837',
        baseConfidence: 0.95,
        isStructuredEntity: true,
        entityName: 'Pushpa Kamal Dahal',
        roleLabel: 'Prime Minister of Nepal',
        sinceDate: '26 December 2022',
        sinceIso: '2022-12-26',
      },
      {
        source: 'wikidata_p1308',
        text: 'The current Prime Minister of Nepal is Balendra Shah (since 27 March 2026).',
        url: 'https://www.wikidata.org/wiki/Q30100626',
        baseConfidence: 0.94,
        isStructuredEntity: true,
        entityName: 'Balendra Shah',
        roleLabel: 'Prime Minister of Nepal',
        sinceDate: '27 March 2026',
        sinceIso: '2026-03-27',
      },
    ]
  );

  assert.ok(extracted);
  assert.equal(extracted.usedFallback, false);
  assert.equal(
    extracted.directAnswer,
    'The current Prime Minister of Nepal is Balendra Shah (since 27 March 2026).'
  );
  assert.equal(extracted.entityName, 'Balendra Shah');
  assert.equal(extracted.provider, 'wikidata_p1308');
  assert.match(extracted.summary, /head of government/);
});
