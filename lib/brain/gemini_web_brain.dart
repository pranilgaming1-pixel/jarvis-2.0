import 'dart:async';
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
      debugPrint('GEMINI_ERR: keystore_read_failed=$err');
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
    debugPrint('GEMINI_KEY_LOADED: source=$keySource');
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
      '/v1beta/models/$model:generateContent',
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
        debugPrint('GEMINI_ERR: ${response.statusCode} ${_truncate(response.body, 200)}');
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

      debugPrint('GEMINI_OK: model=$model source=$keySource len=${cleaned.length}');
      unawaited(JarvisDatabase.logTurn('user', query));
      unawaited(JarvisDatabase.logTurn('assistant', cleaned));
      return cleaned;
    } on TimeoutException {
      debugPrint('GEMINI_FAIL: reason=timeout_${timeout.inSeconds}s');
      return null;
    } on SocketException catch (err) {
      debugPrint('GEMINI_FAIL: reason=network_error detail=${err.message}');
      return null;
    } catch (err) {
      debugPrint('GEMINI_ERR: exception=$err');
      return null;
    }
  }

  /// Strips markdown syntax, citation markers, and excess whitespace for fast Piper TTS playback.
  String cleanSpokenText(String raw) {
    var out = raw
        .replaceAllMapped(RegExp(r'\[([^\]]+)\]\([^)]+\)'), (m) => m.group(1) ?? '')
        .replaceAll(RegExp(r'\[\d+(?:,\s*\d+)*\]'), '')
        .replaceAll(RegExp(r'\*{1,3}|_{1,3}|~{2}|\`+'), '')
        .replaceAll(RegExp(r'^#+\s*', multiLine: true), '')
        .replaceAll(RegExp(r'^\s*[-*•]\s+', multiLine: true), '')
        .replaceAll(RegExp(r'\s+'), ' ')
        .trim();

    if (out.length > 320) {
      final cut = out.substring(0, 320);
      final lastPeriod = cut.lastIndexOf('.');
      out = lastPeriod > 60 ? cut.substring(0, lastPeriod + 1) : '${cut.trim()}...';
    }
    return out;
  }

  String _truncate(String value, int maxLen) {
    final compact = value.replaceAll(RegExp(r'\s+'), ' ').trim();
    return compact.length <= maxLen ? compact : '${compact.substring(0, maxLen)}...';
  }
}