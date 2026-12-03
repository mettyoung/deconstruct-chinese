# FR2 — Hide Speech-to-Text

| Field   | Value |
|---------|-------|
| ID      | FR2 |
| Version | 1.0 |
| Status  | Implemented |
| Branch  | `fr2-hide-speech-to-text` |

## Problem
The hold-to-record mic button (`MicButton` in `InputPanel`) is shown on Android, iOS and
Desktop, but the feature is not production-ready:
- Android: `RECORD_AUDIO` is declared but **never requested at runtime**, so on a fresh
  install the recognizer fails with "Microphone permission denied".
- Desktop: `SpeechRecognizer` is a stub that always emits `Error`.
- Ahead of Play production review, an unused sensitive permission (`RECORD_AUDIO`)
  invites data-safety questions.

## Goals
- G1: Mic button hidden on every platform.
- G2: Speech code stays in the tree (`SpeechRecognizer` expect/actuals, ViewModel
  recording state) so the feature can be re-enabled with a one-line flag flip.
- G3: Android release no longer declares `RECORD_AUDIO`.

## Non-goals
- Deleting speech code.
- Fixing the runtime-permission flow (future FR when the feature returns).
- Removing iOS `NSMicrophoneUsageDescription` / `NSSpeechRecognitionUsageDescription`
  (usage strings are harmless when the API is never called).

## Design
- `commonMain/FeatureFlags.kt`:
  ```kotlin
  object FeatureFlags { const val SPEECH_INPUT = false }
  fun isSpeechInputAvailable(flagEnabled: Boolean = FeatureFlags.SPEECH_INPUT,
                             isWeb: Boolean = isWebPlatform): Boolean = flagEnabled && !isWeb
  ```
  Compile-time constant, not a user setting (YAGNI — no remote config).
- `InputPanel`: render `MicButton` only when `isSpeechInputAvailable()` (replaces the
  current `!isWebPlatform` check).
- ViewModel untouched: `SpeechRecognizer` is still constructed (cheap; Android actual
  creates the platform recognizer lazily on `startListening`) but `startRecording()` is
  unreachable from UI.
- `AndroidManifest.xml`: remove `RECORD_AUDIO`.

### Re-enable checklist (future)
1. `FeatureFlags.SPEECH_INPUT = true`
2. Restore `RECORD_AUDIO` in the manifest
3. Add runtime permission request before `startListening` on Android

## Acceptance criteria
- AC1: `isSpeechInputAvailable()` is `false` with default flag on all platforms.
- AC2: `isSpeechInputAvailable(flagEnabled = true, isWeb = false)` is `true`;
  `isWeb = true` is always `false`.
- AC3: `MicButton` not rendered when unavailable (Paste button + spacer remain).
- AC4: Merged Android manifest has no `RECORD_AUDIO`.
- AC5: Desktop/Android/WASM compile; `desktopTest` passes.

## Test plan
- Unit (commonTest): `FeatureFlagsTest` — AC1, AC2.
- Build: `:composeApp:processDebugMainManifest`, then grep merged manifest for
  `RECORD_AUDIO` (AC4).
- Manual: translate screen shows only Paste on empty input.
