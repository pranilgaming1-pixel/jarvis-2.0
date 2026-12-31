import type { BlueprintFile } from '../engine/types';

export const AUTONOMOUS_SKILL_FILES: BlueprintFile[] = [
  {
    id: 'p3-gemini-web-brain',
    path: 'lib/brain/gemini_web_brain.dart',
    phase: 3,
    language: 'dart',
    title: 'GeminiWebBrain',
    summary:
      'Optional online Gemini 2.5 Flash client with Google Search grounding (10s timeout, concise 1-2 spoken sentence replies, markdown stripping, and GEMINI_ERR / GEMINI_FAIL fallback logging).',
    content: `import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;

import 'jarvis_brain_context.dart';
import 'jarvis_database.dart';

/// Encrypted on-device storage for an optional Gemini API key (Android Keystore).
class GeminiKeyStore {
  static const String _storageKey = 'jarvis_gemini_api_key';
  final FlutterSecureStorage _storage;

  GeminiKeyStore({FlutterSecureStorage? storage})
      : _storage = storage ??
            const FlutterSecureStorage(
              aOptions: AndroidOptions(encryptedSharedPreferences: true),
            );

  Future<String?> loadKey() async {
    try {
      final value = (await _storage.read(key: _storageKey))?.trim();
      return (value == null || value.isEmpty) ? null : value;
    } catch (err) {
      debugPrint('GEMINI_ERR: keystore_read_failed=\$err');
      return null;
    }
  }

  Future<void> saveKey(String apiKey) async {
    final clean = apiKey.trim();
    if (clean.isEmpty) {
      await clearKey();
      return;
    }
    await _storage.write(key: _storageKey, value: clean);
    debugPrint('GEMINI_KEY_SAVED: source=secure_storage');
  }

  Future<void> clearKey() async {
    await _storage.delete(key: _storageKey);
    debugPrint('GEMINI_KEY_CLEARED: source=secure_storage');
  }
}

class GeminiWebBrain {
  final String fallbackApiKey;
  final http.Client _client;
  final Duration timeout;
  final String model;
  final JarvisBrainContext brainContext;
  String? _overrideKey;

  GeminiWebBrain({
    String apiKey = '',
    http.Client? client,
    this.timeout = const Duration(seconds: 10),
    this.model = 'gemini-2.5-flash',
    JarvisBrainContext? brainContext,
  })  : fallbackApiKey = apiKey.trim(),
        _client = client ?? http.Client(),
        brainContext = brainContext ?? const JarvisBrainContext();

  String get _effectiveKey {
    final override = _overrideKey?.trim();
    if (override != null && override.isNotEmpty) return override;
    return fallbackApiKey;
  }

  bool get isConfigured => _effectiveKey.isNotEmpty;

  String get apiKey => _effectiveKey;

  String get keySource {
    final override = _overrideKey?.trim();
    if (override != null && override.isNotEmpty) return 'saved';
    if (fallbackApiKey.isNotEmpty) return 'build';
    return 'none';
  }

  void updateKey(String? nextKey) {
    final clean = nextKey?.trim();
    _overrideKey = (clean == null || clean.isEmpty) ? null : clean;
    debugPrint('GEMINI_KEY_LOADED: source=\$keySource');
  }

  /// Calls Gemini with Google Search grounding and returns a clean 1-2 sentence spoken answer.
  /// Logs GEMINI_KEY_MISSING when unconfigured, GEMINI_ERR on HTTP/runtime failure, and GEMINI_OK on success.
  Future<String?> askOnline(String rawQuery) async {
    final cleanKey = _effectiveKey;
    if (cleanKey.isEmpty) {
      debugPrint('GEMINI_KEY_MISSING: build with --dart-define=GEMINI_API_KEY=... or save one via the top-right key icon');
      return null;
    }

    final query = rawQuery.trim();
    if (query.isEmpty) return null;

    final uri = Uri.https(
      'generativelanguage.googleapis.com',
      '/v1beta/models/\$model:generateContent',
    );

    const basePrompt =
        'You are JARVIS, a calm, concise voice assistant. Answer the user query '
        'in 1 to 2 short spoken sentences suitable for text-to-speech. '
        'Do not use markdown, bullet lists, or citation brackets. '
        'Do not give dictionary or Wikipedia definitions of offices or titles '
        'unless the user explicitly asks "what is" or "define". '
        'For "who is" or "current" questions, state the current person name directly.';

    final systemPrompt = await brainContext.buildSystemPrompt(
      baseInstruction: basePrompt,
    );

    final payload = <String, dynamic>{
      'system_instruction': <String, dynamic>{
        'parts': <Map<String, String>>[
          <String, String>{'text': systemPrompt},
        ],
      },
      'contents': <Map<String, dynamic>>[
        <String, dynamic>{
          'parts': <Map<String, String>>[
            <String, String>{'text': query},
          ],
        },
      ],
      'tools': <Map<String, dynamic>>[
        <String, dynamic>{'google_search': <String, dynamic>{}},
      ],
      'generationConfig': <String, dynamic>{
        'temperature': 0.2,
        'maxOutputTokens': 160,
      },
    };

    try {
      final response = await _client
          .post(
            uri,
            headers: <String, String>{
              'Content-Type': 'application/json',
              'x-goog-api-key': cleanKey,
            },
            body: json.encode(payload),
          )
          .timeout(timeout);

      if (response.statusCode != 200) {
        debugPrint('GEMINI_ERR: \${response.statusCode} \${_truncate(response.body, 200)}');
        return null;
      }

      final decoded = json.decode(response.body) as Map<String, dynamic>;
      final candidates = decoded['candidates'] as List<dynamic>?;
      if (candidates == null || candidates.isEmpty) {
        debugPrint('GEMINI_FAIL: reason=empty_candidates');
        return null;
      }

      final content = (candidates.first as Map<String, dynamic>)['content'] as Map<String, dynamic>?;
      final parts = content?['parts'] as List<dynamic>?;
      if (parts == null || parts.isEmpty) {
        debugPrint('GEMINI_FAIL: reason=empty_parts');
        return null;
      }

      final rawText = parts
          .whereType<Map<String, dynamic>>()
          .map((p) => p['text'] as String? ?? '')
          .join(' ')
          .trim();

      final cleaned = cleanSpokenText(rawText);
      if (cleaned.isEmpty) {
        debugPrint('GEMINI_FAIL: reason=blank_response');
        return null;
      }

      debugPrint('GEMINI_OK: model=\$model source=\$keySource len=\${cleaned.length}');
      unawaited(JarvisDatabase.logTurn('user', query));
      unawaited(JarvisDatabase.logTurn('assistant', cleaned));
      return cleaned;
    } on TimeoutException {
      debugPrint('GEMINI_FAIL: reason=timeout_\${timeout.inSeconds}s');
      return null;
    } on SocketException catch (err) {
      debugPrint('GEMINI_FAIL: reason=network_error detail=\${err.message}');
      return null;
    } catch (err) {
      debugPrint('GEMINI_ERR: exception=\$err');
      return null;
    }
  }

  /// Strips markdown syntax, citation markers, and excess whitespace for fast Piper TTS playback.
  String cleanSpokenText(String raw) {
    var out = raw
        .replaceAllMapped(RegExp(r'\\[([^\\]]+)\\]\\([^)]+\\)'), (m) => m.group(1) ?? '')
        .replaceAll(RegExp(r'\\[\\d+(?:,\\s*\\d+)*\\]'), '')
        .replaceAll(RegExp(r'\\*{1,3}|_{1,3}|~{2}|\\\`+'), '')
        .replaceAll(RegExp(r'^#+\\s*', multiLine: true), '')
        .replaceAll(RegExp(r'^\\s*[-*•]\\s+', multiLine: true), '')
        .replaceAll(RegExp(r'\\s+'), ' ')
        .trim();

    if (out.length > 320) {
      final cut = out.substring(0, 320);
      final lastPeriod = cut.lastIndexOf('.');
      out = lastPeriod > 60 ? cut.substring(0, lastPeriod + 1) : '\${cut.trim()}...';
    }
    return out;
  }

  String _truncate(String value, int maxLen) {
    final compact = value.replaceAll(RegExp(r'\\s+'), ' ').trim();
    return compact.length <= maxLen ? compact : '\${compact.substring(0, maxLen)}...';
  }
}`,
  },
  {
    id: 'p3-answer-extractor',
    path: 'lib/brain/answer_extractor.dart',
    phase: 3,
    language: 'dart',
    title: 'AnswerExtractor',
    summary:
      'Question-aware query rewriter & multi-source answer ranker (entity/incumbent vs definition vs how-to) with wikitext infobox parsing, definition down-ranking, refresh prefix stripping, and QA_EXTRACT_* logs.',
    content: `import 'package:flutter/foundation.dart';

enum QuestionIntent {
  incumbent,
  definition,
  howTo,
  fact,
}

class RefreshQuery {
  final bool forceRefresh;
  final String cleanQuery;

  const RefreshQuery({
    required this.forceRefresh,
    required this.cleanQuery,
  });
}

class AnswerCandidate {
  final String source;
  final String text;
  final String url;
  final double baseConfidence;
  final bool isStructuredEntity;
  final String? entityName;
  final String? roleLabel;
  final String? sinceDate;
  final String? sinceIso;

  const AnswerCandidate({
    required this.source,
    required this.text,
    required this.url,
    this.baseConfidence = 0.72,
    this.isStructuredEntity = false,
    this.entityName,
    this.roleLabel,
    this.sinceDate,
    this.sinceIso,
  });
}

class ExtractedAnswer {
  final QuestionIntent intent;
  final String directAnswer;
  final String summary;
  final String? personBio;
  final String? entityName;
  final String? sinceDate;
  final String sourceUrl;
  final String provider;
  final double confidence;
  final bool usedFallback;
  final List<String> steps;

  const ExtractedAnswer({
    required this.intent,
    required this.directAnswer,
    required this.summary,
    this.personBio,
    this.entityName,
    this.sinceDate,
    required this.sourceUrl,
    required this.provider,
    required this.confidence,
    required this.usedFallback,
    this.steps = const <String>[],
  });

  ExtractedAnswer withBio(String bio, {String? officeContext}) {
    final trimmedBio = bio.trim();
    final baseContext = (officeContext != null && officeContext.trim().isNotEmpty)
        ? officeContext.trim()
        : summary;
    final combinedSummary = trimmedBio.isNotEmpty
        ? (baseContext.contains(trimmedBio) ? baseContext : '\$baseContext Bio: \$trimmedBio')
        : baseContext;
    return ExtractedAnswer(
      intent: intent,
      directAnswer: directAnswer,
      summary: combinedSummary,
      personBio: trimmedBio.isNotEmpty ? trimmedBio : personBio,
      entityName: entityName,
      sinceDate: sinceDate,
      sourceUrl: sourceUrl,
      provider: provider,
      confidence: confidence,
      usedFallback: usedFallback,
      steps: steps,
    );
  }
}

class IncumbentExtraction {
  final String name;
  final String? role;
  final String? sinceDate;

  const IncumbentExtraction({
    required this.name,
    this.role,
    this.sinceDate,
  });

  String formatSentence(String fallbackRole) {
    final rawRole = (role != null && role!.trim().isNotEmpty)
        ? role!.trim()
        : fallbackRole.trim();
    final roleText = AnswerExtractor.formatRoleTitle(rawRole);
    if (roleText.isNotEmpty && sinceDate != null && sinceDate!.trim().isNotEmpty) {
      return 'The current \$roleText is \$name (since \${sinceDate!.trim()}).';
    }
    if (roleText.isNotEmpty) {
      return 'The current \$roleText is \$name.';
    }
    return '\$name.';
  }
}

class AnswerExtractor {
  const AnswerExtractor();

  static final RegExp _refreshPrefix = RegExp(
    r'^(?:refresh|update|recheck|re-check)\\s+(.+)$',
    caseSensitive: false,
  );

  static final RegExp _incumbentTrigger = RegExp(
    r'\\b(who\\s+is|whos|who\\s+are|current|incumbent|prime\\s+minister|president|ceo|chief\\s+executive|mayor|governor|chancellor|head\\s+of\\s+state|leader|chairperson|director|foreign\\s+minister|home\\s+minister|finance\\s+minister)\\b',
    caseSensitive: false,
  );

  static final RegExp _howToTrigger = RegExp(
    r'^(?:how\\s+to|how\\s+do\\s+i|how\\s+can\\s+i|steps\\s+to|guide\\s+to)\\b',
    caseSensitive: false,
  );

  static final RegExp _definitionTrigger = RegExp(
    r'^(?:what\\s+is|whats|define|explain|meaning\\s+of|what\\s+does)\\b',
    caseSensitive: false,
  );

  static final RegExp _definitionBoilerplate = RegExp(
    r'\\b(is\\s+the\\s+head\\s+of\\s+government|is\\s+the\\s+head\\s+of\\s+state|is\\s+an?\\s+(?:office|position|role|title|political\\s+office|highest-ranking)|refers\\s+to|is\\s+a\\s+type\\s+of|leads\\s+the\\s+council\\s+of\\s+ministers|holds\\s+the\\s+chief\\s+executive\\s+authority)\\b',
    caseSensitive: false,
  );

  static const Set<String> _smallWords = <String>{'of', 'the', 'and', 'in', 'for', 'to', 'at', 'on', 'by'};
  static const Set<String> _acronyms = <String>{'ceo', 'cfo', 'cto', 'pm', 'us', 'usa', 'uk', 'un', 'eu'};
  static const List<String> _months = <String>[
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];

  /// Formats a role phrase like "prime minister of nepal" -> "Prime Minister of Nepal".
  static String formatRoleTitle(String role) {
    final clean = role.trim().replaceAll(RegExp(r'\\s+'), ' ');
    if (clean.isEmpty) return '';
    final words = clean.split(' ');
    final formatted = <String>[];
    for (var i = 0; i < words.length; i++) {
      final w = words[i];
      final lower = w.toLowerCase();
      if (_acronyms.contains(lower)) {
        formatted.add(lower.toUpperCase());
      } else if (i > 0 && _smallWords.contains(lower)) {
        formatted.add(lower);
      } else {
        formatted.add(w[0].toUpperCase() + w.substring(1));
      }
    }
    return formatted.join(' ');
  }

  /// Formats a Wikidata P580 ISO timestamp ("+2026-03-27T00:00:00Z") -> "27 March 2026".
  String? formatWikidataDate(String? rawTime) {
    if (rawTime == null || rawTime.isEmpty) return null;
    final match = RegExp(r'^\\+?(\\d{4})-(\\d{2})-(\\d{2})').firstMatch(rawTime);
    if (match == null) return null;
    final year = match.group(1)!;
    final month = int.tryParse(match.group(2)!) ?? 0;
    final day = int.tryParse(match.group(3)!) ?? 0;
    if (month < 1 || month > 12 || day == 0) return year;
    return '\$day \${_months[month - 1]} \$year';
  }

  /// Returns the first clean sentence from a biography extract.
  String extractFirstSentence(String text) {
    final clean = text.replaceAll(RegExp(r'\\s+'), ' ').trim();
    if (clean.isEmpty) return '';
    final match = RegExp(r'^(.{20,260}?[.!?])(?:\\s+|$)').firstMatch(clean);
    if (match != null) return (match.group(1) ?? '').trim();
    return clean.length > 220 ? '\${clean.substring(0, 217).trim()}...' : clean;
  }

  /// Detects "refresh <query>" / "update <query>" so volatile facts bypass SQLite cache.
  RefreshQuery stripRefreshPrefix(String normalizedQuery) {
    final clean = normalizedQuery.trim();
    final match = _refreshPrefix.firstMatch(clean);
    if (match != null) {
      final inner = match.group(1)!.trim();
      if (inner.isNotEmpty) {
        debugPrint('QA_CACHE_REFRESH: query="\$inner"');
        return RefreshQuery(forceRefresh: true, cleanQuery: inner);
      }
    }
    return RefreshQuery(forceRefresh: false, cleanQuery: clean);
  }

  /// Classifies normalized user questions to drive search rewriting and answer ranking.
  QuestionIntent classify(String query) {
    final q = query.trim().toLowerCase();
    if (_howToTrigger.hasMatch(q)) return QuestionIntent.howTo;
    if (_incumbentTrigger.hasMatch(q)) return QuestionIntent.incumbent;
    if (_definitionTrigger.hasMatch(q)) return QuestionIntent.definition;
    return QuestionIntent.fact;
  }

  /// Rewrites search queries so incumbent questions target officeholders instead of office definitions.
  List<String> buildSearchQueries(String query, QuestionIntent intent) {
    final base = query.trim();
    if (base.isEmpty) return const <String>[];

    if (intent == QuestionIntent.incumbent) {
      final coreRole = base
          .replaceFirst(
            RegExp(r'^(?:who\\s+is|whos|who\\s+was|tell\\s+me\\s+who\\s+is)\\s+(?:the\\s+)?(?:current\\s+)?', caseSensitive: false),
            '',
          )
          .trim();
      final queries = <String>[
        if (coreRole.isNotEmpty) '\$coreRole incumbent officeholder',
        if (coreRole.isNotEmpty) 'current \$coreRole assumed office',
        base,
        if (coreRole.isNotEmpty && coreRole != base) coreRole,
      ];
      return queries.toSet().toList();
    }

    if (intent == QuestionIntent.howTo) {
      return <String>[base, '\$base steps'];
    }

    return <String>[base];
  }

  /// Infers the role label (e.g., "Prime Minister of Nepal") for natural phrasing.
  String inferRoleLabel(String query) {
    return query
        .trim()
        .replaceFirst(
          RegExp(r'^(?:who\\s+is|whos|tell\\s+me\\s+who\\s+is)\\s+(?:the\\s+)?(?:current\\s+|incumbent\\s+)?', caseSensitive: false),
          '',
        )
        .replaceFirst(RegExp(r'[?.!]+$'), '')
        .trim();
  }

  /// Extracts incumbent person name + optional appointment date from Wikipedia wikitext infobox.
  IncumbentExtraction? extractFromWikitextInfobox(String wikitext, {String? fallbackRole}) {
    if (wikitext.isEmpty) return null;

    final incumbentMatch = RegExp(
      r'^\\s*\\|\\s*(?:incumbent|officeholder|leader_name1?|ceo|president|current_holder)\\s*=\\s*(.+)$',
      multiLine: true,
      caseSensitive: false,
    ).firstMatch(wikitext);

    if (incumbentMatch == null) return null;

    final rawName = _cleanWikitextValue(incumbentMatch.group(1) ?? '');
    if (!_looksLikePersonName(rawName)) return null;

    final sinceMatch = RegExp(
      r'^\\s*\\|\\s*(?:incumbentsince|incumbent_since|since|term_start1?|assumed_office)\\s*=\\s*(.+)$',
      multiLine: true,
      caseSensitive: false,
    ).firstMatch(wikitext);

    final rawSince = sinceMatch != null ? _cleanWikitextValue(sinceMatch.group(1) ?? '') : null;
    final cleanSince = (rawSince != null && rawSince.length >= 4 && rawSince.length <= 36)
        ? rawSince
        : null;

    return IncumbentExtraction(
      name: rawName,
      role: fallbackRole,
      sinceDate: cleanSince,
    );
  }

  /// Extracts an incumbent name + role/date from prose search snippets (Wikipedia/DuckDuckGo).
  IncumbentExtraction? extractIncumbentFromProse(String text, {String? fallbackRole}) {
    final clean = text.replaceAll(RegExp(r'\\s+'), ' ').trim();
    if (clean.isEmpty) return null;

    const namePart = r"([A-Z][a-zA-Z.'-]+(?:\\s+[A-Z][a-zA-Z.'-]+){1,4})";
    const datePart = r'([0-9]{1,2}\\s+[A-Z][a-z]+\\s+[0-9]{4}|[A-Z][a-z]+\\s+[0-9]{1,2},?\\s+[0-9]{4}|[0-9]{4})';

    final patterns = <RegExp>[
      RegExp('[Ii]ncumbent(?:\\\\s+is)?\\\\s+\$namePart(?:,?\\\\s+(?:who\\\\s+)?(?:assumed\\\\s+office|since|serving\\\\s+since)\\\\s+(?:on\\\\s+)?\$datePart)?', caseSensitive: true),
      RegExp('\$namePart\\\\s+(?:assumed\\\\s+office|took\\\\s+office|has\\\\s+served\\\\s+as)\\\\s+(?:as\\\\s+)?(?:the\\\\s+)?(?:[^.,;]{2,60}?)?(?:on|since)\\\\s+\$datePart', caseSensitive: true),
      RegExp('\$namePart\\\\s+is\\\\s+(?:the\\\\s+)?(?:current|incumbent)\\\\s+([^.,;]{3,60})', caseSensitive: true),
      RegExp('[Aa]ppointed\\\\s+\$namePart\\\\s+as\\\\s+(?:the\\\\s+)?([^.,;]{3,60})', caseSensitive: true),
      RegExp('\$namePart\\\\s+assumed\\\\s+office', caseSensitive: true),
    ];

    for (var i = 0; i < patterns.length; i++) {
      final match = patterns[i].firstMatch(clean);
      if (match == null) continue;
      final candidateName = (match.group(1) ?? '').trim();
      if (!_looksLikePersonName(candidateName)) continue;

      String? since;
      String? role = fallbackRole;
      if (i == 0 || i == 1) {
        if (match.groupCount >= 2) {
          since = match.group(2)?.trim();
        }
      } else if (i == 2 || i == 3) {
        if (match.groupCount >= 2) {
          final parsedRole = match.group(2)?.trim();
          if (parsedRole != null && parsedRole.isNotEmpty) {
            role = parsedRole;
          }
        }
      }
      return IncumbentExtraction(name: candidateName, role: role, sinceDate: since);
    }
    return null;
  }

  /// Extracts ordered actionable steps for how-to queries.
  List<String> extractOrderedSteps(String text) {
    final clean = text.replaceAll(RegExp(r'\\s+'), ' ').trim();
    if (clean.isEmpty) return const <String>[];

    final numbered = RegExp(r'(?:^|\\s)(?:\\d+[.)])\\s+([^.!?]+[.!?]?)')
        .allMatches(clean)
        .map((m) => (m.group(1) ?? '').trim())
        .where((s) => s.length >= 8)
        .take(6)
        .toList();
    if (numbered.length >= 2) return numbered;

    final sentences = clean
        .split(RegExp(r'(?<=[.!?])\\s+'))
        .map((s) => s.trim())
        .where((s) => s.isNotEmpty);
    final verb = RegExp(
      r'^(?:open|tap|click|select|go to|navigate|press|scroll|toggle|enable|disable|type|enter|swipe|download|install|run|check)\\b',
      caseSensitive: false,
    );
    return sentences.where(verb.hasMatch).take(5).toList();
  }

  /// Scores all candidate answers against question intent so office definitions rank below incumbent matches.
  ExtractedAnswer? extractBestAnswer({
    required String query,
    required QuestionIntent intent,
    required List<AnswerCandidate> candidates,
  }) {
    if (candidates.isEmpty) return null;

    final roleLabel = inferRoleLabel(query);
    _ScoredCandidate? best;
    String summaryText = '';

    for (final candidate in candidates) {
      if (summaryText.isEmpty && candidate.text.length >= 40 && !candidate.isStructuredEntity) {
        summaryText = _trimSummary(candidate.text);
      }

      var score = candidate.baseConfidence;
      var directText = candidate.text.trim();
      var isDirectHit = false;
      var steps = const <String>[];
      var entityName = candidate.entityName;
      var sinceDate = candidate.sinceDate;

      if (intent == QuestionIntent.incumbent) {
        if (candidate.isStructuredEntity) {
          score += 0.80 + (candidate.sinceDate != null ? 0.14 : 0.0);
          isDirectHit = true;
          if (entityName != null && entityName.isNotEmpty) {
            directText = IncumbentExtraction(
              name: entityName,
              role: candidate.roleLabel ?? roleLabel,
              sinceDate: sinceDate,
            ).formatSentence(roleLabel);
          }
        } else {
          final parsed = extractIncumbentFromProse(candidate.text, fallbackRole: roleLabel);
          if (parsed != null) {
            entityName = parsed.name;
            sinceDate = parsed.sinceDate;
            directText = parsed.formatSentence(roleLabel);
            score += parsed.sinceDate != null ? 0.55 : 0.42;
            isDirectHit = true;
          } else if (_definitionBoilerplate.hasMatch(candidate.text)) {
            // Down-rank generic office definitions so structured/entity answers always win.
            score -= 0.55;
          }
        }
      } else if (intent == QuestionIntent.howTo) {
        steps = extractOrderedSteps(candidate.text);
        if (steps.length >= 2) {
          directText = steps.asMap().entries.map((e) => '\${e.key + 1}. \${e.value}').join(' ');
          score += 0.4;
          isDirectHit = true;
        }
      } else if (intent == QuestionIntent.definition) {
        if (candidate.text.length >= 40) {
          score += 0.2;
          isDirectHit = true;
        }
      } else {
        if (candidate.text.length >= 24) {
          isDirectHit = true;
        }
      }

      final scored = _ScoredCandidate(
        candidate: candidate,
        directAnswer: _trimDirect(directText),
        summary: summaryText.isNotEmpty ? summaryText : _trimSummary(candidate.text),
        score: score,
        isDirectHit: isDirectHit,
        steps: steps,
        entityName: entityName,
        sinceDate: sinceDate,
      );

      final preferFreshStructured = best != null &&
          intent == QuestionIntent.incumbent &&
          candidate.isStructuredEntity &&
          best.candidate.isStructuredEntity &&
          candidate.sinceIso != null &&
          best.candidate.sinceIso != null &&
          candidate.sinceIso != best.candidate.sinceIso;

      if (best == null ||
          (preferFreshStructured
              ? candidate.sinceIso!.compareTo(best.candidate.sinceIso!) > 0
              : scored.score > best.score)) {
        best = scored;
      }
    }

    if (best == null) return null;

    if (best.isDirectHit) {
      debugPrint('QA_EXTRACT_HIT: intent=\${intent.name} provider=\${best.candidate.source} answer="\${best.directAnswer}"');
    } else {
      debugPrint('QA_EXTRACT_FALLBACK: intent=\${intent.name} provider=\${best.candidate.source}');
    }

    return ExtractedAnswer(
      intent: intent,
      directAnswer: best.directAnswer,
      summary: best.summary,
      entityName: best.entityName,
      sinceDate: best.sinceDate,
      sourceUrl: best.candidate.url,
      provider: best.candidate.source,
      confidence: best.score.clamp(0.1, 0.99),
      usedFallback: !best.isDirectHit,
      steps: best.steps,
    );
  }

  String _cleanWikitextValue(String raw) {
    var out = raw
        .replaceAll(RegExp(r'<ref[^>]*>[\\s\\S]*?</ref>', caseSensitive: false), ' ')
        .replaceAll(RegExp(r'<ref[^/>]*/>', caseSensitive: false), ' ')
        .replaceAll(RegExp(r'<br\\s*/?>', caseSensitive: false), ' ')
        .replaceAll(RegExp(r'<!--[\\s\\S]*?-->'), ' ');

    // Expand wiki links [[Target|Label]] -> Label, [[Target]] -> Target
    out = out.replaceAllMapped(RegExp(r'\\[\\[(?:[^|\\]]*\\|)?([^\\]]+)\\]\\]'), (m) => m.group(1) ?? '');
    // Parse {{start date|YYYY|M|D}} templates cleanly
    final startDate = RegExp(r'\\{\\{start\\s+date(?:[^|}]*)\\|(\\d{4})\\|(\\d{1,2})\\|(\\d{1,2})', caseSensitive: false).firstMatch(out);
    if (startDate != null) {
      const months = <String>[
        'January', 'February', 'March', 'April', 'May', 'June',
        'July', 'August', 'September', 'October', 'November', 'December',
      ];
      final y = startDate.group(1)!;
      final mIdx = (int.tryParse(startDate.group(2)!) ?? 1).clamp(1, 12) - 1;
      final d = int.tryParse(startDate.group(3)!) ?? 1;
      return '\$d \${months[mIdx]} \$y';
    }
    // Strip remaining templates and wiki bold/italic markers
    out = out
        .replaceAll(RegExp(r'\\{\\{[^}]*\\}\\}'), ' ')
        .replaceAll("''", '')
        .replaceAll(RegExp(r'\\s+'), ' ')
        .trim();
    // Cut trailing parenthetical notes like "(acting)" only if long
    out = out.replaceFirst(RegExp(r'\\s*\\([^)]{20,}\\)\\s*$'), '').trim();
    return out;
  }

  bool _looksLikePersonName(String value) {
    if (value.length < 4 || value.length > 60) return false;
    if (RegExp(r'\\b(office|vacant|none|unknown|government|republic|ministry|position|wikipedia|prime minister|president)\\b', caseSensitive: false).hasMatch(value)) {
      return false;
    }
    if (RegExp(r'^(?:Incumbent|Current|Interim|Acting|Former|The|New)\\b').hasMatch(value)) {
      return false;
    }
    final words = value.split(RegExp(r'\\s+'));
    if (words.length < 2 || words.length > 5) return false;
    return RegExp(r'^[A-Z]').hasMatch(words.first);
  }

  String _trimDirect(String text) {
    final clean = text.trim();
    if (clean.length <= 220) return clean;
    final cut = clean.substring(0, 220);
    final lastPeriod = cut.lastIndexOf('.');
    return lastPeriod > 60 ? cut.substring(0, lastPeriod + 1) : '\$cut...';
  }

  String _trimSummary(String text) {
    final clean = text.trim();
    if (clean.length <= 340) return clean;
    final cut = clean.substring(0, 340);
    final lastPeriod = cut.lastIndexOf('.');
    return lastPeriod > 90 ? cut.substring(0, lastPeriod + 1) : '\$cut...';
  }
}

class _ScoredCandidate {
  final AnswerCandidate candidate;
  final String directAnswer;
  final String summary;
  final double score;
  final bool isDirectHit;
  final List<String> steps;
  final String? entityName;
  final String? sinceDate;

  const _ScoredCandidate({
    required this.candidate,
    required this.directAnswer,
    required this.summary,
    required this.score,
    required this.isDirectHit,
    required this.steps,
    this.entityName,
    this.sinceDate,
  });
}`,
  },
  {
    id: 'p3-autonomous-skill-brain',
    path: 'lib/brain/autonomous_skill_brain.dart',
    phase: 3,
    language: 'dart',
    title: 'AutonomousSkillBrain',
    summary:
      'Question-aware offline-first brain: Tier 1 guard, SQLite recall with direct_answer/summary, refresh/update cache bypass, Wikipedia Search + Wikitext Infobox + Wikidata P1308 + DuckDuckGo HTML extraction, and failure-only deduplicated curiosity_queue.',
    content: `import 'dart:async';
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
        .replaceAll(RegExp(r"['’\`]+"), '')
        .replaceAll(RegExp(r'[.!?,;:]+'), ' ')
        .replaceAll(RegExp(r'\\s+'), ' ');

    final prefixes = <RegExp>[
      RegExp(r'^(hey|hi|ok|okay)\\s+jarvis\\s*'),
      RegExp(r'^(jarvis|jar\\s+vis|chavis|service)\\s*'),
      RegExp(r'^(please|kindly)\\s+'),
      RegExp(r'^(can|could|would|will)\\s+you\\s+'),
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
      r'^(open|launch|start)\\s+\\S+'
      r'|\\b(whats\\s+(?:the\\s+)?(?:current\\s+)?time|what\\s+is\\s+(?:the\\s+)?(?:current\\s+)?time|time is it|current time|tell me the time)\\b'
      r'|\\b(whats\\s+(?:todays\\s+|the\\s+|current\\s+)?(?:date|day)|what\\s+is\\s+(?:todays\\s+|the\\s+|current\\s+)?(?:date|day)|what\\s+(?:day|date)\\s+is\\s+it|todays\\s+date|today\\s+date|current date)\\b'
      r'|\\b(flashlight|torch|volume\\s+(?:up|down|zero)|mute|silence|battery|go home|go back|screenshot|lock\\s+(?:the\\s+)?(?:screen|phone))\\b',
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
      debugPrint('QA_CACHE_REFRESH: reason=user_requested topic="\$topic"');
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
          debugPrint('QA_CACHE_REFRESH: reason=purged_wiki_definition topic="\$topic"');
        } else if (isStaleIncumbent) {
          staleFallback = cached;
          debugPrint('QA_CACHE_REFRESH: reason=upgrade_non_gemini_incumbent topic="\$topic" source="\$cachedSource"');
        } else {
          debugPrint('ROUTE: LOCAL_KB topic="\$topic" hits=\${cached.hitCount} source="\$cachedSource"');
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
          'Learned "\$topic" -> "\$geminiReply" via gemini:google_search.',
        );
        debugPrint('ROUTE: GEMINI_ONLINE topic="\$topic"');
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
        extracted.steps.isNotEmpty ? 'ui_procedure' : 'qa_extracted_\${intent.name}',
        'Learned "\$topic" -> "\${extracted.directAnswer}" via \${extracted.provider}.',
      );
      debugPrint('ROUTE: WEB_FALLBACK provider=\${extracted.provider} intent=\${intent.name} topic="\$topic"');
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
      debugPrint('ROUTE: LOCAL_KB topic="\$topic" fallback=offline_upgrade_failed');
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
    debugPrint('ROUTE: OFFLINE_QUEUED topic="\$topic"');
    return SkillAnswer(
      answered: false,
      queuedOffline: true,
      route: 'OFFLINE_QUEUED',
      text: 'I could not reach the internet right now. I queued "\$topic" to learn automatically when back online.',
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
        debugPrint('ROUTE: GEMINI_ONLINE topic="\$topic"');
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
        debugPrint('QA_BIO_HOP: entity="\${best.entityName}" bio="\$bio"');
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
            '/api/rest_v1/page/summary/\${Uri.encodeComponent(title.replaceAll(" ", "_"))}',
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
        url: 'https://en.wikipedia.org/wiki/\${Uri.encodeComponent(pageTitle.replaceAll(" ", "_"))}',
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
    final match = RegExp(r'^\\+?(\\d{4}-\\d{2}-\\d{2})').firstMatch(raw);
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
      url: 'https://www.wikidata.org/wiki/\$entityId',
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
      } else if (RegExp(r'\\b(prime\\s+minister|head\\s+of\\s+government|chancellor)\\b', caseSensitive: false).hasMatch(roleLabel)) {
        final p17List = (claims['P17'] as List<dynamic>?) ?? (claims['P1001'] as List<dynamic>?);
        final firstJur = (p17List != null && p17List.isNotEmpty)
            ? p17List.first as Map<String, dynamic>
            : null;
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
      '/api/rest_v1/page/summary/\${Uri.encodeComponent(clean.replaceAll(" ", "_"))}',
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
      r'class="result__snippet"[^>]*>([\\s\\S]*?)</a>',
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
        .replaceAll(RegExp(r'<script[^>]*>[\\s\\S]*?</script>', caseSensitive: false), ' ')
        .replaceAll(RegExp(r'<style[^>]*>[\\s\\S]*?</style>', caseSensitive: false), ' ')
        .replaceAll(RegExp(r'<[^>]+>'), ' ')
        .replaceAll('&amp;', '&')
        .replaceAll('&quot;', '"')
        .replaceAll('&#39;', "'")
        .replaceAll('&#x27;', "'")
        .replaceAll('&nbsp;', ' ')
        .replaceAll('&lt;', '<')
        .replaceAll('&gt;', '>')
        .replaceAll(RegExp(r'\\s+'), ' ')
        .trim();
  }
}`,
  },
  {
    id: 'p3-gemini-live-bridge',
    path: 'lib/brain/gemini_live_bridge.dart',
    phase: 3,
    language: 'dart',
    title: 'GeminiLiveBridge',
    summary:
      'Real-time Gemini Live (BidiGenerateContent) WebSocket voice client with 16 kHz PCM mic uplink, gapless 24 kHz PCM playback, synchronous execute_phone_command tool bridge to HybridCommandRouter, ConfirmationGate preservation, and safe offline fallback.',
    content: `import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:flutter/foundation.dart';
import 'package:flutter_pcm_sound/flutter_pcm_sound.dart';
import 'package:record/record.dart';

import '../phone/phone_brain.dart';
import '../router/hybrid_command_router.dart';
import '../services/confirmation_gate.dart';
import 'jarvis_brain_context.dart';
import 'jarvis_database.dart';
import 'live_command_interceptor.dart';
import 'phone_playbook.dart';
import 'self_healer.dart';

enum GeminiLiveState {
  idle,
  connecting,
  listening,
  speaking,
  error,
}

class GeminiLiveBridge extends ChangeNotifier {
  static const String _liveEndpointHost = 'generativelanguage.googleapis.com';
  static const String _liveEndpointPath =
      '/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';

  static const String openAnyAppToolName = 'open_any_app';
  static const String openAnySettingToolName = 'open_any_setting';
  static const String executePhoneCommandToolName = 'execute_phone_command';
  static const String saveMemoryToolName = 'save_memory';
  static const String recallMemoryToolName = 'recall_memory';
  static const String inspectScreenToolName = 'inspect_screen';
  static const String runPhoneActionToolName = 'run_phone_action';
  static const String learnPhoneSkillToolName = 'learn_phone_skill';
  static const String tapPointToolName = 'tap_point';
  static const String typeTextToolName = 'type_text';
  static const String scrollScreenToolName = 'scroll_screen';
  static const String highlightElementToolName = 'highlight_element';
  static const String clearAnnotationsToolName = 'clear_annotations';
  static const int inputSampleRateHz = 16000;
  static const int outputSampleRateHz = 24000;

  static const String baseSystemInstructionText =
      'You are JARVIS, an autonomous Android AI assistant running natively on the user\\'s phone. '
      'YOU DO HAVE DIRECT ACCESS to open apps, change settings, and control the device through your tools. '
      'NEVER say "I cannot directly open apps", "I do not have access to your device", or suggest opening a web browser. '
      'Whenever the user asks to open any app (such as YouTube, Instagram, WhatsApp, or Settings), '
      'toggle a setting, or perform a phone action, you MUST immediately call open_any_app, '
      'open_any_setting, or execute_phone_command BEFORE speaking. '
      'Whenever live Skydive screen frames are streaming, you can see the phone screen in real time: '
      'call tap_point(x_norm, y_norm) with normalized 0.0-1.0 coordinates, type_text(text) for focused inputs, '
      'and scroll_screen(direction) with up/down/left/right to operate any UI directly. '
      'When guiding or teaching the user where to tap without clicking for them, call highlight_element(x_norm, y_norm, label) '
      'and clear_annotations() when moving to a new step. '
      'Whenever a setting must be toggled inside the screen (such as Dark mode, Hotspot, '
      'Bluetooth, Wi-Fi, Do Not Disturb, Battery saver, or Location), automatically follow '
      'this loop: call open_any_setting(setting_name), call inspect_screen() to locate the '
      'matching switch or label, call run_phone_action(action="tap_text", target=<label>), '
      'and inspect once more to verify the state changed (max 8 steps). If the user says '
      '"stop" or "cancel", abort immediately. '
      'Once you solve a new multi-step workflow, call learn_phone_skill(intent_key, description, steps_json) '
      'so JARVIS can run it offline next time. '
      'PAUSE BEFORE RISKY ACTIONS: Always pause and ask the user for brief confirmation before sending '
      'messages, making phone calls, purchasing or paying, uninstalling, or permanently deleting files, '
      'and pass their yes/no reply to execute_phone_command or wait before tapping the final confirmation button. '
      'Whenever the user shares a lasting personal fact or asks you to remember something, '
      'call save_memory(key_topic, fact). Whenever they ask what you remember, call recall_memory(query) first. '
      'Keep spoken replies short and natural without markdown symbols or bullet lists.';

  final HybridCommandRouter hybridRouter;
  final PhoneBrain phoneBrain;
  final PhonePlaybook phonePlaybook;
  final ConfirmationGate gate;
  final SelfHealer? selfHealer;
  final JarvisBrainContext brainContext;
  final LiveCommandInterceptor interceptor;
  final String Function() apiKeyProvider;
  final String model;
  final String voiceName;
  final void Function()? onFallbackToOffline;
  final Future<void> Function(String spokenText)? onLocalSpeak;
  Future<bool> Function(double xNorm, double yNorm, String label)? onHighlightElement;
  Future<void> Function()? onClearAnnotations;
  void Function(String caption)? onSkydiveCaption;
  void Function()? onStopRequested;

  final AudioRecorder _recorder = AudioRecorder();
  WebSocket? _socket;
  StreamSubscription<dynamic>? _socketSub;
  StreamSubscription<Uint8List>? _micSub;
  Completer<void>? _setupCompleter;

  GeminiLiveState _state = GeminiLiveState.idle;
  String _statusLabel = 'Offline voice ready';
  String _lastInputTranscript = '';
  String _lastOutputTranscript = '';
  String _pendingUserTurn = '';
  String _pendingAssistantTurn = '';
  bool _pcmInitialized = false;
  bool _running = false;
  bool _setupComplete = false;
  bool _toolCalledThisTurn = false;
  bool _suppressCurrentGeminiTurn = false;
  bool _localCommandDispatchedThisTurn = false;
  bool _stopping = false;
  bool _disposed = false;
  int _activeToolCalls = 0;
  int _screenFramesSent = 0;

  GeminiLiveBridge({
    required this.hybridRouter,
    required this.apiKeyProvider,
    PhoneBrain? phoneBrain,
    PhonePlaybook? phonePlaybook,
    ConfirmationGate? gate,
    this.selfHealer,
    JarvisBrainContext? brainContext,
    LiveCommandInterceptor? interceptor,
    this.model = 'models/gemini-4-live',
    this.voiceName = 'Zephyr',
    this.onFallbackToOffline,
    this.onLocalSpeak,
    this.onHighlightElement,
    this.onClearAnnotations,
    this.onSkydiveCaption,
    this.onStopRequested,
  })  : phoneBrain = phoneBrain ?? PhoneBrain(),
        phonePlaybook = phonePlaybook ?? const PhonePlaybook(),
        gate = gate ?? hybridRouter.gate,
        brainContext = brainContext ?? const JarvisBrainContext(),
        interceptor = interceptor ?? LiveCommandInterceptor();

  /// Immediately mutes and flushes the current Gemini Live audio turn for the kill switch.
  void interruptCurrentTurn() {
    _suppressCurrentGeminiTurn = true;
    selfHealer?.requestAbort();
    phoneBrain.requestAbortToggle();
    unawaited(_resetPlaybackBuffer());
    if (_running) {
      _setState(GeminiLiveState.listening, 'Live Voice listening...');
    }
  }

  GeminiLiveState get state => _state;
  bool get isRunning => _running;
  String get statusLabel => _statusLabel;
  String get lastInputTranscript => _lastInputTranscript;
  String get lastOutputTranscript => _lastOutputTranscript;

  /// Builds the exact BidiGenerateContent setup payload with saved memory + recent turns injected.
  /// Omits thinkingConfig so default/MINIMAL thinking fires synchronous toolCall reliably.
  Map<String, dynamic> buildSetupPayload({String? systemInstruction}) {
    final resolvedInstruction = (systemInstruction != null && systemInstruction.trim().isNotEmpty)
        ? systemInstruction.trim()
        : baseSystemInstructionText;

    return <String, dynamic>{
      'setup': <String, dynamic>{
        'model': model,
        'generationConfig': <String, dynamic>{
          'responseModalities': const <String>['AUDIO'],
          'speechConfig': <String, dynamic>{
            'voiceConfig': <String, dynamic>{
              'prebuiltVoiceConfig': <String, dynamic>{
                'voiceName': voiceName,
              },
            },
          },
        },
        'systemInstruction': <String, dynamic>{
          'parts': <Map<String, String>>[
            <String, String>{'text': resolvedInstruction},
          ],
        },
        'tools': <Map<String, dynamic>>[
          <String, dynamic>{
            'functionDeclarations': <Map<String, dynamic>>[
              <String, dynamic>{
                'name': openAnyAppToolName,
                'description':
                    'Dynamically finds and launches ANY installed Android app using PackageManager '
                    'exact, partial, and fuzzy token matching (handles voice typos like "what\\'s app" -> "WhatsApp").',
                'parameters': <String, dynamic>{
                  'type': 'OBJECT',
                  'properties': <String, dynamic>{
                    'app_name': <String, dynamic>{
                      'type': 'STRING',
                      'description': "Spoken app name or partial package name, e.g. 'Instagram', 'WhatsApp', 'Spotify'.",
                    },
                  },
                  'required': const <String>['app_name'],
                },
              },
              <String, dynamic>{
                'name': openAnySettingToolName,
                'description':
                    'Directly opens ANY Android system settings screen (Wi-Fi, Internet Panel, Bluetooth, '
                    'Hotspot, Mobile Data, Airplane Mode, Display/Dark Mode, Sound, Do Not Disturb, Battery Saver, '
                    'Storage, Apps, Privacy/Permissions, Accessibility, Location, Security, Date & Time, Language, '
                    'Developer Options, Notifications, About Phone, or general Settings) with OEM intent fallback.',
                'parameters': <String, dynamic>{
                  'type': 'OBJECT',
                  'properties': <String, dynamic>{
                    'setting_name': <String, dynamic>{
                      'type': 'STRING',
                      'description': "Setting to open, e.g. 'dark mode', 'hotspot', 'battery saver', 'developer options'.",
                    },
                  },
                  'required': const <String>['setting_name'],
                },
              },
              <String, dynamic>{
                'name': executePhoneCommandToolName,
                'description':
                    'Executes a local Android device task, app launch, system control, '
                    'time/battery query, or Accessibility UI action.',
                'parameters': <String, dynamic>{
                  'type': 'OBJECT',
                  'properties': <String, dynamic>{
                    'command': <String, dynamic>{
                      'type': 'STRING',
                      'description':
                          "Exact command to run, e.g. 'open instagram', "
                          "'turn on flashlight', 'battery level', 'what time is it'.",
                    },
                  },
                  'required': const <String>['command'],
                },
              },
              <String, dynamic>{
                'name': saveMemoryToolName,
                'description':
                    'Saves a durable personal fact, user preference, name, or note into '
                    'local SQLite user_memory for recall across future sessions and offline mode.',
                'parameters': <String, dynamic>{
                  'type': 'OBJECT',
                  'properties': <String, dynamic>{
                    'key_topic': <String, dynamic>{
                      'type': 'STRING',
                      'description':
                          "Short normalized topic key, e.g. 'user name', 'favorite coffee', 'birthday'.",
                    },
                    'fact': <String, dynamic>{
                      'type': 'STRING',
                      'description': 'The exact fact to remember clearly.',
                    },
                  },
                  'required': const <String>['key_topic', 'fact'],
                },
              },
              <String, dynamic>{
                'name': recallMemoryToolName,
                'description':
                    'Searches saved local SQLite user_memory facts about a topic, preference, '
                    'person, or past detail.',
                'parameters': <String, dynamic>{
                  'type': 'OBJECT',
                  'properties': <String, dynamic>{
                    'query': <String, dynamic>{
                      'type': 'STRING',
                      'description':
                          "Topic or keywords to look up, e.g. 'birthday', 'favorite app', 'wifi'.",
                    },
                  },
                  'required': const <String>['query'],
                },
              },
              <String, dynamic>{
                'name': inspectScreenToolName,
                'description':
                    'Reads the active Android window via AccessibilityService and returns a compact '
                    'JSON array (max 60 visible nodes) with text, desc, id, clickable, editable, '
                    'scrollable, and pkg so you can see the phone screen before acting.',
                'parameters': <String, dynamic>{
                  'type': 'OBJECT',
                  'properties': const <String, dynamic>{},
                },
              },
              <String, dynamic>{
                'name': runPhoneActionToolName,
                'description':
                    'Executes one atomic Android phone action and returns the result plus a '
                    'refreshed short screen summary. Prefer open_setting for system settings.',
                'parameters': <String, dynamic>{
                  'type': 'OBJECT',
                  'properties': <String, dynamic>{
                    'action': <String, dynamic>{
                      'type': 'STRING',
                      'description':
                          "One of: 'open_app', 'open_setting', 'tap_text', 'type_text', 'scroll', 'global'.",
                    },
                    'target': <String, dynamic>{
                      'type': 'STRING',
                      'description':
                          "Action argument, e.g. 'wifi', 'instagram', 'down', 'back', 'Send', or text to type.",
                    },
                  },
                  'required': const <String>['action', 'target'],
                },
              },
              <String, dynamic>{
                'name': learnPhoneSkillToolName,
                'description':
                    'Saves a newly discovered multi-step Android UI workflow into SQLite phone_skills '
                    'so future runs work offline with zero API calls.',
                'parameters': <String, dynamic>{
                  'type': 'OBJECT',
                  'properties': <String, dynamic>{
                    'intent_key': <String, dynamic>{
                      'type': 'STRING',
                      'description': "Short snake_case skill key, e.g. 'enable_dark_mode'.",
                    },
                    'description': <String, dynamic>{
                      'type': 'STRING',
                      'description': 'Plain-English description of what the skill accomplishes.',
                    },
                    'steps_json': <String, dynamic>{
                      'type': 'STRING',
                      'description':
                          'JSON array of step objects, e.g. [{"action":"open_setting","target":"display"},{"action":"tap_text","target":"Dark theme"}].',
                    },
                  },
                  'required': const <String>['intent_key', 'description', 'steps_json'],
                },
              },
              <String, dynamic>{
                'name': tapPointToolName,
                'description':
                    'Taps normalized Android screen coordinates (x_norm, y_norm from 0.0 to 1.0) using '
                    'AccessibilityService.dispatchGesture() during live Skydive screen control.',
                'parameters': <String, dynamic>{
                  'type': 'OBJECT',
                  'properties': <String, dynamic>{
                    'x_norm': <String, dynamic>{
                      'type': 'NUMBER',
                      'description': 'Horizontal normalized coordinate from 0.0 (left) to 1.0 (right).',
                    },
                    'y_norm': <String, dynamic>{
                      'type': 'NUMBER',
                      'description': 'Vertical normalized coordinate from 0.0 (top) to 1.0 (bottom).',
                    },
                  },
                  'required': const <String>['x_norm', 'y_norm'],
                },
              },
              <String, dynamic>{
                'name': typeTextToolName,
                'description': 'Types text directly into the currently focused Android input field.',
                'parameters': <String, dynamic>{
                  'type': 'OBJECT',
                  'properties': <String, dynamic>{
                    'text': <String, dynamic>{
                      'type': 'STRING',
                      'description': 'Text to insert into the active editable field.',
                    },
                  },
                  'required': const <String>['text'],
                },
              },
              <String, dynamic>{
                'name': scrollScreenToolName,
                'description': 'Performs a smooth swipe on the current screen.',
                'parameters': <String, dynamic>{
                  'type': 'OBJECT',
                  'properties': <String, dynamic>{
                    'direction': <String, dynamic>{
                      'type': 'STRING',
                      'description': "Swipe direction: 'up', 'down', 'left', or 'right'.",
                    },
                  },
                  'required': const <String>['direction'],
                },
              },
              <String, dynamic>{
                'name': highlightElementToolName,
                'description':
                    'Draws a glowing touch-pass-through circle and text label on top of the screen '
                    'without clicking, to visually guide or teach the user where to tap.',
                'parameters': <String, dynamic>{
                  'type': 'OBJECT',
                  'properties': <String, dynamic>{
                    'x_norm': <String, dynamic>{
                      'type': 'NUMBER',
                      'description': 'Horizontal center coordinate from 0.0 to 1.0.',
                    },
                    'y_norm': <String, dynamic>{
                      'type': 'NUMBER',
                      'description': 'Vertical center coordinate from 0.0 to 1.0.',
                    },
                    'label': <String, dynamic>{
                      'type': 'STRING',
                      'description': "Short visual hint label, e.g. 'Tap Reply here'.",
                    },
                  },
                  'required': const <String>['x_norm', 'y_norm', 'label'],
                },
              },
              <String, dynamic>{
                'name': clearAnnotationsToolName,
                'description': 'Clears any highlights or labels currently drawn on the Skydive annotation overlay.',
                'parameters': <String, dynamic>{
                  'type': 'OBJECT',
                  'properties': const <String, dynamic>{},
                },
              },
            ],
          },
        ],
        'inputAudioTranscription': const <String, dynamic>{},
        'outputAudioTranscription': const <String, dynamic>{},
      },
    };
  }

  Future<bool> toggle() async {
    if (_running) {
      await stop();
      return false;
    }
    return start();
  }

  Future<bool> start() async {
    if (_running || _disposed) return _running;

    final apiKey = apiKeyProvider().trim();
    if (apiKey.isEmpty) {
      debugPrint('GEMINI_KEY_MISSING: Gemini Live requires a GEMINI_API_KEY.');
      _setState(GeminiLiveState.idle, 'No API key — using offline voice');
      onFallbackToOffline?.call();
      return false;
    }

    final hasMicPermission = await _recorder.hasPermission();
    if (!hasMicPermission) {
      debugPrint('LIVE_ERR: microphone_permission_denied');
      _setState(GeminiLiveState.error, 'Microphone permission denied');
      onFallbackToOffline?.call();
      return false;
    }

    _stopping = false;
    _lastInputTranscript = '';
    _lastOutputTranscript = '';
    _setState(GeminiLiveState.connecting, 'Connecting Live Voice...');

    try {
      await _ensurePcmOutputReady();

      final uri = Uri(
        scheme: 'wss',
        host: _liveEndpointHost,
        path: _liveEndpointPath,
      );

      final socket = await WebSocket.connect(
        uri.toString(),
        headers: <String, dynamic>{
          'x-goog-api-key': apiKey,
        },
      ).timeout(const Duration(seconds: 12));

      if (_stopping || _disposed) {
        await socket.close();
        return false;
      }

      _socket = socket;
      _running = true;
      _setupComplete = false;
      _toolCalledThisTurn = false;
      _setupCompleter = Completer<void>();

      _socketSub = socket.listen(
        _handleSocketFrame,
        onError: (Object err) {
          debugPrint('LIVE_ERR: socket_error=\$err');
          unawaited(_handleUnexpectedDisconnect('Live error — offline fallback'));
        },
        onDone: () {
          if (!_stopping) {
            unawaited(_handleUnexpectedDisconnect('Live closed — offline fallback'));
          }
        },
        cancelOnError: false,
      );

      final memoryPrompt = await brainContext.buildSystemPrompt(
        baseInstruction: baseSystemInstructionText,
      );
      final playbookSummary = await phonePlaybook.buildPlaybookSummary(limit: 16);
      final enrichedInstruction = playbookSummary.isEmpty
          ? memoryPrompt
          : '\$memoryPrompt\\n\\n\$playbookSummary';
      _sendJson(buildSetupPayload(systemInstruction: enrichedInstruction));
      debugPrint('LIVE_SETUP_SENT: model=\$model tools=13');
      await _setupCompleter!.future.timeout(const Duration(seconds: 10));

      if (!_running || !_setupComplete || _stopping || _disposed) return false;

      await _startMicStream();
      _setState(GeminiLiveState.listening, 'Live Voice listening...');
      return true;
    } catch (err) {
      debugPrint('LIVE_ERR: start_failed=\$err');
      await stop(notifyOfflineFallback: true, label: 'Offline — using local voice');
      return false;
    }
  }

  Future<void> _ensurePcmOutputReady() async {
    if (_pcmInitialized) return;
    await FlutterPcmSound.setup(
      sampleRate: outputSampleRateHz,
      channelCount: 1,
    );
    await FlutterPcmSound.setFeedThreshold(2400);
    _pcmInitialized = true;
  }

  Future<void> _startMicStream() async {
    await _micSub?.cancel();
    _micSub = null;

    final stream = await _recorder.startStream(
      const RecordConfig(
        encoder: AudioEncoder.pcm16bits,
        sampleRate: inputSampleRateHz,
        numChannels: 1,
        androidConfig: AndroidRecordConfig(
          audioSource: AndroidAudioSource.voiceCommunication,
        ),
      ),
    );

    _micSub = stream.listen(
      (Uint8List pcmBytes) {
        if (!_running || !_setupComplete || _stopping || pcmBytes.isEmpty) return;
        _sendJson(<String, dynamic>{
          'realtimeInput': <String, dynamic>{
            'audio': <String, dynamic>{
              'mimeType': 'audio/pcm;rate=16000',
              'data': base64Encode(pcmBytes),
            },
          },
        });
      },
      onError: (Object err) {
        debugPrint('LIVE_ERR: mic_stream_error=\$err');
      },
    );
  }

  void _handleSocketFrame(dynamic rawFrame) {
    if (!_running || _stopping || _disposed) return;

    String textPayload;
    if (rawFrame is String) {
      textPayload = rawFrame;
    } else if (rawFrame is List<int>) {
      textPayload = utf8.decode(rawFrame, allowMalformed: true);
    } else {
      return;
    }

    Map<String, dynamic> message;
    try {
      final decoded = json.decode(textPayload);
      if (decoded is! Map<String, dynamic>) return;
      message = decoded;
    } catch (err) {
      debugPrint('LIVE_ERR: invalid_json=\$err');
      return;
    }

    if (message.containsKey('setupComplete')) {
      _setupComplete = true;
      debugPrint('LIVE_SETUP_COMPLETE: model=\$model tool=\$openAnyAppToolName');
      final completer = _setupCompleter;
      if (completer != null && !completer.isCompleted) {
        completer.complete();
      }
      return;
    }

    final toolCall = message['toolCall'];
    if (toolCall is Map<String, dynamic>) {
      final functionCalls = toolCall['functionCalls'];
      if (functionCalls is List<dynamic> && functionCalls.isNotEmpty) {
        _toolCalledThisTurn = true;
        // Dispatch asynchronously so 16 kHz mic capture & 24 kHz audio playback never stall.
        unawaited(_handleFunctionCalls(functionCalls));
      }
    }

    final serverContent = message['serverContent'];
    if (serverContent is Map<String, dynamic>) {
      _handleServerContent(serverContent);
    }
  }

  Future<void> _handleFunctionCalls(List<dynamic> calls) async {
    final responses = <Map<String, dynamic>>[];

    for (final rawCall in calls) {
      if (rawCall is! Map<String, dynamic>) continue;
      final callId = (rawCall['id'] ?? '').toString();
      final callName = (rawCall['name'] ?? '').toString();
      final args = rawCall['args'] is Map<String, dynamic>
          ? rawCall['args'] as Map<String, dynamic>
          : const <String, dynamic>{};

      _activeToolCalls++;
      debugPrint('LIVE_TOOL_CALL: \$callName \${json.encode(args)}');
      String resultText;
      try {
        if (callName == openAnyAppToolName) {
          final appName = (args['app_name'] ?? '').toString().trim();
          final healer = selfHealer;
          resultText = appName.isEmpty
              ? 'No app_name was provided.'
              : (healer != null
                  ? (await healer.healOpenApp(appName)).output
                  : await phoneBrain.openAnyApp(appName));
        } else if (callName == openAnySettingToolName) {
          final settingName = (args['setting_name'] ?? '').toString().trim();
          final healer = selfHealer;
          resultText = settingName.isEmpty
              ? 'No setting_name was provided.'
              : (healer != null
                  ? (await healer.healOpenSetting(settingName)).output
                  : await phoneBrain.openAnySetting(settingName));
        } else if (callName == executePhoneCommandToolName) {
          final cmd = (args['command'] ?? '').toString().trim();
          if (cmd.isEmpty) {
            resultText = 'No phone command was provided.';
          } else {
            final healer = selfHealer;
            if (healer != null) {
              StepRouteOutput? lastOut;
              final healed = await healer.healRouteExecution(
                command: cmd,
                execute: () async {
                  lastOut = await hybridRouter.route(cmd);
                  return lastOut!.spokenResponse.trim();
                },
                shouldSkipRetry: () => lastOut?.tier == 'healed',
              );
              resultText = healed.spokenMessage.trim().isNotEmpty
                  ? healed.spokenMessage.trim()
                  : 'Command executed.';
              if (lastOut?.pausedForConfirmation == true) {
                debugPrint('LIVE_TOOL_GATE: awaiting_confirmation cmd="\$cmd"');
              }
            } else {
              final routeOutput = await hybridRouter.route(cmd);
              resultText = routeOutput.spokenResponse.trim().isNotEmpty
                  ? routeOutput.spokenResponse.trim()
                  : 'Command executed.';
              if (routeOutput.pausedForConfirmation) {
                debugPrint('LIVE_TOOL_GATE: awaiting_confirmation cmd="\$cmd"');
              }
            }
          }
        } else if (callName == saveMemoryToolName) {
          final keyTopic = (args['key_topic'] ?? '').toString().trim();
          final fact = (args['fact'] ?? '').toString().trim();
          if (keyTopic.isEmpty || fact.isEmpty) {
            resultText = 'Both key_topic and fact are required to save memory.';
          } else {
            await JarvisDatabase.saveMemory(keyTopic, fact);
            resultText = 'Saved memory for "\$keyTopic": \$fact';
          }
        } else if (callName == recallMemoryToolName) {
          final query = (args['query'] ?? '').toString().trim();
          final rows = await JarvisDatabase.searchMemories(query, limit: 6);
          if (rows.isEmpty) {
            resultText = query.isEmpty
                ? 'No personal memories are saved yet.'
                : 'No saved memory matched "\$query".';
          } else {
            resultText = rows
                .map((r) => '\${r['key_topic']}: \${r['fact']}')
                .join('; ');
          }
        } else if (callName == inspectScreenToolName) {
          resultText = await phoneBrain.getScreenSnapshot();
        } else if (callName == runPhoneActionToolName) {
          final action = (args['action'] ?? '').toString().trim().toLowerCase();
          final target = (args['target'] ?? '').toString().trim();
          resultText = await _runAtomicPhoneAction(action, target);
        } else if (callName == learnPhoneSkillToolName) {
          final intentKey = (args['intent_key'] ?? '').toString().trim();
          final description = (args['description'] ?? '').toString().trim();
          final stepsJson = (args['steps_json'] ?? '').toString().trim();
          await phonePlaybook.saveLearnedSkill(
            intentKey: intentKey,
            description: description,
            stepsJson: stepsJson,
          );
          resultText = 'Saved phone skill "\$intentKey" to offline SQLite playbook.';
        } else if (callName == tapPointToolName) {
          final xNorm = (args['x_norm'] as num?)?.toDouble() ?? -1.0;
          final yNorm = (args['y_norm'] as num?)?.toDouble() ?? -1.0;
          if (xNorm < 0.0 || xNorm > 1.0 || yNorm < 0.0 || yNorm > 1.0) {
            resultText = 'Coordinates x_norm and y_norm must be between 0.0 and 1.0.';
          } else {
            onSkydiveCaption?.call('Tapping screen...');
            final ok = await phoneBrain.tapPoint(xNorm, yNorm);
            resultText = ok
                ? 'Tapped normalized point (\$xNorm, \$yNorm).'
                : 'Could not tap normalized point (\$xNorm, \$yNorm). Ensure Accessibility Control is enabled.';
          }
        } else if (callName == typeTextToolName) {
          final text = (args['text'] ?? '').toString();
          onSkydiveCaption?.call('Typing text...');
          final healer = selfHealer;
          if (healer != null) {
            resultText = (await healer.healTypeText(text)).spokenMessage;
          } else {
            final ok = await phoneBrain.typeText(text);
            resultText = ok ? 'Typed "\$text".' : 'No editable input field focused.';
          }
        } else if (callName == scrollScreenToolName) {
          final direction = (args['direction'] ?? 'down').toString().trim().toLowerCase();
          onSkydiveCaption?.call('Scrolling \$direction...');
          final ok = await phoneBrain.scroll(direction);
          resultText = ok
              ? 'Scrolled \$direction.'
              : 'Could not scroll \$direction. Ensure Accessibility Control is enabled.';
        } else if (callName == highlightElementToolName) {
          final xNorm = (args['x_norm'] as num?)?.toDouble() ?? 0.5;
          final yNorm = (args['y_norm'] as num?)?.toDouble() ?? 0.5;
          final label = (args['label'] ?? '').toString().trim();
          onSkydiveCaption?.call(label.isNotEmpty ? 'Look at: \$label' : 'Highlighting item...');
          final ok = onHighlightElement != null
              ? await onHighlightElement!(xNorm.clamp(0.0, 1.0), yNorm.clamp(0.0, 1.0), label)
              : false;
          resultText = ok
              ? 'Highlighted (\$xNorm, \$yNorm) with label "\$label".'
              : 'Skydive annotation overlay is not active.';
        } else if (callName == clearAnnotationsToolName) {
          onSkydiveCaption?.call('Watching screen...');
          if (onClearAnnotations != null) {
            await onClearAnnotations!();
            resultText = 'Cleared screen annotations.';
          } else {
            resultText = 'No active overlay to clear.';
          }
        } else {
          resultText = 'Unsupported tool: \$callName';
          debugPrint('LIVE_TOOL_ERR: \$resultText');
        }
        debugPrint('LIVE_TOOL_RESULT: \$resultText');
      } catch (err) {
        resultText = 'Tool "\$callName" failed: \$err';
        debugPrint('LIVE_TOOL_ERR: "\$resultText"');
      } finally {
        _activeToolCalls = (_activeToolCalls - 1).clamp(0, 99);
      }

      responses.add(<String, dynamic>{
        'id': callId,
        'name': callName,
        'response': <String, dynamic>{'result': resultText},
      });
    }

    if (responses.isEmpty || !_running || _stopping || _disposed) return;

    _sendJson(<String, dynamic>{
      'toolResponse': <String, dynamic>{
        'functionResponses': responses,
      },
    });
  }

  void _handleServerContent(Map<String, dynamic> serverContent) {
    final inputTx = serverContent['inputTranscription'];
    if (inputTx is Map<String, dynamic>) {
      final text = (inputTx['text'] ?? '').toString().trim();
      if (text.isNotEmpty) {
        _lastInputTranscript = text;
        _pendingUserTurn = _pendingUserTurn.isEmpty ? text : '\$_pendingUserTurn \$text';
        final lower = text.toLowerCase();
        if (RegExp(r'\\b(stop|cancel|abort)\\b').hasMatch(lower)) {
          phoneBrain.requestAbortToggle();
          onStopRequested?.call();
        }
        interceptor.pushChunk(
          text,
          onCommandSettled: _handleInterceptedLocalCommand,
        );
        notifyListeners();
      }
    }

    final outputTx = serverContent['outputTranscription'];
    if (outputTx is Map<String, dynamic>) {
      final text = (outputTx['text'] ?? '').toString().trim();
      if (text.isNotEmpty && !_suppressCurrentGeminiTurn) {
        _lastOutputTranscript = text;
        _pendingAssistantTurn =
            _pendingAssistantTurn.isEmpty ? text : '\$_pendingAssistantTurn \$text';
        onSkydiveCaption?.call(text);
        notifyListeners();
      }
    }

    if (serverContent['interrupted'] == true) {
      unawaited(_resetPlaybackBuffer());
      if (_state == GeminiLiveState.speaking) {
        _setState(GeminiLiveState.listening, 'Live Voice listening...');
      }
    }

    final modelTurn = serverContent['modelTurn'];
    if (modelTurn is Map<String, dynamic> && !_suppressCurrentGeminiTurn) {
      final parts = modelTurn['parts'];
      if (parts is List<dynamic>) {
        for (final part in parts) {
          if (part is! Map<String, dynamic>) continue;
          final inlineData = part['inlineData'];
          if (inlineData is Map<String, dynamic>) {
            final base64Audio = inlineData['data'];
            if (base64Audio is String && base64Audio.isNotEmpty) {
              _feedPcm24kBase64(base64Audio);
            }
          }
        }
      }
    }

    if (serverContent['turnComplete'] == true) {
      final completedUserMsg = _pendingUserTurn;
      interceptor.flushOnTurnComplete(
        onCommandSettled: _handleInterceptedLocalCommand,
      );
      final missedTool = !_toolCalledThisTurn &&
          !_localCommandDispatchedThisTurn &&
          completedUserMsg.isNotEmpty &&
          _looksLikeUnambiguousPhoneCommand(completedUserMsg);
      _toolCalledThisTurn = false;
      _localCommandDispatchedThisTurn = false;
      _suppressCurrentGeminiTurn = false;

      if (completedUserMsg.isNotEmpty) {
        _pendingUserTurn = '';
        unawaited(JarvisDatabase.logTurn('user', completedUserMsg));
      }
      if (missedTool) {
        debugPrint('LIVE_TOOL_MISSED: "\$completedUserMsg" — running local safety net');
        unawaited(_handleInterceptedLocalCommand(completedUserMsg));
      }
      if (_pendingAssistantTurn.isNotEmpty) {
        final assistantMsg = _pendingAssistantTurn;
        _pendingAssistantTurn = '';
        unawaited(JarvisDatabase.logTurn('assistant', assistantMsg));
      }
      if (_activeToolCalls == 0) {
        _setState(GeminiLiveState.listening, 'Live Voice listening...');
      }
    }
  }

  /// Dual-System local intercept: mutes/flushes Gemini's current 24 kHz turn immediately,
  /// executes the command locally, speaks via sherpa_onnx TTS, and syncs context over the
  /// same open WebSocket without disconnecting or changing the live UI state.
  Future<void> _handleInterceptedLocalCommand(String transcript) async {
    final cleaned = transcript.trim();
    if (cleaned.isEmpty || _localCommandDispatchedThisTurn) return;
    _localCommandDispatchedThisTurn = true;
    _suppressCurrentGeminiTurn = true;

    debugPrint('DUAL_ROUTE: LOCAL_INTERCEPT -> "\$cleaned"');
    unawaited(_resetPlaybackBuffer());
    _setState(GeminiLiveState.listening, 'Live Voice listening...');

    String spoken = 'Done.';
    try {
      final healer = selfHealer;
      if (healer != null) {
        StepRouteOutput? lastOut;
        final healed = await healer.healRouteExecution(
          command: cleaned,
          execute: () async {
            lastOut = await hybridRouter.route(cleaned);
            return lastOut!.spokenResponse.trim();
          },
          shouldSkipRetry: () => lastOut?.tier == 'healed',
        );
        if (healed.spokenMessage.trim().isNotEmpty) {
          spoken = healed.spokenMessage.trim();
        }
      } else {
        final routeOutput = await hybridRouter.route(cleaned);
        if (routeOutput.spokenResponse.trim().isNotEmpty) {
          spoken = routeOutput.spokenResponse.trim();
        }
      }
    } catch (err) {
      spoken = 'Could not execute that command.';
      debugPrint('LIVE_ERR: local_intercept_failed=\$err');
    }

    if (onLocalSpeak != null && spoken.isNotEmpty) {
      unawaited(onLocalSpeak!(spoken));
    }

    // Keep Gemini Live aware of the completed action on the same open socket.
    _sendJson(<String, dynamic>{
      'clientContent': <String, dynamic>{
        'turns': <Map<String, dynamic>>[
          <String, dynamic>{
            'role': 'user',
            'parts': <Map<String, String>>[
              <String, String>{
                'text':
                    '[System context: Local Android engine already handled "\$cleaned" with result "\$spoken". Do not say you cannot access the device; wait silently for the next user turn.]',
              },
            ],
          },
        ],
        'turnComplete': false,
      },
    });
    unawaited(JarvisDatabase.logTurn('assistant', spoken));
  }

  bool _looksLikeUnambiguousPhoneCommand(String raw) {
    return interceptor.isCommand(raw);
  }

  void _feedPcm24kBase64(String base64Audio) {
    if (!_pcmInitialized || _stopping || _disposed || _suppressCurrentGeminiTurn) return;
    try {
      final rawBytes = base64Decode(base64Audio);
      final evenLen = rawBytes.length - (rawBytes.length % 2);
      if (evenLen <= 0) return;
      final byteData = ByteData.sublistView(rawBytes, 0, evenLen);
      final samples = Int16List(evenLen ~/ 2);
      for (var i = 0; i < samples.length; i++) {
        samples[i] = byteData.getInt16(i * 2, Endian.little);
      }
      if (_state != GeminiLiveState.speaking) {
        _setState(GeminiLiveState.speaking, 'JARVIS speaking...');
      }
      unawaited(FlutterPcmSound.feed(PcmArrayInt16.fromList(samples)));
    } catch (err) {
      debugPrint('LIVE_ERR: audio_decode_failed=\$err');
    }
  }

  Future<void> _resetPlaybackBuffer() async {
    if (!_pcmInitialized) return;
    try {
      await FlutterPcmSound.release();
      _pcmInitialized = false;
      await _ensurePcmOutputReady();
    } catch (err) {
      debugPrint('LIVE_ERR: audio_reset_failed=\$err');
    }
  }

  /// Streams an in-memory JPEG screen frame at 1-2 FPS over realtimeInput.mediaChunks.
  void sendScreenFrameBase64(String base64Jpeg) {
    final clean = base64Jpeg.trim();
    if (clean.isEmpty || !_running || !_setupComplete || _stopping || _disposed) return;
    _screenFramesSent++;
    if (_screenFramesSent == 1 || _screenFramesSent % 10 == 0) {
      debugPrint('SKYDIVE_FRAME_SENT: count=\$_screenFramesSent bytes=\${clean.length}');
    }
    _sendJson(<String, dynamic>{
      'realtimeInput': <String, dynamic>{
        'mediaChunks': <Map<String, String>>[
          <String, String>{
            'mimeType': 'image/jpeg',
            'data': clean,
          },
        ],
      },
    });
  }

  /// Sends a typed command/prompt into the active Gemini Live session after setupComplete.
  void sendText(String rawText) {
    final text = rawText.trim();
    if (text.isEmpty || !_running || !_setupComplete || _stopping) return;
    _sendJson(<String, dynamic>{
      'realtimeInput': <String, dynamic>{
        'text': text,
      },
    });
  }

  void _sendJson(Map<String, dynamic> payload) {
    final socket = _socket;
    if (socket == null || socket.readyState != WebSocket.open) return;
    try {
      socket.add(json.encode(payload));
    } catch (err) {
      debugPrint('LIVE_ERR: socket_send_failed=\$err');
    }
  }

  Future<void> _handleUnexpectedDisconnect(String label) async {
    if (_stopping || _disposed) return;
    debugPrint('LIVE_FALLBACK_OFFLINE: \$label');
    await stop(notifyOfflineFallback: true, label: label);
  }

  Future<void> stop({
    bool notifyOfflineFallback = false,
    String label = 'Offline voice ready',
  }) async {
    if (_stopping) return;
    _stopping = true;
    _running = false;
    _setupComplete = false;
    _toolCalledThisTurn = false;
    _localCommandDispatchedThisTurn = false;
    _suppressCurrentGeminiTurn = false;
    _activeToolCalls = 0;
    interceptor.resetTurn();

    final pendingSetup = _setupCompleter;
    _setupCompleter = null;
    if (pendingSetup != null && !pendingSetup.isCompleted) {
      pendingSetup.completeError(StateError('Gemini Live session stopped.'));
    }

    await _micSub?.cancel();
    _micSub = null;
    try {
      await _recorder.stop();
    } catch (_) {
      // Recorder may already be idle
    }

    await _socketSub?.cancel();
    _socketSub = null;
    final socket = _socket;
    _socket = null;
    if (socket != null) {
      try {
        await socket.close();
      } catch (_) {
        // Ignore close errors during teardown
      }
    }

    if (_pcmInitialized) {
      try {
        await FlutterPcmSound.release();
      } catch (_) {
        // Ignore audio release errors during teardown
      }
      _pcmInitialized = false;
    }

    _stopping = false;
    if (!_disposed) {
      _setState(GeminiLiveState.idle, label);
      if (notifyOfflineFallback) {
        onFallbackToOffline?.call();
      }
    }
  }

  void _setState(GeminiLiveState next, String label) {
    if (_disposed) return;
    _state = next;
    _statusLabel = label;
    notifyListeners();
  }

  static bool _isDestructiveTarget(String action, String target) {
    final lower = target.toLowerCase();
    if (action == 'global' && (lower == 'lock' || lower == 'lock_screen')) {
      return true;
    }
    if (action == 'tap_text') {
      return RegExp(
        r'\\b(delete|remove|uninstall|factory\\s+reset|erase|wipe|pay|payment|purchase|buy\\s+now|transfer|send\\s+money|send)\\b',
      ).hasMatch(lower);
    }
    return false;
  }

  Future<String> _runAtomicPhoneAction(String action, String target) async {
    if (_isDestructiveTarget(action, target)) {
      final prompt = gate.requestConfirmation(
        actionLabel: '\$action "\$target"',
        onConfirmed: () async {
          final ok = await _dispatchAtomicAction(action, target);
          return ok ? 'Completed \$action "\$target".' : 'Could not complete \$action "\$target".';
        },
      );
      debugPrint('LIVE_TOOL_GATE: awaiting_confirmation action="\$action" target="\$target"');
      return prompt;
    }

    final ok = await _dispatchAtomicAction(action, target);
    debugPrint('PHONE_ACTION: action="\$action" target="\$target" ok=\$ok');
    await Future<void>.delayed(const Duration(milliseconds: 280));
    final snapshot = await phoneBrain.getScreenSnapshot();
    final summary = phoneBrain.summarizeScreenSnapshot(snapshot);
    return ok
        ? 'Action \$action("\$target") succeeded. Screen: \$summary'
        : 'Action \$action("\$target") failed. Screen: \$summary';
  }

  Future<bool> _dispatchAtomicAction(String action, String target) async {
    switch (action) {
      case 'open_app':
        return (await phoneBrain.openAnyApp(target)).startsWith('OPENED:');
      case 'open_setting':
        return (await phoneBrain.openAnySetting(target)).startsWith('OPENED:');
      case 'tap_text':
        return phoneBrain.tapText(target);
      case 'type_text':
        return phoneBrain.typeText(target);
      case 'scroll':
        return phoneBrain.scroll(target.isEmpty ? 'down' : target);
      case 'global':
        return phoneBrain.performGlobal(target);
      default:
        return false;
    }
  }

  @override
  void dispose() {
    _disposed = true;
    interceptor.dispose();
    unawaited(stop());
    _recorder.dispose();
    super.dispose();
  }
}`,
  },
  {
    id: 'p3-live-command-interceptor',
    path: 'lib/brain/live_command_interceptor.dart',
    phase: 3,
    language: 'dart',
    title: 'LiveCommandInterceptor',
    summary:
      'Dual-System silent interceptor that buffers Gemini Live inputTranscription chunks, detects local phone commands deterministically, and triggers local execution while keeping the Live WebSocket open.',
    content: `import 'dart:async';

typedef LocalCommandCallback = Future<void> Function(String transcript);

class LiveCommandInterceptor {
  final Duration debounceDuration;

  Timer? _debounceTimer;
  String _buffer = '';
  bool _dispatchedCurrentTurn = false;

  LiveCommandInterceptor({
    this.debounceDuration = const Duration(milliseconds: 480),
  });

  String get currentBuffer => _buffer;

  /// Appends an incoming inputTranscription chunk and schedules a debounce check.
  void pushChunk(
    String chunk, {
    required LocalCommandCallback onCommandSettled,
  }) {
    final cleaned = chunk.trim();
    if (cleaned.isEmpty || _dispatchedCurrentTurn) return;

    _buffer = _buffer.isEmpty ? cleaned : '\$_buffer \$cleaned';
    _debounceTimer?.cancel();
    _debounceTimer = Timer(debounceDuration, () {
      _evaluateAndDispatch(onCommandSettled);
    });
  }

  /// Flushes any remaining buffered transcript immediately on Gemini turnComplete.
  void flushOnTurnComplete({
    required LocalCommandCallback onCommandSettled,
  }) {
    _debounceTimer?.cancel();
    _debounceTimer = null;
    if (!_dispatchedCurrentTurn && _buffer.isNotEmpty) {
      _evaluateAndDispatch(onCommandSettled);
    }
    resetTurn();
  }

  void _evaluateAndDispatch(LocalCommandCallback onCommandSettled) {
    final candidate = _buffer.trim();
    if (candidate.isEmpty || _dispatchedCurrentTurn) return;
    if (!isCommand(candidate)) return;

    _dispatchedCurrentTurn = true;
    _debounceTimer?.cancel();
    _debounceTimer = null;
    unawaited(onCommandSettled(candidate));
  }

  /// Clears turn-scoped transcript state between user utterances.
  void resetTurn() {
    _debounceTimer?.cancel();
    _debounceTimer = null;
    _buffer = '';
    _dispatchedCurrentTurn = false;
  }

  /// Fast deterministic check separating local Android commands from live conversation.
  bool isCommand(String transcript) {
    final norm = transcript
        .trim()
        .toLowerCase()
        .replaceAll(RegExp(r"['’\`]+"), '')
        .replaceAll(RegExp(r'[.!?,;:]+'), ' ')
        .replaceAll(RegExp(r'\\s+'), ' ')
        .trim();
    if (norm.isEmpty) return false;

    // Never intercept informational questions so Gemini Live answers conversationally.
    final isInfoQuestion = RegExp(
      r'^(?:what is|whats a|who is|who invented|why is|why does|how does|how do|explain|define|tell me about)\\b',
    ).hasMatch(norm);
    if (isInfoQuestion &&
        !RegExp(r'\\b(time is it|current time|the date|todays date|date today|battery)\\b')
            .hasMatch(norm)) {
      return false;
    }

    // Skydive screen control & overlay customization
    if (RegExp(
      r'\\b(start skydive|skydive mode|watch my screen|share my screen|stop skydive|stop watching screen|stop watching|change overlay color|switch overlay color|next overlay color)\\b',
    ).hasMatch(norm)) {
      return true;
    }

    // Immediate abort kill switch
    if (norm == 'stop' || norm == 'cancel' || norm == 'abort' || norm == 'stop now') {
      return true;
    }

    // App launches: "open <app>", "launch <app>", "start <app>"
    if (RegExp(r'^(?:hey jarvis |jarvis |please )?(?:open|launch|start)\\s+[a-z0-9]').hasMatch(norm)) {
      return true;
    }

    // Settings & toggles
    if (RegExp(
      r'\\b(turn on|turn off|enable|disable|switch on|switch off)\\s+(?:the\\s+)?(flashlight|torch|light|wi[\\s-]?fi|bluetooth|hotspot|tethering|mobile data|cellular|airplane mode|flight mode|dark mode|dark theme|brightness|battery saver|power saver|location|do not disturb|dnd|vibration|sound|volume)\\b',
    ).hasMatch(norm)) {
      return true;
    }
    if (RegExp(r'\\bopen\\s+.+\\s+settings\\b').hasMatch(norm)) {
      return true;
    }
    if (RegExp(
      r'^(?:hey jarvis |jarvis )?(?:wi[\\s-]?fi|bluetooth|flashlight|hotspot|dark mode|airplane mode|brightness|volume up|volume down|mute|unmute|louder|quieter)(?:\\s+settings)?$',
    ).hasMatch(norm)) {
      return true;
    }

    // Device queries & global actions
    if (RegExp(
      r'\\b(battery level|battery percent|how much battery|battery status|take a screenshot|take screenshot|screenshot|lock screen|lock the phone|go home|go back|recent apps|recents|notifications|quick settings|enable accessibility|turn on accessibility|phone control settings|what time is it|current time|whats the date|todays date|what day is today|date today)\\b',
    ).hasMatch(norm)) {
      return true;
    }

    return false;
  }

  void dispose() {
    resetTurn();
  }
}`,
  },
  {
    id: 'p3-phone-playbook',
    path: 'lib/brain/phone_playbook.dart',
    phase: 3,
    language: 'dart',
    title: 'PhonePlaybook',
    summary:
      'Seeds SQLite phone_skills with built-in offline Android navigation recipes (direct Settings Intents + global actions + device controls + UI primitives) and persists newly learned multi-step workflows.',
    content: `import 'dart:convert';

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
    debugPrint('PLAYBOOK_SEEDED: count=\${builtInSkills.length}');
  }

  /// Maps natural user phrasing to a direct Android Settings Intent key.
  String? matchSettingKey(String rawNorm) {
    final norm = rawNorm.trim().toLowerCase().replaceAll(RegExp(r'\\s+'), ' ');
    if (norm.isEmpty) return null;
    if (RegExp(r'^(?:what|who|why|when|where|how|define|explain|tell me about)\\b')
        .hasMatch(norm)) {
      return null;
    }
    if (RegExp(r'\\b(wi[\\s-]?fi|wireless network)\\b').hasMatch(norm)) return 'wifi';
    if (RegExp(r'\\bbluetooth\\b').hasMatch(norm)) return 'bluetooth';
    if (RegExp(r'\\b(hotspot|tether|tethering)\\b').hasMatch(norm)) return 'hotspot';
    if (RegExp(r'\\b(mobile data|cellular|data roaming)\\b').hasMatch(norm)) return 'mobile_data';
    if (RegExp(r'\\b(airplane mode|flight mode)\\b').hasMatch(norm)) return 'airplane_mode';
    if (RegExp(r'\\b(display|brightness|dark mode|screen settings)\\b').hasMatch(norm)) {
      return 'display';
    }
    if (RegExp(r'\\b(battery settings|power saver|open battery)\\b').hasMatch(norm)) {
      return 'battery';
    }
    if (RegExp(r'\\b(sound settings|ring volume|vibration settings|open sound)\\b').hasMatch(norm)) {
      return 'sound';
    }
    if (RegExp(r'\\b(apps settings|app settings|installed apps|manage apps)\\b').hasMatch(norm)) {
      return 'apps';
    }
    if (RegExp(r'\\b(set (?:an )?alarm|open alarm|alarms)\\b').hasMatch(norm)) return 'alarm';
    if (RegExp(r'\\bopen settings\\b').hasMatch(norm)) return 'settings';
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
          buffer.write('- \$key (\$hits ok): \$desc');
        }
      }
      return buffer.toString();
    } catch (err) {
      debugPrint('PLAYBOOK_ERR: summary=\$err');
      return '';
    }
  }
}`,
  },
  {
    id: 'p3-brain-context',
    path: 'lib/brain/jarvis_brain_context.dart',
    phase: 3,
    language: 'dart',
    title: 'JarvisBrainContext',
    summary:
      'Shared 3-layer local brain context builder: injects SQLite user_memory and conversation_log into Gemini systemInstruction and parses remember/forget/recall intents 100% offline.',
    content: `import 'package:flutter/foundation.dart';

import 'jarvis_database.dart';

enum OfflineMemoryAction {
  remember,
  forget,
  recall,
}

class OfflineMemoryIntent {
  final OfflineMemoryAction action;
  final String topic;
  final String fact;

  const OfflineMemoryIntent({
    required this.action,
    required this.topic,
    this.fact = '',
  });
}

class JarvisBrainContext {
  static const String defaultBaseInstruction =
      'You are JARVIS, a calm, concise Android voice assistant with persistent '
      'local SQLite memory. Keep spoken replies short and natural without markdown '
      'symbols or bullet lists.';

  const JarvisBrainContext();

  /// Builds a grounded systemInstruction containing saved user_memory facts
  /// and the most recent conversation_log turns.
  Future<String> buildSystemPrompt({
    String baseInstruction = defaultBaseInstruction,
    int memoryLimit = 12,
    int turnLimit = 8,
  }) async {
    final buffer = StringBuffer(baseInstruction.trim());

    try {
      final memories = await JarvisDatabase.getAllUserMemories(limit: memoryLimit);
      if (memories.isNotEmpty) {
        buffer.writeln();
        buffer.writeln();
        buffer.writeln('Saved user memory (treat as ground truth across sessions):');
        for (final row in memories) {
          final topic = (row['key_topic'] ?? '').toString().trim();
          final fact = (row['fact'] ?? '').toString().trim();
          if (topic.isNotEmpty && fact.isNotEmpty) {
            buffer.writeln('- \$topic: \$fact');
          }
        }
      }
    } catch (err) {
      debugPrint('MEM_CTX_ERR: load_memories=\$err');
    }

    try {
      final turns = await JarvisDatabase.getRecentTurns(limit: turnLimit);
      if (turns.isNotEmpty) {
        buffer.writeln();
        buffer.writeln('Recent conversation context:');
        for (final row in turns) {
          final role = (row['role'] ?? 'user').toString() == 'assistant' ? 'JARVIS' : 'User';
          final message = (row['message'] ?? '').toString().trim();
          if (message.isNotEmpty) {
            buffer.writeln('\$role: \$message');
          }
        }
      }
    } catch (err) {
      debugPrint('MEM_CTX_ERR: load_turns=\$err');
    }

    return buffer.toString();
  }

  /// Lightweight 100% offline parser for remember, forget, and recall intents.
  OfflineMemoryIntent? parseOfflineIntent(String rawInput) {
    var cleaned = rawInput
        .trim()
        .replaceAll(RegExp(r'^(hey|hi|ok|okay)\\s+jarvis[,\\s]*', caseSensitive: false), '')
        .replaceAll(RegExp(r'^jarvis[,\\s]*', caseSensitive: false), '')
        .replaceAll(RegExp(r'^please\\s+', caseSensitive: false), '')
        .replaceAll(RegExp(r'[?!.]+$'), '')
        .replaceAll(RegExp(r'\\s+'), ' ')
        .trim();

    if (cleaned.isEmpty) return null;

    // Recall: "what do you remember about <topic>", "do you remember <topic>", "what do you remember"
    final recallMatch = RegExp(
      r'^(?:what do you remember(?: about)?|do you remember(?: anything about)?|what do you know about|recall(?: memory)?(?: about)?)\\s*(.*)$',
      caseSensitive: false,
    ).firstMatch(cleaned);
    if (recallMatch != null) {
      final topic = (recallMatch.group(1) ?? '').trim();
      return OfflineMemoryIntent(
        action: OfflineMemoryAction.recall,
        topic: topic,
      );
    }

    // Forget: "forget <topic>", "forget about <topic>", "delete memory <topic>"
    final forgetMatch = RegExp(
      r'^(?:forget(?: that| about)?|delete (?:the )?memory(?: about| for)?|stop remembering(?: about)?)\\s+(.+)$',
      caseSensitive: false,
    ).firstMatch(cleaned);
    if (forgetMatch != null) {
      final topic = (forgetMatch.group(1) ?? '').trim();
      if (topic.isNotEmpty) {
        return OfflineMemoryIntent(
          action: OfflineMemoryAction.forget,
          topic: topic,
        );
      }
    }

    // Remember: "remember that <fact>", "remember <topic> is <value>", "don't forget that <fact>"
    final rememberMatch = RegExp(
      r"^(?:remember(?: that)?|dont forget(?: that)?|don't forget(?: that)?|save to memory(?: that)?|keep in mind(?: that)?)\\s+(.+)$",
      caseSensitive: false,
    ).firstMatch(cleaned);
    if (rememberMatch != null) {
      final fact = (rememberMatch.group(1) ?? '').trim();
      if (fact.isNotEmpty) {
        return OfflineMemoryIntent(
          action: OfflineMemoryAction.remember,
          topic: deriveTopicKey(fact),
          fact: fact,
        );
      }
    }

    return null;
  }

  /// Derives a concise, stable key_topic from a natural memory sentence.
  String deriveTopicKey(String rawFact) {
    final lower = rawFact
        .toLowerCase()
        .replaceAll(RegExp(r"['’\`]+"), '')
        .replaceAll(RegExp(r'[^a-z0-9\\s]+'), ' ')
        .replaceAll(RegExp(r'\\s+'), ' ')
        .trim();

    final isMatch = RegExp(r'^(.+?)\\s+(?:is|are|was|equals)\\s+').firstMatch(lower);
    if (isMatch != null) {
      final left = (isMatch.group(1) ?? '').trim();
      if (left.isNotEmpty && left.length <= 48) {
        return left;
      }
    }

    const filler = <String>{
      'i', 'me', 'my', 'mine', 'we', 'our', 'that', 'this', 'the', 'a', 'an',
      'to', 'for', 'of', 'in', 'on', 'at', 'with', 'about', 'always', 'never',
    };
    final tokens = lower
        .split(' ')
        .where((w) => w.length > 1 && !filler.contains(w))
        .take(4)
        .toList();
    if (tokens.isNotEmpty) {
      return tokens.join(' ');
    }
    return lower.length <= 40 ? lower : lower.substring(0, 40).trim();
  }

  /// Handles remember/forget/recall intents 100% offline using SQLite user_memory.
  /// Returns null when the input is not a memory command.
  Future<String?> tryHandleOfflineMemory(String rawInput) async {
    final intent = parseOfflineIntent(rawInput);
    if (intent == null) return null;

    switch (intent.action) {
      case OfflineMemoryAction.remember:
        await JarvisDatabase.saveMemory(intent.topic, intent.fact);
        final reply = 'Got it. I will remember that \${intent.fact}.';
        await JarvisDatabase.logTurn('user', rawInput);
        await JarvisDatabase.logTurn('assistant', reply);
        return reply;

      case OfflineMemoryAction.forget:
        final deleted = await JarvisDatabase.deleteMemory(intent.topic);
        final reply = deleted > 0
            ? 'Done. I forgot \${intent.topic}.'
            : 'I did not find anything saved about \${intent.topic}.';
        await JarvisDatabase.logTurn('user', rawInput);
        await JarvisDatabase.logTurn('assistant', reply);
        return reply;

      case OfflineMemoryAction.recall:
        final rows = intent.topic.isEmpty
            ? await JarvisDatabase.getAllUserMemories(limit: 5)
            : await JarvisDatabase.searchMemories(intent.topic, limit: 5);
        String reply;
        if (rows.isEmpty) {
          reply = intent.topic.isEmpty
              ? 'I do not have any saved personal memories yet.'
              : 'I do not remember anything saved about \${intent.topic} yet.';
        } else {
          final facts = rows
              .map((r) => (r['fact'] ?? '').toString().trim())
              .where((f) => f.isNotEmpty)
              .toList();
          reply = facts.length == 1
              ? 'I remember: \${facts.first}.'
              : 'Here is what I remember: \${facts.join('. ')}.';
        }
        await JarvisDatabase.logTurn('user', rawInput);
        await JarvisDatabase.logTurn('assistant', reply);
        return reply;
    }
  }
}`,
  },
];
