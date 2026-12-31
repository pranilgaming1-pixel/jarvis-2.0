# JARVIS — Setup, Permissions, APK Sideload & Optional Cloud Appendix

## 1. GitHub Actions APK Build & Sideload Guide
1. Push all files from Phases 1–6 (plus your downloaded ONNX models under `assets/models/`) to your GitHub repository.
2. Open the **Actions** tab and run **Build JARVIS Release APK** (or push to `main`).
3. Wait for the workflow to complete and download the `jarvis-full-release-apk` artifact zip.
4. Unzip `app-release.apk` on your Android phone.
5. On Android, enable **Install unknown apps** for your Files/Browser app when prompted, then tap **Install**.

## 2. First-Launch Android Permission Checklist
1. **Microphone**: Grant when prompted on launch so the 16 kHz PCM background isolate can listen hands-free for "Jarvis".
2. **Camera**: Grant (required by Android Camera2 for flashlight/torch toggling via `setTorch`).
3. **Accessibility Service**: Open *Settings → Accessibility → Installed apps → JARVIS Accessibility Control* and enable it. Required for HOME/BACK/RECENTS/LOCK_SCREEN, scrolling, UI inspection, and `ACTION_SET_TEXT` message drafting.
4. **Notification Listener**: Open *Settings → Notifications → Device & app notifications (or Notification Access) → JARVIS Notification Reader* and enable it so WhatsApp, Instagram, Facebook, Messenger, TikTok, Discord, and X notifications populate SQLite `social_inbox`.
5. **Unrestricted Battery** *(recommended)*: Set JARVIS battery usage to Unrestricted so Android does not sleep the background voice isolate.

## 3. Verification Logs Checklist
Filter `adb logcat` by these exact tokens:
- `MISSING_MODELS` — verifies every ONNX model + `espeak-ng-data/` file on disk
- `MIC_RMS` — printed every 1s with live microphone RMS energy
- `WAKE_HIT` — triggered by KWS or fuzzy ASR wake fallback
- `VAD_START` / `VAD_END` — Silero VAD utterance boundaries
- `LOCAL_TRANSCRIPT` — Parakeet TDT or multilingual Whisper transcript
- `ROUTE` / `ACTION_EXECUTED` — Tier 1 / Tier 2 / Tier 3 routing & Kotlin execution
- `MULTI_CMD_STEPS` / `MULTI_CMD_RUN` / `MULTI_CMD_PAUSED` / `MULTI_CMD_DONE` — multi-command lifecycle

## 4. Optional Gemini API Key Setup (3 Ways)
JARVIS works 100% offline-first (plus free multi-source web search when online) even with no key. To enable live **Gemini 2.5 Flash + Google Search grounding**, pick any one option:
1. **On your Android phone (recommended):** Tap the **key icon** in the top-right corner (or long-press the orb) to open the **Gemini API Key** sheet, paste your key, and tap **Save key**. It is stored encrypted in the Android Keystore via `flutter_secure_storage`. The icon tints soft blue when a key is active.
2. **Local APK build flag:** `flutter build apk --release --dart-define=GEMINI_API_KEY=YOUR_KEY`
3. **GitHub Actions secret:** Add `GEMINI_API_KEY` under **Settings → Secrets and variables → Actions**; `.github/workflows/build-apk.yml` passes it automatically when set.

## 5. 3-Layer Local Brain + Phone-Control Brain + Gemini Live
- **Layer 1 (SQLite `jarvis_autonomous_brain.db` v4)**: Stores `knowledge_base`, `curiosity_queue`, `user_memory`, `conversation_log`, and `phone_skills` via safe additive `onUpgrade` migrations.
- **Layer 2 (`lib/brain/jarvis_brain_context.dart` + `lib/brain/phone_playbook.dart`)**: Injects `user_memory`, recent turns, and top Android `phone_skills` recipes (direct Settings Intents + global actions + UI primitives) into `systemInstruction`, and runs *"remember/forget/recall"* and direct Settings commands **100% offline**.
- **Layer 3 (`lib/brain/gemini_live_bridge.dart` + Kotlin `AccessibilityService`)**: Exposes `getScreenSnapshot`, `tapText`, `typeText`, `scroll`, `performGlobal`, and `openSystemSetting` over `com.jarvis.app/system`, plus Gemini Live tools `execute_phone_command`, `save_memory`, `recall_memory`, `inspect_screen`, `run_phone_action`, and `learn_phone_skill`.
- **Verification log tags**: `PLAYBOOK_SEEDED`, `PHONE_SKILL_SAVED`, `PHONE_ACTION`, `MEM_SAVE`, `MEM_DELETE`, `LIVE_SETUP_OK`, `LIVE_TOOL_CALL`, `LIVE_TOOL_RESULT`, `LIVE_TOOL_ERR`, `LIVE_FALLBACK_OFFLINE`.