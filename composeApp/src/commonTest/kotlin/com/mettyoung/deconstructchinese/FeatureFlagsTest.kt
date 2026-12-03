package com.mettyoung.deconstructchinese

import kotlin.test.Test
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/** FR2 hide speech-to-text — AC1, AC2 (docs/specs/fr2-hide-speech-to-text.md). */
class FeatureFlagsTest {

    @Test
    fun speechInput_hiddenByDefault() {
        assertFalse(FeatureFlags.SPEECH_INPUT)
        assertFalse(isSpeechInputAvailable())
    }

    @Test
    fun speechInput_availableWhenFlagOnAndNotWeb() {
        assertTrue(isSpeechInputAvailable(flagEnabled = true, isWeb = false))
    }

    @Test
    fun speechInput_neverAvailableOnWeb() {
        assertFalse(isSpeechInputAvailable(flagEnabled = true, isWeb = true))
        assertFalse(isSpeechInputAvailable(flagEnabled = false, isWeb = true))
    }
}
