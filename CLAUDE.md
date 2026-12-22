# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

# Maintenance Rules
- This CLAUDE.md is a living document. After any major architectural change, refactor, or new convention, update the relevant sections immediately.
- When I say “update CLAUDE.md”, revise only the changed parts and keep the file concise.
- **Self-update on every commit**: after each `git commit`, review whether the commit changed architecture, conventions, or build/network/platform wiring; if so, update the relevant CLAUDE.md sections in the same change. A `PostToolUse` hook in `.claude/settings.json` injects this reminder after commits run inside Claude Code.

## Project Overview

**DeconstructChinese** — Kotlin Multiplatform Compose app for Chinese character translation and learning. Targets Android, iOS, Web (JS/WASM). Translates text through our own Cloudflare Worker (`worker/`), which calls Qwen on OpenRouter; stores vocabulary locally with frequency tracking.

### Technology Stack

- **KMP**: Kotlin 2.3, Compose Multiplatform 1.10
- **Network**: Ktor Client 3.0 (OkHttp on Android, Darwin on iOS)
- **State**: ViewModel + StateFlow, Multiplatform Settings for persistence
- **Translation**: `TranslationService` → `WorkerTranslationService` → Worker → OpenRouter `qwen/qwen-plus`. **Works on Android only for now** (ADR-0004); iOS, desktop and web get the "couldn't verify" message
- **Build**: Gradle 8.11 with version catalog (libs.versions.toml)
- **Audio**: Platform-specific TTS (Android `TextToSpeech`, iOS `AVSpeechSynthesizer`; web stub)
- **Speech Input**: Hold-to-record via `SpeechRecognizer` expect/actual (Android `android.speech`, iOS `SFSpeechRecognizer`). **Hidden** behind `FeatureFlags.SPEECH_INPUT = false` (FR2) — mic button not rendered, Android `RECORD_AUDIO` removed; re-enable checklist in `docs/specs/fr2-hide-speech-to-text.md`
- **API Key**: none in the app, ever. The provider key is a Worker secret (ADR-0003). The Worker only accepts calls with a Play Integrity token (ADR-0004)

### Target Platforms

| Platform | Min SDK | Target SDK | Details |
|----------|---------|------------|---------|
| Android | 29 | 36 | OkHttp client, Google Play Services on Android |
| iOS | 13+ | Arm64 + SimulatorArm64 | Darwin (native) HTTP client |
| Web | N/A | Modern browsers | JS and WASM targets (audio TTS not implemented) |
| Desktop | N/A | macOS/Windows/Linux (JVM 17) | `jvm("desktop")`; OkHttp client (streams SSE); TTS/speech stubbed |

## Build Commands

### Android
```bash
# Debug build + install
./gradlew :composeApp:assembleDebug
./gradlew :composeApp:installDebug

# Run on connected device/emulator
./gradlew :composeApp:installDebug

# Tests
./gradlew :composeApp:connectedAndroidTest

# Signed release bundle for Play Store (needs keystore.properties at repo root)
./gradlew :composeApp:bundleRelease   # -> composeApp/build/outputs/bundle/release/composeApp-release.aab
```

**Release signing**: `signingConfigs.release` reads `storeFile`/`storePassword`/`keyAlias`/`keyPassword` from `keystore.properties` (repo root, **gitignored**, alongside the `*.jks`). If absent, release builds are unsigned. Uses Play App Signing (upload key).

**R8** is on for release builds (`isMinifyEnabled`, `isShrinkResources`); keep rules go in `composeApp/proguard-rules.pro`. It can break things that work in debug, so test a release build before publishing: translation, popup, and saved words after an update.

**Play upload**: Gradle Play Publisher (`com.github.triplet.play`) — `./gradlew :composeApp:publishReleaseBundle` builds + uploads the AAB to the `internal` track. Needs a service-account key at `play-service-account.json` (repo root, **gitignored**) with Release permission in Play Console.

**versionCode**: auto-derived from the git commit count (`git rev-list --count HEAD` via config-cache-safe `providers.exec`) — every commit bumps it by 1, no manual edits. Release builds need full git history (not a shallow clone); don't squash already-released history or the count can regress below a code Play has accepted. `versionName` stays manual.

### iOS
Open `/iosApp` in Xcode and run via IDE (KMP bridging through framework in `composeApp/build/` after Gradle sync).

### Web
```bash
# WASM (faster, modern browsers)
./gradlew :composeApp:wasmJsBrowserDevelopmentRun

# JS (slower, older browser support)
./gradlew :composeApp:jsBrowserDevelopmentRun
```

### Desktop (JVM)
```bash
# Run the app
./gradlew :composeApp:run

# Native app image (bundled JRE) -> build/compose/binaries/main/app/DeconstructChinese.app
./gradlew :composeApp:createDistributable

# Native installer (dmg/msi/deb for the current OS)
./gradlew :composeApp:packageDistributionForCurrentOS
```
Entry point: `desktopMain/.../main.kt` (`MainKt`).

### Worker (`worker/`)
```bash
npm test && npm run typecheck
npx wrangler deploy          # live at translate.mettyoung.com; secrets: worker/README.md
```

`src/alerts.ts` emails the owner when translation breaks (address: `ALERT_TO` secret). A new failure path in the Worker must `report()` it, without user text or IP address.

**Sideloaded builds can't translate** (Play Integrity). To test one, set the `DEV_TOKEN` Worker secret and the same value as `worker.devToken` in `local.properties`; only debug builds include it. Delete the secret afterwards.

### Common
```bash
# Shared code tests
./gradlew commonTest

# Full test suite
./gradlew test
```

## Architecture

### State Management (ViewModel Pattern)

**TranslatorViewModel** holds UI state, owns coroutine scope (viewModelScope):
- `translationState`: Current translation (Idle, Loading, Success, Error — sealed class)
- `inputText`: User input with 800ms debounce before translate
- `toEnglish`: Direction toggle
- `useSimplified`: Traditional vs simplified preference
- `savedVocabulary`: StateFlow from VocabularyStore
- `isPlaying`: Audio playback status
- `recordingPhase`: `RecordingPhase` enum (`Idle`/`Armed`/`Listening`) driven by `SpeechRecognizer.results` flow
- `snackbarMessage`: SharedFlow for speech errors (non-fatal, shown as snackbar)
- `onSharedText(String)`: entry point from `IncomingText` bus; auto-sets direction by detecting Han chars
- `startRecording()` / `stopRecording()`: wraps SpeechRecognizer; locale derived from `toEnglish` + `useSimplified`

`TranslationState` sealed class lives in `model/TranslationResult.kt` alongside `TranslationResult`, `VocabularyItem`, `Language`.

ViewModel created once per app lifecycle; state flows collected in Compose via plain `collectAsState()`. **Do not use `collectAsStateWithLifecycle()`** — it only collects while a `LifecycleOwner` is ≥ STARTED, which Compose Desktop's window lifecycle never reaches, so the UI silently stops observing updates there.

**TranslatorPopupViewModel** (`viewmodel/`) — stripped-down VM for the Android floating popup (see TranslatePopupActivity below). Single `translationState: StateFlow<TranslationState>`, fixed Chinese→English, `includeGrammarNote = false`, no audio/OCR/vocab/debounce. `translate(text)` early-exits on empty / non-Chinese text before calling the `TranslationService`.

### Data Layer

**VocabularyStore** (object singleton) — source of truth for saved words:
- Loads/saves from Multiplatform Settings (SharedPreferences on Android, UserDefaults on iOS, localStorage on Web)
- Sorts by frequency (highest first)
- `saveWord()`: Prevents duplicates via word match
- `bumpFrequency()`: Increments frequency when already-saved word appears in translation
- Exposes `savedVocabulary: StateFlow<List<VocabularyItem>>`

**AppSettings** — typed preferences wrapper:
- `useSimplified`: Boolean — traditional vs simplified preference
- Deletes the provider key that builds before June 2026 could store (`removeLegacyApiKey`)
- Backed by Multiplatform Settings

**IncomingText** — `Channel<String>(CONFLATED)` bus for text handed in from outside the app (Android `ACTION_PROCESS_TEXT`/`SEND` intents, iOS share extension via URL scheme). `submitSharedText(text)` is exposed for Swift. `TranslatorRoute` collects `IncomingText.texts` and forwards to `viewModel.onSharedText()`.

**ChineseScriptConverter** (in `util/`) — character-level Simplified↔Traditional mapping (~400 pairs, OpenCC-derived). Unknown chars pass through. Used for client-side display normalization; the LLM provider still does the authoritative conversion in the JSON response.

### Network

**TranslationService** (`network/`) — interface with two entry points: `translate(...) -> TranslationResult` (full JSON: translation + pinyin + vocab breakdown) and `translateStream(...) -> Flow<String>` (plain translation only, streamed token-by-token). Both call sites (`TranslatorRoute`, `TranslatePopupActivity`) construct `WorkerTranslationService()`.

**Two-phase translation (latency optimization)**: both ViewModels run a two-stage pipeline. **Stage 1** calls `translateStream` and emits `TranslationState.Success(result, vocabLoading = true)` as tokens arrive — the translation + whole-sentence pinyin paint immediately (Doubao-app-fast). The stream arrives as `<translation>|||<pinyin>`; `WorkerTranslationService` parses it into `PartialTranslation(translation, pinyin)` so the translation fills first, then pinyin. **Stage 2** calls `translate` for the full per-word breakdown and replaces it with `vocabLoading = false`. If stage 2 fails but stage 1 succeeded, the streamed result is kept (`vocabLoading = false`, no error). `TranslationResultCard` renders the raw Chinese with whole-sentence pinyin above it (no per-word segmentation) while `vocabulary` is empty, and shows a "Loading breakdown…" spinner under the VOCABULARY BREAKDOWN label.

**WorkerTranslationService** — `POST https://translate.mettyoung.com/v1/translate`, contract in `docs/specs/fr4-openrouter-provider.md` §3:
- Sends only text and options. The model, prompts, `max_tokens` and limits live in `worker/src/`, so they change without an app release. The reply format is a contract with installed apps.
- `callerProof(body)` (expect/actual) returns the header that proves the call is ours. It covers the **exact bytes** sent, so never re-serialize the body after it. Android: `PlayIntegrity` (`CallerProof.android.kt`), warmed up in both activities' `onCreate`. Other platforms return null.
- Single shared `HttpClient` across instances; request/socket timeout 120s. SSE errors can arrive under HTTP 200 and become a failure.

**grammarNote**: `TranslationResult.grammarNote` (`model/TranslationResult.kt`) is populated when `includeGrammarNote = true` and rendered in `TranslationResultCard` when non-blank. The popup VM disables it.

**Error handling**: the service fails only with `TranslationException(TranslationFailure)`; `messageFor` turns that into the user's message. ViewModels must rethrow `CancellationException`.

### UI Layer

**App.kt** — thin wrapper: theme + `TranslatorRoute`.

**TranslatorRoute** (`ui/screens/`) — owns `TranslatorViewModel` (created once), wires snackbar host, `IncomingText` collector, image picker, the `SettingsDialog` (Chinese-script toggle), and the bottom-`NavigationBar` Scaffold across all platforms (Translate / Saved tabs).

**TranslateScreen** — Input, translation display, vocab actions:
- Debounced input (800ms delay before API call)
- Shows TranslationResult card with original, translation, pinyin, vocabulary breakdown
- Vocab cards show save/remove buttons and frequency badges

**HowToUseCard** (FR3) — dismissible tips card under `InputPanel`. Visibility is the pure `shouldShowHowToUse(dismissed, inputText, state)` (empty input + `Idle` + not dismissed); dismissal persists in `AppSettings.howToUseDismissed` via `TranslatorViewModel.dismissHowToUse()`. Android-only tip gated by `expect val supportsSelectionTranslate` (`Platform.kt`).

**VocabularyScreen** — Saved words list, frequency sorting

**SettingsDialog** — script toggle and the privacy policy link, which Google Play requires in the app. When data handling changes, update the policy page and Play's data safety form too.

**Theme** (`ui/theme/`) — `DeconstructTheme(darkTheme = isSystemInDarkTheme())` follows the OS (no in-app toggle). `AppPalette` (`LightPalette`/`DarkPalette`) is provided via `LocalAppPalette`; top-level names (`BluePrimary`, `TextPrimary`, `Surface`, …) are `@Composable` getters into it, so use those (or `MaterialTheme.colorScheme`) — **never hard-code `Color(0x…)`/`Color.White` in components**. Contrast is guarded by `PaletteTest` (WCAG AA).

**Feature specs** — numbered, versioned specs live in `docs/specs/frN-<slug>.md`; one branch per FR (`frN-<slug>`), spec → implement → test → merge. Index: `docs/specs/README.md`. Architecture decisions are ADRs in `docs/adr/` (index and process: `docs/adr/README.md`); specs link to them for the *why*.

**Components** (`ui/components/`): HowToUseCard, TranslationResultCard, VocabularyCard, ErrorCard, InputPanel, MicButton, LanguageDirectionBar, ImageSourceDialog, SettingsDialog, SectionLabel.

### Platform-Specific (expect/actual)

**AudioPlayer** (`audio/`):
- `speak(text, language)`, `stop()`, `playListenCue()`, `release()`
- Android: `android.speech.tts.TextToSpeech`, initialized on first construct, locale set per `speak`; `playListenCue` synthesizes a single low "pop" (200Hz PCM, fast exponential decay) on a worker thread via `AudioTrack`
- iOS: `AVSpeechSynthesizer` (forces `zh-CN` voice, rate 0.45); `playListenCue` plays system sound 1113 (begin-record tone)
- Web: empty stub
- `playListenCue` fires from `TranslatorViewModel` when the recognizer arms (`RecordingPhase.Armed` on `SpeechResult.Ready`) to cue "Speak now"

**SpeechRecognizer** (`speech/`) — emits `SpeechResult` (`Ready` / `SpeechStarted` / `Partial` / `Final` / `Cancelled` / `Error`); ViewModel maps these to `RecordingPhase` transitions.



**AppContext** (Android, in `audio/` package): holds `applicationContext`; set from `MainActivity.onCreate`. Required because `AudioPlayer`/recognizers are constructed from common code.

**Android entry points**:
- `MainActivity` — `singleTop` launcher (MAIN/LAUNCHER only); receives shared text via `SEND` and forwards to `IncomingText`.
- `TranslatePopupActivity` (androidMain) — handles `PROCESS_TEXT` in a translucent floating dialog (`singleTask`, `excludeFromRecents`, Popup theme, intent-filter `priority=100`). Drives `TranslatorPopupViewModel`, reuses the shared `TranslationResultCard`/`ErrorCard` (card actions mapped to "Open in App", which bridges to `MainActivity`). PROCESS_TEXT now lives here, not on `MainActivity`.

**`webMain` sourceSet** — intermediate parent of `jsMain` + `wasmJsMain` (wired via the default hierarchy template + matching `src/webMain` directory). Hosts no-op stubs for AudioPlayer, SpeechRecognizer, plus `isWebPlatform = true`.

**`desktopMain` sourceSet** (`jvm("desktop")`) — Compose Desktop entry `main.kt`, OkHttp HTTP client (`ktor-client-okhttp` — the Java engine doesn't stream SSE, breaking the two-phase stage-1 flow), `kotlinx-coroutines-swing`. Actuals: `AudioPlayer` (speak/stop no-op, `playListenCue` = AWT beep), `SpeechRecognizer` (unsupported — emits `Error`), `Platform` (`isWebPlatform = false`). Mic button hidden everywhere via `isSpeechInputAvailable()` (FR2).

## Key Design Decisions

1. **ViewModel in common**: AndroidX ViewModel is multiplatform-compatible (via lifecycle-viewmodel-compose); used in all platforms for consistency.

2. **Frequency tracking cross-script**: Vocabulary items matched by word OR (phonetic + meaning) to handle traditional/simplified variants with shared frequency.

3. **No manual JSON**: kotlinx.serialization with `@Serializable` on all data classes; Ktor handles JSON automatically.

4. **No exceptions for expected failures**: Translation/network errors are modeled as `TranslationState.Error` sealed class variant, not thrown.

5. **Multiplatform Settings over platform-specific**: Unified persistence API; serialization plugin for complex types (List<VocabularyItem>).

6. **No secrets in builds**: anything compiled into an app can be extracted, including environment variables and `BuildConfig`. Provider keys belong in the Worker.

## Common Workflows

### Adding a new user preference
1. Add field to `AppSettings` with getter/setter
2. Expose in ViewModel as `StateFlow`
3. Collect in UI and pass to composables
4. Preference persists automatically via Multiplatform Settings

### Fixing a translation issue
1. Prompt or model: `worker/src/prompts.ts` and `index.ts`. Request or parsing: `WorkerTranslationService`. Refused calls: `npx wrangler tail` shows the reason
2. Verify `TranslationResult` data class matches API response
3. New error: add a `TranslationFailure` and its message
4. Test with `desktopTest` and the Worker tests; on a phone, use a Play internal-track build or the developer token

### Adding platform-specific feature (e.g., iOS-only gesture)
1. Create `expect` interface in commonMain
2. Add `actual` in iosMain with native API calls
3. Use from common code (no conditional imports)

## Dependencies

- **Compose**: Material3 with extended icons
- **HTTP**: Ktor client (platform engines auto-selected)
- **Serialization**: kotlinx.serialization (JSON)
- **Coroutines**: kotlinx.coroutines (Main dispatcher implicit in ViewModel)
- **Persistence**: Multiplatform Settings (with serialization plugin)
- **Testing**: JUnit 4, Espresso (minimal test suite currently)

Add new deps to `libs.versions.toml` version catalog only; do not hardcode versions in build.gradle.kts.

## Notes

- **No strict null safety for API responses**: `WorkerTranslationService` uses lenient JSON parsing. Markdown fences (```json``` / ``` ```) are stripped before parsing.
- **Audio resource cleanup**: `TranslatorViewModel.onCleared()` releases `AudioPlayer` and `SpeechRecognizer`.
- **iOS framework**: Gradle builds framework binary to `composeApp/build/XCFramework/` after Kotlin compilation; Xcode links it.
- **Web audio stub**: TTS not implemented for JS/WASM; UI gracefully hides audio buttons on web.
- **Shared text entry**: Android `PROCESS_TEXT` is handled by `TranslatePopupActivity` (floating popup), while `SEND` shares go to `MainActivity` → `IncomingText`. iOS share extension is currently reverted (see commit `fd42978`); `submitSharedText()` remains in commonMain for re-introduction.
- **Android-only permissions** (`AndroidManifest.xml`): `INTERNET` only (`RECORD_AUDIO` removed while speech input is hidden — FR2). `MainActivity` is `singleTop` (launcher); `TranslatePopupActivity` is `singleTask` + `excludeFromRecents` for the PROCESS_TEXT popup.
