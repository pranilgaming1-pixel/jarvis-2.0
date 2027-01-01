import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;

import 'answer_extractor.dart';
import 'gemini_web_brain.dart';
import 'jarvis_brain_engine.dart';
import 'jarvis_database.dart';

class WebResearchHit {
  final String provider;
  final String directAnswer;
  final String summary;
  final String sourceUrl;
  final double confidence;
  final List<String> steps;

  const WebResearchHit({
    required this.provider,
    required this.directAnswer,
    required this.summary,
    required this.sourceUrl,
    required this.confidence,
    this.steps = const <String>[],
  });
}

class SkillAnswer {
  final bool answered;
  final bool queuedOffline;
  final String route;
  final String text;
  final String? summary;
  final String? sourceUrl;
  final List<String> extractedSteps;

  const SkillAnswer({
    required this.answered,
    required this.queuedOffline,
    required this.route,
    required this.text,
    this.summary,
    this.sourceUrl,
    this.extractedSteps = const <String>[],
  });
}

class AutonomousSkillBrain {
  final JarvisBrainEngine brain;
  final GeminiWebBrain? geminiBrain;
  final AnswerExtractor extractor;
  final http.Client _client;
  final Duration requestTimeout;

  AutonomousSkillBrain({
    required this.brain,
    this.geminiBrain,
    AnswerExtractor? extractor,
    http.Client? client,
    this.requestTimeout = const Duration(seconds: 8),
  })  : extractor = extractor ?? const AnswerExtractor(),
        _client = client ?? http.Client();

  static const Set<String> _tier1Exact = <String>{
    'time',
    'date',
    'today',
    'battery',
    'mute',
    'silence',
    'home',
    'back',
    'screenshot',
    'lock',
  };

  /// Normalizes natural questions into a stable topic key for deduplication and recall.
  String normalizeTopic(String raw) {
    var out = raw
        .trim()
        .toLowerCase()
        .replaceAll(RegExp(r"['’`]+"), '')
        .replaceAll(RegExp(r'[.!?,;:]+'), ' ')
        .replaceAll(RegExp(r'\s+'), ' ');

    final prefixes = <RegExp>[
      RegExp(r'^(hey|hi|ok|okay)\s+jarvis\s*'),
      RegExp(r'^(jarvis|jar\s+vis|chavis|service)\s*'),
      RegExp(r'^(please|kindly)\s+'),
      RegExp(r'^(can|could|would|will)\s+you\s+'),
    ];
    var changed = true;
    while (changed) {
      changed = false;
      for (final re in prefixes) {
        final next = out.replaceFirst(re, '').trim();
        if (next != out) {
          out = next;
          changed = true;
        }
      }
    }
    return out;
  }

  /// Returns true when the utterance belongs to Tier 1 local controls and must NEVER be queued.
  bool isTier1LocalCommand(String raw) {
    final norm = normalizeTopic(raw);
    if (norm.isEmpty) return true;
    if (_tier1Exact.contains(norm)) return true;

    return RegExp(
      r'^(open|launch|start)\s+\S+'
      r'|\b(whats\s+(?:the\s+)?(?:current\s+)?time|what\s+is\s+(?:the\s+)?(?:current\s+)?time|time is it|current time|tell me the time)\b'
      r'|\b(whats\s+(?:todays\s+|the\s+|current\s+)?(?:date|day)|what\s+is\s+(?:todays\s+|the\s+|current\s+)?(?:date|day)|what\s+(?:day|date)\s+is\s+it|todays\s+date|today\s+date|current date)\b'
      r'|\b(flashlight|torch|volume\s+(?:up|down|zero)|mute|silence|battery|go home|go back|screenshot|lock\s+(?:the\s+)?(?:screen|phone))\b',
    ).hasMatch(norm);
  }

  /// Backward-compatible wrapper calling resolveOrLearn.
  Future<SkillAnswer> answerOrLearn(String rawQuery) => resolveOrLearn(rawQuery);

  static bool _isWikiDefinitionNoise(String text) {
    final lower = text.toLowerCase();
    return lower.contains('is the head of government') ||
        lower.contains('is the head of state') ||
        lower.contains('refers to') ||
        lower.contains('is a position') ||
        lower.contains('is an office') ||
        lower.contains('is a political office');
  }

  /// Hybrid offline-first resolution pipeline with stale-cache invalidation:
  /// 1) Detect "refresh <query>" / "update <query>" to force live lookup & overwrite SQLite.
  /// 2) Skip Tier 1 local controls (never queue them).
  /// 3) Check SQLite knowledge_base; auto-bypass stale/non-Gemini rows for incumbent queries.
  /// 4) Try GeminiWebBrain (Google Search grounding) first; logs GEMINI_KEY_MISSING / GEMINI_ERR / GEMINI_OK.
  /// 5) Fall back to AnswerExtractor + Wikidata P6/P1308/P580 + Wikipedia Search + DuckDuckGo HTML.
  /// 6) Queue into curiosity_queue ONLY when online lookup fails and no valid cached answer exists.
  Future<SkillAnswer> resolveOrLearn(
    String rawQuery, {
    bool forceRefresh = false,
  }) async {
    final normalized = normalizeTopic(rawQuery);
    final refreshCheck = extractor.stripRefreshPrefix(normalized);
    final shouldRefresh = forceRefresh || refreshCheck.forceRefresh;
    final topic = refreshCheck.cleanQuery;

    if (isTier1LocalCommand(topic)) {
      return const SkillAnswer(
        answered: false,
        queuedOffline: false,
        route: 'tier1_guard',
        text: '',
      );
    }

    final intent = extractor.classify(topic);
    KnowledgeRecord? staleFallback;

    // 1. Offline SQLite recall with automatic stale/Wikipedia invalidation for incumbent queries
    if (shouldRefresh) {
      debugPrint('QA_CACHE_REFRESH: reason=user_requested topic="$topic"');
    } else {
      final cached = await brain.recallKnowledge(topic);
      if (cached != null) {
        final cachedSource = (cached.sourceUrl ?? '').toLowerCase();
        final isGemini = cachedSource.startsWith('gemini:');
        final isDefinitionNoise = _isWikiDefinitionNoise(cached.preferredAnswer);
        final isStaleIncumbent = intent == QuestionIntent.incumbent && !isGemini;

        if (isDefinitionNoise && (cachedSource.contains('wikipedia.org') || intent == QuestionIntent.incumbent) && !isGemini) {
          await JarvisDatabase.deleteKnowledge(cached.topic);
          await JarvisDatabase.deleteKnowledge(topic);
          debugPrint('QA_CACHE_REFRESH: reason=purged_wiki_definition topic="$topic"');
        } else if (isStaleIncumbent) {
          staleFallback = cached;
          debugPrint('QA_CACHE_REFRESH: reason=upgrade_non_gemini_incumbent topic="$topic" source="$cachedSource"');
        } else {
          debugPrint('ROUTE: LOCAL_KB topic="$topic" hits=${cached.hitCount} source="$cachedSource"');
          return SkillAnswer(
            answered: true,
            queuedOffline: false,
            route: 'LOCAL_KB',
            text: cached.preferredAnswer,
            summary: cached.summary,
            sourceUrl: cached.sourceUrl,
          );
        }
      }
    }

    // 2. Primary online path: Gemini API with Google Search grounding
    final gemini = geminiBrain;
    if (gemini != null) {
      final geminiReply = await gemini.askOnline(topic);
      if (geminiReply != null && geminiReply.isNotEmpty) {
        await JarvisDatabase.deleteKnowledge(topic);
        await brain.saveKnowledgeWithDetail(
          topic: topic,
          directAnswer: geminiReply,
          summary: geminiReply,
          sourceUrl: 'gemini:google_search',
          confidence: 0.96,
        );
        await brain.recordLesson(
          'gemini_grounded_qa',
          'Learned "$topic" -> "$geminiReply" via gemini:google_search.',
        );
        debugPrint('ROUTE: GEMINI_ONLINE topic="$topic"');
        return SkillAnswer(
          answered: true,
          queuedOffline: false,
          route: 'GEMINI_ONLINE',
          text: geminiReply,
          summary: geminiReply,
          sourceUrl: 'gemini:google_search',
        );
      }
    } else {
      debugPrint('GEMINI_KEY_MISSING: build with --dart-define=GEMINI_API_KEY=... (geminiBrain not attached)');
    }

    // 3. Multi-source Web Search fallback (Wikidata P6/P1308/P580 + Wikipedia + DuckDuckGo HTML)
    final extracted = await _searchAndExtract(topic, intent);
    if (extracted != null) {
      await JarvisDatabase.deleteKnowledge(topic);
      await brain.saveKnowledgeWithDetail(
        topic: topic,
        directAnswer: extracted.directAnswer,
        summary: extracted.summary,
        sourceUrl: extracted.sourceUrl,
        confidence: extracted.confidence,
      );
      await brain.recordLesson(
        extracted.steps.isNotEmpty ? 'ui_procedure' : 'qa_extracted_${intent.name}',
        'Learned "$topic" -> "${extracted.directAnswer}" via ${extracted.provider}.',
      );
      debugPrint('ROUTE: WEB_FALLBACK provider=${extracted.provider} intent=${intent.name} topic="$topic"');
      return SkillAnswer(
        answered: true,
        queuedOffline: false,
        route: 'WEB_FALLBACK',
        text: extracted.directAnswer,
        summary: extracted.summary,
        sourceUrl: extracted.sourceUrl,
        extractedSteps: extracted.steps,
      );
    }

    // If online upgrade failed but we kept a non-definition cached row, return it instead of failing blank
    if (staleFallback != null) {
      debugPrint('ROUTE: LOCAL_KB topic="$topic" fallback=offline_upgrade_failed');
      return SkillAnswer(
        answered: true,
        queuedOffline: false,
        route: 'LOCAL_KB',
        text: staleFallback.preferredAnswer,
        summary: staleFallback.summary,
        sourceUrl: staleFallback.sourceUrl,
      );
    }

    // 4. Queue ONLY when both Gemini and web search failed offline
    await JarvisDatabase.queueCuriosity(topic, 'live_lookup_failed');
    debugPrint('ROUTE: OFFLINE_QUEUED topic="$topic"');
    return SkillAnswer(
      answered: false,
      queuedOffline: true,
      route: 'OFFLINE_QUEUED',
      text: 'I could not reach the internet right now. I queued "$topic" to learn automatically when back online.',
    );
  }

  /// Compatibility entry point for BrainScheduler background draining.
  Future<WebResearchHit?> researchOnline(String rawTopic) async {
    final topic = normalizeTopic(rawTopic);
    if (topic.isEmpty || isTier1LocalCommand(topic)) return null;

    final gemini = geminiBrain;
    if (gemini != null && gemini.isConfigured) {
      final geminiReply = await gemini.askOnline(topic);
      if (geminiReply != null && geminiReply.isNotEmpty) {
        debugPrint('ROUTE: GEMINI_ONLINE topic="$topic"');
        return WebResearchHit(
          provider: 'gemini_google_search',
          directAnswer: geminiReply,
          summary: geminiReply,
          sourceUrl: 'gemini:google_search',
          confidence: 0.96,
        );
      }
    }

    final intent = extractor.classify(topic);
    final extracted = await _searchAndExtract(topic, intent);
    if (extracted == null) return null;
    return WebResearchHit(
      provider: extracted.provider,
      directAnswer: extracted.directAnswer,
      summary: extracted.summary,
      sourceUrl: extracted.sourceUrl,
      confidence: extracted.confidence,
      steps: extracted.steps,
    );
  }

  /// Gathers candidates from Wikidata P6/P1308 (+P580 start time), Wikipedia Search/Summary/Infobox,
  /// and DuckDuckGo HTML, then performs a 2nd-hop 1-sentence bio fetch for resolved incumbents.
  Future<ExtractedAnswer?> _searchAndExtract(
    String topic,
    QuestionIntent intent,
  ) async {
    final searchQueries = extractor.buildSearchQueries(topic, intent);
    final roleLabel = extractor.inferRoleLabel(topic);
    final candidates = <AnswerCandidate>[];

    // Source A: Structured Wikidata claims first (P6 head of government + P1308 officeholder + P580 start time)
    if (intent == QuestionIntent.incumbent) {
      final wikidataHits = await _fetchWikidataOfficeholders(roleLabel);
      candidates.addAll(wikidataHits);
    }

    // Source B: Wikipedia Search API + Wikitext Infobox + REST Summary (office/background context)
    final primaryWiki = await _gatherWikipediaCandidates(
      topic: topic,
      roleLabel: roleLabel,
      intent: intent,
      queries: searchQueries,
    );
    candidates.addAll(primaryWiki);

    // Source C: DuckDuckGo HTML fallback (or cross-verification when no structured hit exists)
    final hasStructuredHit = candidates.any((c) => c.isStructuredEntity);
    if (!hasStructuredHit || intent == QuestionIntent.howTo || candidates.isEmpty) {
      final ddgQueries = searchQueries.take(2).toList();
      for (final q in ddgQueries) {
        final ddgCandidates = await _fetchDuckDuckGoCandidates(q);
        candidates.addAll(ddgCandidates);
        if (ddgCandidates.isNotEmpty && hasStructuredHit) break;
      }
    }

    final best = extractor.extractBestAnswer(
      query: topic,
      intent: intent,
      candidates: candidates,
    );
    if (best == null) return null;

    // Second hop for entity/incumbent queries: fetch a 1-sentence bio for the resolved person
    if (intent == QuestionIntent.incumbent &&
        best.entityName != null &&
        best.entityName!.trim().isNotEmpty) {
      final bio = await _fetchPersonBioOneSentence(best.entityName!);
      if (bio != null && bio.isNotEmpty) {
        debugPrint('QA_BIO_HOP: entity="${best.entityName}" bio="$bio"');
        return best.withBio(bio);
      }
    }

    return best;
  }

  Future<List<AnswerCandidate>> _gatherWikipediaCandidates({
    required String topic,
    required String roleLabel,
    required QuestionIntent intent,
    required List<String> queries,
  }) async {
    final out = <AnswerCandidate>[];
    final seenTitles = <String>{};

    for (final q in queries.take(2)) {
      final searchUri = Uri.https(
        'en.wikipedia.org',
        '/w/api.php',
        <String, String>{
          'action': 'query',
          'list': 'search',
          'srsearch': q,
          'srlimit': '3',
          'utf8': '1',
          'format': 'json',
        },
      );
      final body = await _getWithTimeout(searchUri);
      if (body == null) continue;

      try {
        final decoded = json.decode(body) as Map<String, dynamic>;
        final results = ((decoded['query'] as Map<String, dynamic>?)?['search'] as List<dynamic>?) ?? <dynamic>[];

        for (final rawItem in results.take(2)) {
          final item = rawItem as Map<String, dynamic>;
          final title = (item['title'] as String? ?? '').trim();
          if (title.isEmpty || !seenTitles.add(title)) continue;

          final snippet = _stripHtml(item['snippet'] as String? ?? '');
          if (snippet.length >= 24) {
            out.add(AnswerCandidate(
              source: 'wikipedia_search',
              text: snippet,
              url: searchUri.toString(),
              baseConfidence: 0.70,
            ));
          }

          if (intent == QuestionIntent.incumbent) {
            final infoboxHit = await _fetchWikipediaInfoboxIncumbent(title, roleLabel);
            if (infoboxHit != null) {
              out.add(infoboxHit);
            }
          }

          final summaryUri = Uri.https(
            'en.wikipedia.org',
            '/api/rest_v1/page/summary/${Uri.encodeComponent(title.replaceAll(" ", "_"))}',
          );
          final sumBody = await _getWithTimeout(summaryUri);
          if (sumBody != null) {
            final sumMap = json.decode(sumBody) as Map<String, dynamic>;
            final extract = _stripHtml(sumMap['extract'] as String? ?? '');
            if (extract.length >= 30) {
              out.add(AnswerCandidate(
                source: 'wikipedia_summary',
                text: extract,
                url: summaryUri.toString(),
                baseConfidence: intent == QuestionIntent.definition ? 0.88 : 0.76,
              ));
            }
          }
        }
      } catch (_) {
        continue;
      }
    }
    return out;
  }

  Future<AnswerCandidate?> _fetchWikipediaInfoboxIncumbent(
    String pageTitle,
    String roleLabel,
  ) async {
    final uri = Uri.https(
      'en.wikipedia.org',
      '/w/api.php',
      <String, String>{
        'action': 'query',
        'prop': 'revisions',
        'rvprop': 'content',
        'rvsection': '0',
        'rvslots': 'main',
        'redirects': '1',
        'titles': pageTitle,
        'format': 'json',
        'formatversion': '2',
      },
    );
    final body = await _getWithTimeout(uri);
    if (body == null) return null;

    try {
      final decoded = json.decode(body) as Map<String, dynamic>;
      final pages = (decoded['query'] as Map<String, dynamic>?)?['pages'] as List<dynamic>?;
      if (pages == null || pages.isEmpty) return null;
      final revs = (pages.first as Map<String, dynamic>)['revisions'] as List<dynamic>?;
      if (revs == null || revs.isEmpty) return null;
      final mainSlot = ((revs.first as Map<String, dynamic>)['slots'] as Map<String, dynamic>?)?['main'] as Map<String, dynamic>?;
      final wikitext = mainSlot?['content'] as String? ?? '';
      final extraction = extractor.extractFromWikitextInfobox(wikitext, fallbackRole: roleLabel);
      if (extraction == null) return null;

      return AnswerCandidate(
        source: 'wikipedia_infobox',
        text: extraction.formatSentence(roleLabel),
        url: 'https://en.wikipedia.org/wiki/${Uri.encodeComponent(pageTitle.replaceAll(" ", "_"))}',
        baseConfidence: 0.94,
        isStructuredEntity: true,
        entityName: extraction.name,
        roleLabel: extraction.role ?? roleLabel,
        sinceDate: extraction.sinceDate,
      );
    } catch (_) {
      return null;
    }
  }

  String? _extractP580Iso(Map<String, dynamic>? claim) {
    final qualifiers = claim?['qualifiers'] as Map<String, dynamic>?;
    final p580List = qualifiers?['P580'] as List<dynamic>?;
    if (p580List == null || p580List.isEmpty) return null;
    final raw = (((p580List.first as Map<String, dynamic>)['datavalue'] as Map<String, dynamic>?)?['value'] as Map<String, dynamic>?)?['time'] as String?;
    if (raw == null) return null;
    final match = RegExp(r'^\+?(\d{4}-\d{2}-\d{2})').firstMatch(raw);
    return match?.group(1);
  }

  Map<String, dynamic>? _pickCurrentWikidataClaim(List<dynamic>? claims) {
    if (claims == null || claims.isEmpty) return null;
    final maps = claims.cast<Map<String, dynamic>>();
    final active = maps.where((m) {
      final quals = m['qualifiers'] as Map<String, dynamic>?;
      final p582 = quals?['P582'] as List<dynamic>?;
      return p582 == null || p582.isEmpty;
    }).toList();
    final pool = (active.isNotEmpty ? active : maps).toList();
    pool.sort((a, b) {
      final aIso = _extractP580Iso(a) ?? '';
      final bIso = _extractP580Iso(b) ?? '';
      if (aIso != bIso) return bIso.compareTo(aIso);
      final aPref = (a['rank'] as String?) == 'preferred';
      final bPref = (b['rank'] as String?) == 'preferred';
      if (aPref && !bPref) return -1;
      if (bPref && !aPref) return 1;
      return 0;
    });
    return pool.isNotEmpty ? pool.first : null;
  }

  Future<String?> _fetchWikidataLabel(String entityId) async {
    final labelUri = Uri.https(
      'www.wikidata.org',
      '/w/api.php',
      <String, String>{
        'action': 'wbgetentities',
        'ids': entityId,
        'props': 'labels',
        'languages': 'en',
        'format': 'json',
      },
    );
    final labelBody = await _getWithTimeout(labelUri);
    if (labelBody == null) return null;
    final labelJson = json.decode(labelBody) as Map<String, dynamic>;
    final name = ((((labelJson['entities'] as Map<String, dynamic>?)?[entityId] as Map<String, dynamic>?)?['labels'] as Map<String, dynamic>?)?['en'] as Map<String, dynamic>?)?['value'] as String?;
    return (name != null && name.trim().isNotEmpty) ? name.trim() : null;
  }

  Future<AnswerCandidate?> _resolveWikidataClaim(
    Map<String, dynamic>? claim, {
    required String source,
    required String entityId,
    required String roleLabel,
    required double baseConfidence,
  }) async {
    if (claim == null) return null;
    final personId = (((claim['mainsnak'] as Map<String, dynamic>?)?['datavalue'] as Map<String, dynamic>?)?['value'] as Map<String, dynamic>?)?['id'] as String?;
    if (personId == null || personId.isEmpty) return null;
    final name = await _fetchWikidataLabel(personId);
    if (name == null) return null;

    final qualifiers = claim['qualifiers'] as Map<String, dynamic>?;
    final p580List = qualifiers?['P580'] as List<dynamic>?;
    final rawTime = p580List != null && p580List.isNotEmpty
        ? ((((p580List.first as Map<String, dynamic>)['datavalue'] as Map<String, dynamic>?)?['value'] as Map<String, dynamic>?)?['time'] as String?)
        : null;
    final sinceIso = _extractP580Iso(claim);
    final sinceDate = extractor.formatWikidataDate(rawTime);
    final titleRole = AnswerExtractor.formatRoleTitle(roleLabel);

    return AnswerCandidate(
      source: source,
      text: IncumbentExtraction(name: name, role: titleRole, sinceDate: sinceDate).formatSentence(titleRole),
      url: 'https://www.wikidata.org/wiki/$entityId',
      baseConfidence: baseConfidence,
      isStructuredEntity: true,
      entityName: name,
      roleLabel: titleRole,
      sinceDate: sinceDate,
      sinceIso: sinceIso,
    );
  }

  Future<List<AnswerCandidate>> _fetchWikidataOfficeholders(String roleLabel) async {
    final out = <AnswerCandidate>[];
    if (roleLabel.isEmpty) return out;
    final searchUri = Uri.https(
      'www.wikidata.org',
      '/w/api.php',
      <String, String>{
        'action': 'wbsearchentities',
        'search': roleLabel,
        'language': 'en',
        'limit': '1',
        'format': 'json',
      },
    );
    final searchBody = await _getWithTimeout(searchUri);
    if (searchBody == null) return out;

    try {
      final decoded = json.decode(searchBody) as Map<String, dynamic>;
      final hits = (decoded['search'] as List<dynamic>?) ?? <dynamic>[];
      if (hits.isEmpty) return out;
      final entityId = (hits.first as Map<String, dynamic>)['id'] as String? ?? '';
      if (entityId.isEmpty) return out;

      final claimsUri = Uri.https(
        'www.wikidata.org',
        '/w/api.php',
        <String, String>{
          'action': 'wbgetentities',
          'ids': entityId,
          'props': 'claims',
          'format': 'json',
        },
      );
      final claimsBody = await _getWithTimeout(claimsUri);
      if (claimsBody == null) return out;
      final claimsJson = json.decode(claimsBody) as Map<String, dynamic>;
      final entity = ((claimsJson['entities'] as Map<String, dynamic>?)?[entityId]) as Map<String, dynamic>?;
      final claims = entity?['claims'] as Map<String, dynamic>?;
      if (claims == null) return out;

      // P1308: officeholder directly on the position entity
      final p1308Hit = await _resolveWikidataClaim(
        _pickCurrentWikidataClaim(claims['P1308'] as List<dynamic>?),
        source: 'wikidata_p1308',
        entityId: entityId,
        roleLabel: roleLabel,
        baseConfidence: 0.94,
      );
      if (p1308Hit != null) out.add(p1308Hit);

      // P6: head of government directly on entity or on its country/jurisdiction (P17 / P1001)
      final directP6 = _pickCurrentWikidataClaim(claims['P6'] as List<dynamic>?);
      if (directP6 != null) {
        final p6Hit = await _resolveWikidataClaim(
          directP6,
          source: 'wikidata_p6',
          entityId: entityId,
          roleLabel: roleLabel,
          baseConfidence: 0.94,
        );
        if (p6Hit != null) out.add(p6Hit);
      } else if (RegExp(r'\b(prime\s+minister|head\s+of\s+government|chancellor)\b', caseSensitive: false).hasMatch(roleLabel)) {
        final p17List = (claims['P17'] as List<dynamic>?) ?? (claims['P1001'] as List<dynamic>?);
        Map<String, dynamic>? firstJur;
        if (p17List != null && p17List.isNotEmpty) {
          firstJur = p17List.first as Map<String, dynamic>?;
        }
        final jurValue = ((firstJur?['mainsnak'] as Map<String, dynamic>?)?['datavalue']
                as Map<String, dynamic>?)?['value'] as Map<String, dynamic>?;
        final jurId = jurValue?['id'] as String?;
        if (jurId != null && jurId.isNotEmpty) {
          final jurUri = Uri.https(
            'www.wikidata.org',
            '/w/api.php',
            <String, String>{
              'action': 'wbgetentities',
              'ids': jurId,
              'props': 'claims',
              'format': 'json',
            },
          );
          final jurBody = await _getWithTimeout(jurUri);
          if (jurBody != null) {
            final jurJson = json.decode(jurBody) as Map<String, dynamic>;
            final jurClaims = ((jurJson['entities'] as Map<String, dynamic>?)?[jurId] as Map<String, dynamic>?)?['claims'] as Map<String, dynamic>?;
            final p6Hit = await _resolveWikidataClaim(
              _pickCurrentWikidataClaim(jurClaims?['P6'] as List<dynamic>?),
              source: 'wikidata_p6',
              entityId: jurId,
              roleLabel: roleLabel,
              baseConfidence: 0.94,
            );
            if (p6Hit != null) out.add(p6Hit);
          }
        }
      }
      return out;
    } catch (_) {
      return out;
    }
  }

  Future<String?> _fetchPersonBioOneSentence(String personName) async {
    final clean = personName.trim();
    if (clean.isEmpty) return null;
    final uri = Uri.https(
      'en.wikipedia.org',
      '/api/rest_v1/page/summary/${Uri.encodeComponent(clean.replaceAll(" ", "_"))}',
    );
    final body = await _getWithTimeout(uri);
    if (body == null) return null;
    try {
      final map = json.decode(body) as Map<String, dynamic>;
      final extract = _stripHtml(map['extract'] as String? ?? '');
      if (extract.length < 25) return null;
      return extractor.extractFirstSentence(extract);
    } catch (_) {
      return null;
    }
  }

  Future<List<AnswerCandidate>> _fetchDuckDuckGoCandidates(String query) async {
    final uri = Uri.https(
      'html.duckduckgo.com',
      '/html/',
      <String, String>{'q': query},
    );
    final html = await _getWithTimeout(uri);
    if (html == null) return const <AnswerCandidate>[];

    final snippetPattern = RegExp(
      r'class="result__snippet"[^>]*>([\s\S]*?)</a>',
      caseSensitive: false,
    );
    final out = <AnswerCandidate>[];
    for (final match in snippetPattern.allMatches(html).take(4)) {
      final clean = _stripHtml(match.group(1) ?? '');
      if (clean.length >= 24) {
        out.add(AnswerCandidate(
          source: 'duckduckgo',
          text: clean,
          url: uri.toString(),
          baseConfidence: 0.72,
        ));
      }
    }
    return out;
  }

  Future<String?> _getWithTimeout(Uri uri) async {
    if (!_isAllowedPublicHttps(uri)) return null;
    for (var attempt = 0; attempt < 2; attempt++) {
      try {
        final response = await _client
            .get(
              uri,
              headers: const <String, String>{
                'User-Agent': 'JarvisOfflineAssistant/1.0 (Android)',
                'Accept-Language': 'en-US,en;q=0.9',
              },
            )
            .timeout(requestTimeout);
        if (response.statusCode == 200 && response.body.trim().isNotEmpty) {
          return response.body;
        }
      } on SocketException {
        return null;
      } on TimeoutException {
        continue;
      } catch (_) {
        continue;
      }
    }
    return null;
  }

  bool _isAllowedPublicHttps(Uri uri) {
    if (uri.scheme != 'https') return false;
    final host = uri.host.toLowerCase();
    if (host == 'localhost' ||
        host.endsWith('.local') ||
        host.startsWith('127.') ||
        host.startsWith('10.') ||
        host.startsWith('192.168.') ||
        host.startsWith('169.254.')) {
      return false;
    }
    return host.contains('.');
  }

  String _stripHtml(String input) {
    return input
        .replaceAll(RegExp(r'<script[^>]*>[\s\S]*?</script>', caseSensitive: false), ' ')
        .replaceAll(RegExp(r'<style[^>]*>[\s\S]*?</style>', caseSensitive: false), ' ')
        .replaceAll(RegExp(r'<[^>]+>'), ' ')
        .replaceAll('&amp;', '&')
        .replaceAll('&quot;', '"')
        .replaceAll('&#39;', "'")
        .replaceAll('&#x27;', "'")
        .replaceAll('&nbsp;', ' ')
        .replaceAll('&lt;', '<')
        .replaceAll('&gt;', '>')
        .replaceAll(RegExp(r'\s+'), ' ')
        .trim();
  }
}