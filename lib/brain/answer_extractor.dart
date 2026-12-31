import 'package:flutter/foundation.dart';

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
        ? (baseContext.contains(trimmedBio) ? baseContext : '$baseContext Bio: $trimmedBio')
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
      return 'The current $roleText is $name (since ${sinceDate!.trim()}).';
    }
    if (roleText.isNotEmpty) {
      return 'The current $roleText is $name.';
    }
    return '$name.';
  }
}

class AnswerExtractor {
  const AnswerExtractor();

  static final RegExp _refreshPrefix = RegExp(
    r'^(?:refresh|update|recheck|re-check)\s+(.+)$',
    caseSensitive: false,
  );

  static final RegExp _incumbentTrigger = RegExp(
    r'\b(who\s+is|whos|who\s+are|current|incumbent|prime\s+minister|president|ceo|chief\s+executive|mayor|governor|chancellor|head\s+of\s+state|leader|chairperson|director|foreign\s+minister|home\s+minister|finance\s+minister)\b',
    caseSensitive: false,
  );

  static final RegExp _howToTrigger = RegExp(
    r'^(?:how\s+to|how\s+do\s+i|how\s+can\s+i|steps\s+to|guide\s+to)\b',
    caseSensitive: false,
  );

  static final RegExp _definitionTrigger = RegExp(
    r'^(?:what\s+is|whats|define|explain|meaning\s+of|what\s+does)\b',
    caseSensitive: false,
  );

  static final RegExp _definitionBoilerplate = RegExp(
    r'\b(is\s+the\s+head\s+of\s+government|is\s+the\s+head\s+of\s+state|is\s+an?\s+(?:office|position|role|title|political\s+office|highest-ranking)|refers\s+to|is\s+a\s+type\s+of|leads\s+the\s+council\s+of\s+ministers|holds\s+the\s+chief\s+executive\s+authority)\b',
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
    final clean = role.trim().replaceAll(RegExp(r'\s+'), ' ');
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
    final match = RegExp(r'^\+?(\d{4})-(\d{2})-(\d{2})').firstMatch(rawTime);
    if (match == null) return null;
    final year = match.group(1)!;
    final month = int.tryParse(match.group(2)!) ?? 0;
    final day = int.tryParse(match.group(3)!) ?? 0;
    if (month < 1 || month > 12 || day == 0) return year;
    return '$day ${_months[month - 1]} $year';
  }

  /// Returns the first clean sentence from a biography extract.
  String extractFirstSentence(String text) {
    final clean = text.replaceAll(RegExp(r'\s+'), ' ').trim();
    if (clean.isEmpty) return '';
    final match = RegExp(r'^(.{20,260}?[.!?])(?:\s+|$)').firstMatch(clean);
    if (match != null) return (match.group(1) ?? '').trim();
    return clean.length > 220 ? '${clean.substring(0, 217).trim()}...' : clean;
  }

  /// Detects "refresh <query>" / "update <query>" so volatile facts bypass SQLite cache.
  RefreshQuery stripRefreshPrefix(String normalizedQuery) {
    final clean = normalizedQuery.trim();
    final match = _refreshPrefix.firstMatch(clean);
    if (match != null) {
      final inner = match.group(1)!.trim();
      if (inner.isNotEmpty) {
        debugPrint('QA_CACHE_REFRESH: query="$inner"');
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
            RegExp(r'^(?:who\s+is|whos|who\s+was|tell\s+me\s+who\s+is)\s+(?:the\s+)?(?:current\s+)?', caseSensitive: false),
            '',
          )
          .trim();
      final queries = <String>[
        if (coreRole.isNotEmpty) '$coreRole incumbent officeholder',
        if (coreRole.isNotEmpty) 'current $coreRole assumed office',
        base,
        if (coreRole.isNotEmpty && coreRole != base) coreRole,
      ];
      return queries.toSet().toList();
    }

    if (intent == QuestionIntent.howTo) {
      return <String>[base, '$base steps'];
    }

    return <String>[base];
  }

  /// Infers the role label (e.g., "Prime Minister of Nepal") for natural phrasing.
  String inferRoleLabel(String query) {
    return query
        .trim()
        .replaceFirst(
          RegExp(r'^(?:who\s+is|whos|tell\s+me\s+who\s+is)\s+(?:the\s+)?(?:current\s+|incumbent\s+)?', caseSensitive: false),
          '',
        )
        .replaceFirst(RegExp(r'[?.!]+$'), '')
        .trim();
  }

  /// Extracts incumbent person name + optional appointment date from Wikipedia wikitext infobox.
  IncumbentExtraction? extractFromWikitextInfobox(String wikitext, {String? fallbackRole}) {
    if (wikitext.isEmpty) return null;

    final incumbentMatch = RegExp(
      r'^\s*\|\s*(?:incumbent|officeholder|leader_name1?|ceo|president|current_holder)\s*=\s*(.+)$',
      multiLine: true,
      caseSensitive: false,
    ).firstMatch(wikitext);

    if (incumbentMatch == null) return null;

    final rawName = _cleanWikitextValue(incumbentMatch.group(1) ?? '');
    if (!_looksLikePersonName(rawName)) return null;

    final sinceMatch = RegExp(
      r'^\s*\|\s*(?:incumbentsince|incumbent_since|since|term_start1?|assumed_office)\s*=\s*(.+)$',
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
    final clean = text.replaceAll(RegExp(r'\s+'), ' ').trim();
    if (clean.isEmpty) return null;

    const namePart = r"([A-Z][a-zA-Z.'-]+(?:\s+[A-Z][a-zA-Z.'-]+){1,4})";
    const datePart = r'([0-9]{1,2}\s+[A-Z][a-z]+\s+[0-9]{4}|[A-Z][a-z]+\s+[0-9]{1,2},?\s+[0-9]{4}|[0-9]{4})';

    final patterns = <RegExp>[
      RegExp('[Ii]ncumbent(?:\\s+is)?\\s+$namePart(?:,?\\s+(?:who\\s+)?(?:assumed\\s+office|since|serving\\s+since)\\s+(?:on\\s+)?$datePart)?', caseSensitive: true),
      RegExp('$namePart\\s+(?:assumed\\s+office|took\\s+office|has\\s+served\\s+as)\\s+(?:as\\s+)?(?:the\\s+)?(?:[^.,;]{2,60}?)?(?:on|since)\\s+$datePart', caseSensitive: true),
      RegExp('$namePart\\s+is\\s+(?:the\\s+)?(?:current|incumbent)\\s+([^.,;]{3,60})', caseSensitive: true),
      RegExp('[Aa]ppointed\\s+$namePart\\s+as\\s+(?:the\\s+)?([^.,;]{3,60})', caseSensitive: true),
      RegExp('$namePart\\s+assumed\\s+office', caseSensitive: true),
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
    final clean = text.replaceAll(RegExp(r'\s+'), ' ').trim();
    if (clean.isEmpty) return const <String>[];

    final numbered = RegExp(r'(?:^|\s)(?:\d+[.)])\s+([^.!?]+[.!?]?)')
        .allMatches(clean)
        .map((m) => (m.group(1) ?? '').trim())
        .where((s) => s.length >= 8)
        .take(6)
        .toList();
    if (numbered.length >= 2) return numbered;

    final sentences = clean
        .split(RegExp(r'(?<=[.!?])\s+'))
        .map((s) => s.trim())
        .where((s) => s.isNotEmpty);
    final verb = RegExp(
      r'^(?:open|tap|click|select|go to|navigate|press|scroll|toggle|enable|disable|type|enter|swipe|download|install|run|check)\b',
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
          directText = steps.asMap().entries.map((e) => '${e.key + 1}. ${e.value}').join(' ');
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
      debugPrint('QA_EXTRACT_HIT: intent=${intent.name} provider=${best.candidate.source} answer="${best.directAnswer}"');
    } else {
      debugPrint('QA_EXTRACT_FALLBACK: intent=${intent.name} provider=${best.candidate.source}');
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
        .replaceAll(RegExp(r'<ref[^>]*>[\s\S]*?</ref>', caseSensitive: false), ' ')
        .replaceAll(RegExp(r'<ref[^/>]*/>', caseSensitive: false), ' ')
        .replaceAll(RegExp(r'<br\s*/?>', caseSensitive: false), ' ')
        .replaceAll(RegExp(r'<!--[\s\S]*?-->'), ' ');

    // Expand wiki links [[Target|Label]] -> Label, [[Target]] -> Target
    out = out.replaceAllMapped(RegExp(r'\[\[(?:[^|\]]*\|)?([^\]]+)\]\]'), (m) => m.group(1) ?? '');
    // Parse {{start date|YYYY|M|D}} templates cleanly
    final startDate = RegExp(r'\{\{start\s+date(?:[^|}]*)\|(\d{4})\|(\d{1,2})\|(\d{1,2})', caseSensitive: false).firstMatch(out);
    if (startDate != null) {
      const months = <String>[
        'January', 'February', 'March', 'April', 'May', 'June',
        'July', 'August', 'September', 'October', 'November', 'December',
      ];
      final y = startDate.group(1)!;
      final mIdx = (int.tryParse(startDate.group(2)!) ?? 1).clamp(1, 12) - 1;
      final d = int.tryParse(startDate.group(3)!) ?? 1;
      return '$d ${months[mIdx]} $y';
    }
    // Strip remaining templates and wiki bold/italic markers
    out = out
        .replaceAll(RegExp(r'\{\{[^}]*\}\}'), ' ')
        .replaceAll("''", '')
        .replaceAll(RegExp(r'\s+'), ' ')
        .trim();
    // Cut trailing parenthetical notes like "(acting)" only if long
    out = out.replaceFirst(RegExp(r'\s*\([^)]{20,}\)\s*$'), '').trim();
    return out;
  }

  bool _looksLikePersonName(String value) {
    if (value.length < 4 || value.length > 60) return false;
    if (RegExp(r'\b(office|vacant|none|unknown|government|republic|ministry|position|wikipedia|prime minister|president)\b', caseSensitive: false).hasMatch(value)) {
      return false;
    }
    if (RegExp(r'^(?:Incumbent|Current|Interim|Acting|Former|The|New)\b').hasMatch(value)) {
      return false;
    }
    final words = value.split(RegExp(r'\s+'));
    if (words.length < 2 || words.length > 5) return false;
    return RegExp(r'^[A-Z]').hasMatch(words.first);
  }

  String _trimDirect(String text) {
    final clean = text.trim();
    if (clean.length <= 220) return clean;
    final cut = clean.substring(0, 220);
    final lastPeriod = cut.lastIndexOf('.');
    return lastPeriod > 60 ? cut.substring(0, lastPeriod + 1) : '$cut...';
  }

  String _trimSummary(String text) {
    final clean = text.trim();
    if (clean.length <= 340) return clean;
    final cut = clean.substring(0, 340);
    final lastPeriod = cut.lastIndexOf('.');
    return lastPeriod > 90 ? cut.substring(0, lastPeriod + 1) : '$cut...';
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
}