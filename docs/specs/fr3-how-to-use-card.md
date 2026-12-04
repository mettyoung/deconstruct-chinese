# FR3 — "How to use" card

| Field   | Value |
|---------|-------|
| ID      | FR3 |
| Version | 1.0 |
| Status  | Implemented |
| Branch  | `fr3-how-to-use-card` |
| Source  | Testers Community feedback report (2026-11-15), item 2 (scaled down) |

## Problem
New users land on an empty input with no hint of what the app does beyond translation:
word-by-word breakdown, saving words that rise in frequency, and (Android) translating
selected text from any app. The report asked for an interactive tour; for a single-screen
app that is overkill. One dismissible card covers it.

## Goals
- G1: First-time users see a short card listing core features on the Translate tab.
- G2: One tap dismisses it permanently (persisted across launches).
- G3: Card never competes with real content — shown only in the empty state.
- G4: Android shows an extra tip for the text-selection popup; other platforms don't
  mention a feature they lack.

## Non-goals
- Multi-step / coach-mark tour, highlighting UI elements.
- "Show tips again" entry in Settings (add later if asked).
- Localization (app UI is English-only today).

## Design

### Visibility rule (pure, common)
`ui/components/HowToUseCard.kt`:
```kotlin
fun shouldShowHowToUse(dismissed: Boolean, inputText: String, state: TranslationState): Boolean =
    !dismissed && inputText.isBlank() && state is TranslationState.Idle
```
So the card sits under the input on first launch, hides while the user types / a result
or error is shown, and returns on clear — until dismissed.

### Tips (pure, common)
```kotlin
fun howToUseTips(supportsSelectionTranslate: Boolean): List<String>
```
1. Type or paste Chinese or English — it translates as you type.
2. Tap ⇄ to switch direction.
3. Every translation comes with pinyin and a word-by-word breakdown.
4. Tap the bookmark on a word to save it. Saved words climb the list each time you meet them again.
5. *(Android only)* Select text in any app and choose "Deconstruct Chinese" for a quick popup translation.

### Platform flag
`expect val supportsSelectionTranslate: Boolean` in `Platform.kt`; `true` on Android
(`TranslatePopupActivity` handles `PROCESS_TEXT`), `false` on iOS, Desktop, Web.

### State (UDF)
- `AppSettings.howToUseDismissed: Boolean` (key `how_to_use_dismissed`, default `false`).
- `TranslatorViewModel.howToUseDismissed: StateFlow<Boolean>` + `dismissHowToUse()`
  (writes setting, updates flow).
- `TranslatorRoute` collects it, passes `showHowToUse` + `onDismissHowToUse` to
  `TranslateScreen`, which renders `HowToUseCard` below `InputPanel` inside
  `AnimatedVisibility`.

### UI
Card using theme palette (FR1-compatible): `Surface` container, `Divider` border, header
row with lightbulb icon + "HOW TO USE" `SectionLabel` + close `IconButton`
(contentDescription "Dismiss tips"), bulleted tips in `TextSecondary`, "Got it" text button.

## Acceptance criteria
- AC1: `shouldShowHowToUse(false, "", Idle)` → true.
- AC2: false when dismissed, when input non-blank, or when state is Loading/Success/Error.
- AC3: Whitespace-only input counts as empty.
- AC4: `howToUseTips(true)` contains the selection-popup tip; `howToUseTips(false)` doesn't
  and has 4 tips.
- AC5: Dismiss (close icon or "Got it") persists — card absent after relaunch.
- AC6: Desktop/Android/WASM compile; `desktopTest` passes.

## Test plan
- Unit (commonTest): `HowToUseCardTest` — AC1–AC4.
- Build: `:composeApp:compileKotlinDesktop`, `compileDebugKotlinAndroid`, `compileKotlinWasmJs`.
- Manual: fresh install → card visible; type → hides; clear → back; dismiss → relaunch →
  gone. Android shows 5 tips, desktop 4.
