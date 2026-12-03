# FR1 — Dark Mode

| Field   | Value |
|---------|-------|
| ID      | FR1 |
| Version | 1.0 |
| Status  | Implemented |
| Branch  | `fr1-dark-mode` |
| Source  | Testers Community feedback report (2026-11-15), item 3 |

## Problem
App ships a single light palette (`lightColorScheme` in `Theme.kt`). Users with a dark
system theme get a bright white UI — eye strain in low light. Raw palette constants
(`TextPrimary`, `Surface`, `Divider`, …) are referenced directly by ~90 call sites, and a
few components hard-code colors (`Color.White`, rose hex values in `ErrorCard`), so a
`MaterialTheme` swap alone would not cover the UI.

## Goals
- G1: UI renders a dark palette when the OS is in dark mode, light palette otherwise.
- G2: Applies to every Compose surface: main app (all platforms) and Android
  `TranslatePopupActivity`.
- G3: Text stays readable in both palettes (WCAG AA contrast for body text).

## Non-goals
- In-app Light/Dark/System toggle. Following the system is the platform convention and
  avoids status-bar icon mismatch (`enableEdgeToEdge()` auto style keys off system
  `uiMode`, not app state). Toggle can be a later FR if users ask.
- Dynamic color (Material You).
- Android splash / XML window theme changes (splash stays brand green).

## Design

### Palette model
`ui/theme/Colors.kt`:
- `data class AppPalette(...)` — every semantic color the UI uses:
  `primary, onPrimary, accent, onAccent, background, surface, card, textPrimary,
  textSecondary, pinyin, divider, grammarBg, errorContainer, errorBorder, errorIcon,
  errorTitle, errorBody`.
- `val LightPalette` — current colors, unchanged (except `onAccent`, see below).
- `val DarkPalette` — Google-dark-style values (see table).
- `fun paletteFor(dark: Boolean): AppPalette` — pure, unit-testable selection.
- `val LocalAppPalette = staticCompositionLocalOf { LightPalette }`.

### Call-site compatibility
Existing top-level names (`BluePrimary`, `TextPrimary`, `Surface`, …) become
`@Composable @ReadOnlyComposable` getters reading `LocalAppPalette.current`. All current
usages are inside composable scope, so call sites compile unchanged.
Tradeoff: slightly implicit (a "constant" that depends on composition) vs. rewriting ~90
call sites to `AppTheme.colors.x`. Chosen for minimal diff; names are unchanged so a
later explicit migration is mechanical.

### Theme
`DeconstructTheme(darkTheme: Boolean = isSystemInDarkTheme(), content)`:
- picks `paletteFor(darkTheme)`
- provides `LocalAppPalette`
- builds `MaterialTheme` color scheme from the palette (`darkColorScheme` / `lightColorScheme`)
  so Material defaults (button content color, dialogs, snackbars, text fields) match.

### Hard-coded color fixes
| Location | Before | After |
|---|---|---|
| `ErrorCard` | rose hex literals | `ErrorContainer/ErrorBorder/ErrorIcon/ErrorTitle/ErrorBody` |
| `LanguageDirectionBar` | `Color.White` container | `Surface` |
| `MicButton` icon | `Color.White` | `OnPrimary` |
| `TranslatorRoute` badge, `VocabularyCard` frequency badge | white on gold (1.7:1, fails AA) | `OnAccent` (dark text on gold) |

### Dark palette values
| Token | Light | Dark |
|---|---|---|
| primary | `#1A73E8` | `#8AB4F8` |
| onPrimary | `#FFFFFF` | `#202124` |
| accent | `#FBBC04` | `#FDD663` |
| onAccent | `#202124` | `#202124` |
| background | `#F8F9FA` | `#202124` |
| surface | `#FFFFFF` | `#292A2D` |
| card | `#F1F3F4` | `#35363A` |
| textPrimary | `#202124` | `#E8EAED` |
| textSecondary | `#5F6368` | `#9AA0A6` |
| pinyin | `#1967D2` | `#8AB4F8` |
| divider | `#DADCE0` | `#5F6368` |
| grammarBg | `#E8F0FE` | `#1F2B3D` |
| errorContainer | `#FFF1F2` | `#3B1219` |
| errorBorder | `#FECDD3` | `#7F1D1D` |
| errorIcon | `#E11D48` | `#FB7185` |
| errorTitle | `#9F1239` | `#FECDD3` |
| errorBody | `#BE123C` | `#FDA4AF` |

## Acceptance criteria
- AC1: `paletteFor(false) == LightPalette`, `paletteFor(true) == DarkPalette`.
- AC2: Both palettes: `textPrimary` and `textSecondary` on `background`, `surface`, `card`
  ≥ 4.5:1 contrast.
- AC3: Both palettes: `onPrimary` on `primary` and `onAccent` on `accent` ≥ 3:1 (bold/UI
  text, WCAG large-text threshold).
- AC4: Both palettes: `errorTitle`/`errorBody` on `errorContainer` ≥ 4.5:1.
- AC5: Dark palette background is dark (relative luminance < 0.05); light is > 0.8.
- AC6: No `Color.White` / `Color(0x…)` literals remain in UI components outside `ui/theme/`
  (except switch thumbs, which are theme-neutral).
- AC7: All targets compile; `desktopTest` passes; Android debug build succeeds.

## Test plan
- Unit (commonTest, run on JVM via `:composeApp:desktopTest`): `PaletteTest` covers
  AC1–AC5 using a WCAG relative-luminance contrast helper.
- Build: `:composeApp:compileKotlinDesktop`, `:composeApp:assembleDebug`.
- Manual: toggle system dark mode on device/desktop; check translate screen, saved tab,
  settings dialog, error card, text-selection popup.
