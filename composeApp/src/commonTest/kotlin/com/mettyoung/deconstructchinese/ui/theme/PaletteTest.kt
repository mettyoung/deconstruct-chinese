package com.mettyoung.deconstructchinese.ui.theme

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/** FR1 dark mode — acceptance criteria AC1–AC5 (docs/specs/fr1-dark-mode.md). */
class PaletteTest {

    private val palettes = mapOf("light" to LightPalette, "dark" to DarkPalette)

    /** WCAG 2.x contrast ratio. Color.luminance() is the sRGB relative luminance. */
    private fun contrast(a: Color, b: Color): Float {
        val la = a.luminance()
        val lb = b.luminance()
        return (maxOf(la, lb) + 0.05f) / (minOf(la, lb) + 0.05f)
    }

    private fun assertContrast(min: Float, fg: Color, bg: Color, label: String) {
        val ratio = contrast(fg, bg)
        assertTrue(ratio >= min, "$label contrast $ratio < $min")
    }

    @Test
    fun paletteFor_selectsByDarkFlag() {
        assertEquals(LightPalette, paletteFor(dark = false))
        assertEquals(DarkPalette, paletteFor(dark = true))
    }

    @Test
    fun bodyText_meetsAA_onAllContainers() {
        palettes.forEach { (name, p) ->
            listOf("background" to p.background, "surface" to p.surface, "card" to p.card).forEach { (bgName, bg) ->
                assertContrast(4.5f, p.textPrimary, bg, "$name textPrimary/$bgName")
                assertContrast(4.5f, p.textSecondary, bg, "$name textSecondary/$bgName")
            }
        }
    }

    @Test
    fun onColors_meetLargeTextThreshold() {
        palettes.forEach { (name, p) ->
            assertContrast(3f, p.onPrimary, p.primary, "$name onPrimary/primary")
            assertContrast(3f, p.onAccent, p.accent, "$name onAccent/accent")
        }
    }

    @Test
    fun errorText_meetsAA() {
        palettes.forEach { (name, p) ->
            assertContrast(4.5f, p.errorTitle, p.errorContainer, "$name errorTitle")
            assertContrast(4.5f, p.errorBody, p.errorContainer, "$name errorBody")
        }
    }

    @Test
    fun backgrounds_matchThemeBrightness() {
        assertTrue(DarkPalette.background.luminance() < 0.05f, "dark background not dark")
        assertTrue(LightPalette.background.luminance() > 0.8f, "light background not light")
    }
}
