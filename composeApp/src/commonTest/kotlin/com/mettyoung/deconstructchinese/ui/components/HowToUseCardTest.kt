package com.mettyoung.deconstructchinese.ui.components

import com.mettyoung.deconstructchinese.model.TranslationState
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/** FR3 how-to-use card — AC1–AC4 (docs/specs/fr3-how-to-use-card.md). */
class HowToUseCardTest {

    @Test
    fun shown_inEmptyIdleState_whenNotDismissed() {
        assertTrue(shouldShowHowToUse(dismissed = false, inputText = "", state = TranslationState.Idle))
    }

    @Test
    fun hidden_onceDismissed() {
        assertFalse(shouldShowHowToUse(dismissed = true, inputText = "", state = TranslationState.Idle))
    }

    @Test
    fun hidden_whileTyping() {
        assertFalse(shouldShowHowToUse(dismissed = false, inputText = "你好", state = TranslationState.Idle))
    }

    @Test
    fun whitespaceInput_countsAsEmpty() {
        assertTrue(shouldShowHowToUse(dismissed = false, inputText = "  \n", state = TranslationState.Idle))
    }

    @Test
    fun hidden_whenNotIdle() {
        assertFalse(shouldShowHowToUse(dismissed = false, inputText = "", state = TranslationState.Loading))
        assertFalse(shouldShowHowToUse(dismissed = false, inputText = "", state = TranslationState.Error("x")))
    }

    @Test
    fun selectionTip_onlyWhenSupported() {
        val withPopup = howToUseTips(supportsSelectionTranslate = true)
        val without = howToUseTips(supportsSelectionTranslate = false)
        assertTrue(SELECTION_TIP in withPopup)
        assertFalse(SELECTION_TIP in without)
        assertEquals(4, without.size)
        assertEquals(5, withPopup.size)
    }
}
