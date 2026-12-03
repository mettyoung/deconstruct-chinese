package com.mettyoung.deconstructchinese.ui.theme

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Composable
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

private fun AppPalette.toColorScheme(dark: Boolean): ColorScheme {
    val base = if (dark) darkColorScheme() else lightColorScheme()
    return base.copy(
        primary        = primary,
        onPrimary      = onPrimary,
        secondary      = accent,
        onSecondary    = onAccent,
        background     = background,
        onBackground   = textPrimary,
        surface        = surface,
        onSurface      = textPrimary,
        surfaceVariant = card,
        onSurfaceVariant = textSecondary,
        outline        = divider,
    )
}

private val AppTypography = Typography().run {
    copy(
        headlineSmall = headlineSmall.copy(fontWeight = FontWeight.Bold, fontSize = 24.sp, letterSpacing = (-0.5).sp),
        titleLarge    = titleLarge.copy(fontWeight = FontWeight.Bold, fontSize = 20.sp),
        bodyLarge     = bodyLarge.copy(fontSize = 16.sp, lineHeight = 24.sp),
        labelSmall    = labelSmall.copy(fontWeight = FontWeight.Bold, fontSize = 11.sp, letterSpacing = 1.sp)
    )
}

private val AppShapes = Shapes(
    small  = RoundedCornerShape(12.dp),
    medium = RoundedCornerShape(16.dp),
    large  = RoundedCornerShape(24.dp)
)

@Composable
fun DeconstructTheme(
    darkTheme: Boolean = isSystemInDarkTheme(),
    content: @Composable () -> Unit
) {
    val palette = paletteFor(darkTheme)
    CompositionLocalProvider(LocalAppPalette provides palette) {
        MaterialTheme(
            colorScheme = palette.toColorScheme(darkTheme),
            typography  = AppTypography,
            shapes      = AppShapes,
            content     = content
        )
    }
}
