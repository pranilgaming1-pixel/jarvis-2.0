JARVIS — OFFLINE MODEL ASSETS MANIFEST (ZERO API KEYS / ZERO CLOUD CALLS)
=======================================================================

Place the downloaded ONNX model files into the exact paths below before building
the release APK. ModelAssetHelper copies every file inside AssetManifest under
"assets/models/" to app documents storage on first launch and logs MISSING_MODELS
with exact missing filenames if anything is absent.

1. Silero VAD (Voice Activity Detection)
   assets/models/vad/
     - silero_vad.onnx

2. Keyword Spotting (Wake Word: "jarvis")
   assets/models/kws/
     - encoder.int8.onnx
     - decoder.int8.onnx
     - joiner.int8.onnx
     - tokens.txt
     - keywords.txt
   IMPORTANT:
     Every token inside keywords.txt MUST match exact tokens from kws/tokens.txt.
     Use the BPE/phone sequence printed by sherpa-onnx's text2token utility so the
     graph activates cleanly with keywordsThreshold: 0.1 and keywordsScore: 2.0.
     Example line (replace with exact tokens from your tokens.txt):
       ▁J AR V IS @jarvis
       ▁JARVIS @jarvis

3. Offline ASR (choose ONE architecture; both supported in SherpaVoiceIsolate)
   Option A — NVIDIA Parakeet TDT int8 (fast English, high accuracy):
     assets/models/asr/
       - encoder.int8.onnx
       - decoder.int8.onnx
       - joiner.int8.onnx
       - tokens.txt
   Option B — Multilingual Whisper int8 (English + Nepali + mixed, language: 'auto'):
     assets/models/asr/
       - encoder.int8.onnx
       - decoder.int8.onnx
       - tokens.txt
   (The isolate auto-detects Whisper when joiner.int8.onnx is absent and sets
   language: 'auto' automatically.)

4. Offline TTS (Piper VITS int8)
   assets/models/tts/
     - model.onnx
     - tokens.txt
     - espeak-ng-data/   (full directory tree copied recursively)