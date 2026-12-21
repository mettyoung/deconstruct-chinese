package com.mettyoung.deconstructchinese.viewmodel

import com.mettyoung.deconstructchinese.model.TranslationResult
import com.mettyoung.deconstructchinese.model.TranslationState
import com.mettyoung.deconstructchinese.network.PartialTranslation
import com.mettyoung.deconstructchinese.network.TranslationException
import com.mettyoung.deconstructchinese.network.TranslationFailure
import com.mettyoung.deconstructchinese.network.TranslationService
import com.mettyoung.deconstructchinese.network.messageFor
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import kotlin.test.AfterTest
import kotlin.test.BeforeTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs

/** On desktop only: the ViewModel needs the platform's audio player and settings. */
@OptIn(ExperimentalCoroutinesApi::class)
class TranslationCancellationTest {
    private val dispatcher = StandardTestDispatcher()

    @BeforeTest
    fun setUp() = Dispatchers.setMain(dispatcher)

    @AfterTest
    fun tearDown() = Dispatchers.resetMain()

    private class FakeService(val stream: Flow<PartialTranslation>) : TranslationService {
        override suspend fun translate(
            text: String,
            toEnglish: Boolean,
            useSimplified: Boolean,
            includeGrammarNote: Boolean
        ): TranslationResult = throw TranslationException(TranslationFailure.QuotaExceeded)

        override fun translateStream(text: String, toEnglish: Boolean, useSimplified: Boolean) = stream
    }

    private val hanging = FakeService(flow { awaitCancellation() })

    @Test
    fun typing_again_never_shows_an_error() = runTest(dispatcher) {
        val viewModel = TranslatorViewModel(hanging)
        viewModel.onInputTextChange("hello")
        advanceTimeBy(801)
        assertEquals(TranslationState.Loading, viewModel.translationState.value)

        viewModel.onInputTextChange("hello there")
        runCurrent()
        assertEquals(TranslationState.Idle, viewModel.translationState.value)
    }

    @Test
    fun emptying_the_input_stops_loading() = runTest(dispatcher) {
        val viewModel = TranslatorViewModel(hanging)
        viewModel.onInputTextChange("hello")
        advanceTimeBy(801)
        viewModel.onInputTextChange("")
        runCurrent()
        assertEquals(TranslationState.Idle, viewModel.translationState.value)
    }

    @Test
    fun failures_show_their_message_in_both_view_models() = runTest(dispatcher) {
        val offline = FakeService(flow { throw TranslationException(TranslationFailure.Offline) })
        val expected = TranslationState.Error(messageFor(TranslationFailure.Offline))

        val main = TranslatorViewModel(offline)
        main.onInputTextChange("hello")
        advanceTimeBy(801)
        assertEquals(expected, main.translationState.value)

        val popup = TranslatorPopupViewModel(offline, useSimplified = true)
        popup.translate("你好")
        runCurrent()
        assertEquals(expected, popup.translationState.value)
    }

    @Test
    fun a_failed_breakdown_keeps_the_streamed_translation() = runTest(dispatcher) {
        val popup = TranslatorPopupViewModel(
            FakeService(flow { emit(PartialTranslation("Hello", "nǐ hǎo")) }),
            useSimplified = true
        )
        popup.translate("你好")
        runCurrent()
        val state = assertIs<TranslationState.Success>(popup.translationState.value)
        assertEquals("Hello", state.result.translatedText)
        assertEquals(false, state.vocabLoading)
    }
}
