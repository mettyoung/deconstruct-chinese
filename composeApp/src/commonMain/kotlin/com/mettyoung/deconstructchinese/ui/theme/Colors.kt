package com.mettyoung.deconstructchinese.ui.theme

import androidx.compose.runtime.Composable
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color

/** Every semantic color the UI uses. One instance per theme (light / dark). See docs/specs/fr1-dark-mode.md. */
data class AppPalette(
    val primary: Color,
    val onPrimary: Color,
    val accent: Color,
    val onAccent: Color,
    val background: Color,
    val surface: Color,
    val card: Color,
    val textPrimary: Color,
    val textSecondary: Color,
    val pinyin: Color,
    val divider: Color,
    val grammarBg: Color,
    val errorContainer: Color,
    val errorBorder: Color,
    val errorIcon: Color,
    val errorTitle: Color,
    val errorBody: Color,
)

val LightPalette = AppPalette(
    primary        = Color(0xFF1A73E8), // Google Blue
    onPrimary      = Color(0xFFFFFFFF),
    accent         = Color(0xFFFBBC04), // Google Yellow
    onAccent       = Color(0xFF202124),
    background     = Color(0xFFF8F9FA),
    surface        = Color(0xFFFFFFFF),
    card           = Color(0xFFF1F3F4),
    textPrimary    = Color(0xFF202124),
    textSecondary  = Color(0xFF5F6368),
    pinyin         = Color(0xFF1967D2),
    divider        = Color(0xFFDADCE0),
    grammarBg      = Color(0xFFE8F0FE),
    errorContainer = Color(0xFFFFF1F2), // Rose 50
    errorBorder    = Color(0xFFFECDD3), // Rose 200
    errorIcon      = Color(0xFFE11D48), // Rose 600
    errorTitle     = Color(0xFF9F1239), // Rose 800
    errorBody      = Color(0xFFBE123C), // Rose 700
)

val DarkPalette = AppPalette(
    primary        = Color(0xFF8AB4F8), // Google Blue (dark theme)
    onPrimary      = Color(0xFF202124),
    accent         = Color(0xFFFDD663),
    onAccent       = Color(0xFF202124),
    background     = Color(0xFF202124),
    surface        = Color(0xFF292A2D),
    card           = Color(0xFF35363A),
    textPrimary    = Color(0xFFE8EAED),
    textSecondary  = Color(0xFF9AA0A6),
    pinyin         = Color(0xFF8AB4F8),
    divider        = Color(0xFF5F6368),
    grammarBg      = Color(0xFF1F2B3D),
    errorContainer = Color(0xFF3B1219),
    errorBorder    = Color(0xFF7F1D1D),
    errorIcon      = Color(0xFFFB7185), // Rose 400
    errorTitle     = Color(0xFFFECDD3), // Rose 200
    errorBody      = Color(0xFFFDA4AF), // Rose 300
)

fun paletteFor(dark: Boolean): AppPalette = if (dark) DarkPalette else LightPalette

val LocalAppPalette = staticCompositionLocalOf { LightPalette }

// Theme-aware accessors. Names predate dark mode and are kept so call sites stay unchanged;
// each reads the palette provided by DeconstructTheme.
val BluePrimary: Color    @Composable @ReadOnlyComposable get() = LocalAppPalette.current.primary
val OnPrimary: Color      @Composable @ReadOnlyComposable get() = LocalAppPalette.current.onPrimary
val GoldAccent: Color     @Composable @ReadOnlyComposable get() = LocalAppPalette.current.accent
val OnAccent: Color       @Composable @ReadOnlyComposable get() = LocalAppPalette.current.onAccent
val Background: Color     @Composable @ReadOnlyComposable get() = LocalAppPalette.current.background
val Surface: Color        @Composable @ReadOnlyComposable get() = LocalAppPalette.current.surface
val Card: Color           @Composable @ReadOnlyComposable get() = LocalAppPalette.current.card
val TextPrimary: Color    @Composable @ReadOnlyComposable get() = LocalAppPalette.current.textPrimary
val TextSecondary: Color  @Composable @ReadOnlyComposable get() = LocalAppPalette.current.textSecondary
val PinyinColor: Color    @Composable @ReadOnlyComposable get() = LocalAppPalette.current.pinyin
val Divider: Color        @Composable @ReadOnlyComposable get() = LocalAppPalette.current.divider
val GrammarBg: Color      @Composable @ReadOnlyComposable get() = LocalAppPalette.current.grammarBg
val ErrorContainer: Color @Composable @ReadOnlyComposable get() = LocalAppPalette.current.errorContainer
val ErrorBorder: Color    @Composable @ReadOnlyComposable get() = LocalAppPalette.current.errorBorder
val ErrorIcon: Color      @Composable @ReadOnlyComposable get() = LocalAppPalette.current.errorIcon
val ErrorTitle: Color     @Composable @ReadOnlyComposable get() = LocalAppPalette.current.errorTitle
val ErrorBody: Color      @Composable @ReadOnlyComposable get() = LocalAppPalette.current.errorBody
