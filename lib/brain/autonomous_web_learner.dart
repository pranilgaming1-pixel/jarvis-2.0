import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:http/http.dart' as http;

import 'jarvis_brain_engine.dart';

class LearnResult {
  final bool learned;
  final String summary;
  final String? sourceUrl;
  final double confidence;

  const LearnResult({
    required this.learned,
    required this.summary,
    this.sourceUrl,
    this.confidence = 0.0,
  });
}

class AutonomousWebLearner {
  final JarvisBrainEngine brain;
  final http.Client _client;

  AutonomousWebLearner({
    required this.brain,
    http.Client? client,
  }) : _client = client ?? http.Client();

  Future<LearnResult> learnTopic(String query) async {
    final cleanQuery = query.trim();
    if (cleanQuery.isEmpty) {
      return const LearnResult(learned: false, summary: 'Empty query.');
    }

    final searchUri = Uri.https(
      'en.wikipedia.org',
      '/w/api.php',
      <String, String>{
        'action': 'query',
        'list': 'search',
        'srsearch': cleanQuery,
        'srlimit': '1',
        'format': 'json',
      },
    );

    final searchJson = await _fetchWithRetry(searchUri);
    if (searchJson == null) {
      await brain.enqueueCuriosity(cleanQuery);
      await brain.recordLesson('offline_queue', 'Queued "$cleanQuery" while offline.');
      return LearnResult(
        learned: false,
        summary: 'I am offline right now. I queued "$cleanQuery" to learn later.',
      );
    }

    try {
      final decoded = json.decode(searchJson) as Map<String, dynamic>;
      final queryObj = decoded['query'] as Map<String, dynamic>?;
      final hits = (queryObj?['search'] as List<dynamic>?) ?? <dynamic>[];
      if (hits.isEmpty) {
        await brain.enqueueCuriosity(cleanQuery);
        return LearnResult(
          learned: false,
          summary: 'No reliable offline or web summary found for "$cleanQuery".',
        );
      }

      final topTitle = (hits.first as Map<String, dynamic>)['title'] as String;
      final pageUri = Uri.https(
        'en.wikipedia.org',
        '/api/rest_v1/page/summary/${Uri.encodeComponent(topTitle.replaceAll(" ", "_"))}',
      );
      if (!_isAllowedPublicUri(pageUri)) {
        return const LearnResult(learned: false, summary: 'Blocked unsafe host.');
      }

      final summaryBody = await _fetchWithRetry(pageUri);
      if (summaryBody == null) {
        await brain.enqueueCuriosity(cleanQuery);
        return LearnResult(
          learned: false,
          summary: 'Could not reach source for "$cleanQuery". Queued for retry.',
        );
      }

      final pageMap = json.decode(summaryBody) as Map<String, dynamic>;
      final rawExtract = pageMap['extract'] as String? ?? '';
      final distilled = _distillPlainText(rawExtract);
      if (distilled.isEmpty) {
        return const LearnResult(learned: false, summary: 'No extractable text found.');
      }

      final confidence = distilled.length >= 60 ? 0.82 : 0.62;
      await brain.saveKnowledge(
        topic: cleanQuery,
        answer: distilled,
        sourceUrl: pageUri.toString(),
        confidence: confidence,
      );
      final actionableSteps = _extractActionableSteps(distilled);
      await brain.recordLesson(
        actionableSteps.isNotEmpty ? 'ui_procedure' : 'web_learned',
        actionableSteps.isNotEmpty
            ? 'Learned "$cleanQuery" steps: ${actionableSteps.join(" -> ")}'
            : 'Learned "$cleanQuery" from public summary.',
      );

      return LearnResult(
        learned: true,
        summary: distilled,
        sourceUrl: pageUri.toString(),
        confidence: confidence,
      );
    } catch (_) {
      await brain.enqueueCuriosity(cleanQuery);
      return LearnResult(
        learned: false,
        summary: 'Queued "$cleanQuery" for retry.',
      );
    }
  }

  Future<String?> _fetchWithRetry(Uri uri) async {
    if (!_isAllowedPublicUri(uri)) return null;
    for (var attempt = 0; attempt < 2; attempt++) {
      try {
        final response = await _client
            .get(uri, headers: const <String, String>{'User-Agent': 'JarvisOfflineAssistant/1.0'})
            .timeout(const Duration(seconds: 7));
        if (response.statusCode == 200) {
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

  bool _isAllowedPublicUri(Uri uri) {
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

  String _distillPlainText(String htmlOrText) {
    final withoutScripts = htmlOrText
        .replaceAll(RegExp(r'<script[^>]*>[\s\S]*?</script>', caseSensitive: false), ' ')
        .replaceAll(RegExp(r'<style[^>]*>[\s\S]*?</style>', caseSensitive: false), ' ')
        .replaceAll(RegExp(r'<[^>]+>'), ' ')
        .replaceAll(RegExp(r'\s+'), ' ')
        .trim();
    if (withoutScripts.length <= 280) return withoutScripts;
    final cut = withoutScripts.substring(0, 280);
    final lastPeriod = cut.lastIndexOf('.');
    return lastPeriod > 80 ? cut.substring(0, lastPeriod + 1) : '$cut...';
  }

  List<String> _extractActionableSteps(String text) {
    final sentences = text
        .split(RegExp(r'(?<=[.!?])\s+'))
        .map((s) => s.trim())
        .where((s) => s.isNotEmpty);
    final actionVerb = RegExp(
      r'^(?:open|tap|click|select|go to|press|scroll|toggle|enable|disable|type|enter|swipe)\b',
      caseSensitive: false,
    );
    return sentences.where(actionVerb.hasMatch).take(5).toList();
  }
}