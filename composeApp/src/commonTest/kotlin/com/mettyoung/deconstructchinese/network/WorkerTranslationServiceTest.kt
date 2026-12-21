package com.mettyoung.deconstructchinese.network

import io.ktor.client.HttpClient
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.respond
import io.ktor.client.engine.mock.toByteArray
import io.ktor.client.request.HttpRequestData
import io.ktor.http.HttpStatusCode
import kotlinx.coroutines.flow.toList
import kotlinx.coroutines.test.runTest
import kotlinx.io.IOException
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull
import kotlin.test.assertTrue

class WorkerTranslationServiceTest {
    private val requests = mutableListOf<HttpRequestData>()

    private fun service(
        body: String,
        status: Int = 200,
        proof: suspend (ByteArray) -> CallerProof? = { CallerProof("X-Test", "proof") }
    ) = WorkerTranslationService(
        client = HttpClient(MockEngine { requests += it; respond(body, HttpStatusCode.fromValue(status)) }),
        proofFor = proof
    )

    private suspend fun failureOf(block: suspend () -> Unit) =
        assertFailsWith<TranslationException> { block() }.failure

    private fun delta(text: String) = "data: {\"choices\":[{\"delta\":{\"content\":\"$text\"}}]}\n\n"

    @Test
    fun sends_the_exact_bytes_that_were_proven() = runTest {
        var proven: ByteArray? = null
        service(delta("Hello") + "data: [DONE]\n\n", proof = { proven = it; CallerProof("X-Test", "proof") })
            .translateStream("你好 \"\\😀", toEnglish = true, useSimplified = false).toList()

        val request = requests.single()
        assertEquals(TRANSLATE_URL, request.url.toString())
        assertEquals("proof", request.headers["X-Test"])
        assertNull(request.headers["Authorization"])
        assertContentEquals(proven, request.body.toByteArray())
        assertEquals(
            """{"mode":"stream","text":"你好 \"\\😀","toEnglish":true,"useSimplified":false,"includeGrammarNote":false}""",
            proven!!.decodeToString()
        )
    }

    @Test
    fun streams_translation_then_pinyin() = runTest {
        val sse = ": keep-alive\n\n" + delta("Hel") + delta("lo|") + delta("||nǐ") + delta(" hǎo") + "data: [DONE]\n\n"
        assertEquals(
            listOf(
                PartialTranslation("Hel"),
                PartialTranslation("Hello"),
                PartialTranslation("Hello", "nǐ"),
                PartialTranslation("Hello", "nǐ hǎo")
            ),
            service(sse).translateStream("你好", toEnglish = true).toList()
        )
    }

    @Test
    fun error_event_mid_stream_fails_after_the_text_so_far() = runTest {
        val seen = mutableListOf<PartialTranslation>()
        val sse = delta("Hel") + "data: {\"error\":{\"code\":\"upstream_error\"}}\n\n"
        assertEquals(
            TranslationFailure.Unexpected,
            failureOf { service(sse).translateStream("你好").collect { seen += it } }
        )
        assertEquals(listOf(PartialTranslation("Hel")), seen)
    }

    @Test
    fun empty_or_unreadable_replies_are_unexpected() = runTest {
        assertEquals(
            TranslationFailure.Unexpected,
            failureOf { service("data: [DONE]\n\n").translateStream("你好").toList() }
        )
        listOf("<html>", "{}", """{"choices":[{"message":{"content":"not json"}}]}""").forEach { body ->
            assertEquals(TranslationFailure.Unexpected, failureOf { service(body).translate("你好") })
        }
    }

    @Test
    fun reads_the_breakdown() = runTest {
        val content = """```json\n{\"traditionalChineseText\":\"你好\",\"translatedText\":\"Hello\",""" +
            """\"phoneticText\":\"nǐ hǎo\",\"vocabulary\":[{\"word\":\"你好\",\"phonetic\":\"nǐ hǎo\",\"meaning\":\"hello\"}]}\n```"""
        val result = service("""{"choices":[{"message":{"role":"assistant","content":"$content"}}]}""")
            .translate("你好", toEnglish = true)
        assertEquals("Hello", result.translatedText)
        assertEquals("你好", result.chineseText)
        assertEquals("你好", result.vocabulary.single().word)
    }

    @Test
    fun worker_errors_become_failures_in_both_calls() = runTest {
        listOf(
            Triple(403, "not_verified", TranslationFailure.NotVerified),
            Triple(413, "text_too_long", TranslationFailure.TextTooLong),
            Triple(429, "rate_limited", TranslationFailure.RateLimited),
            Triple(429, "quota_exceeded", TranslationFailure.QuotaExceeded),
            Triple(503, "unavailable", TranslationFailure.Unavailable),
            Triple(502, "upstream_error", TranslationFailure.Unexpected)
        ).forEach { (status, code, expected) ->
            val service = service("""{"error":{"code":"$code"}}""", status)
            assertEquals(expected, failureOf { service.translate("你好") })
            assertEquals(expected, failureOf { service.translateStream("你好").toList() })
        }
        assertEquals(TranslationFailure.RateLimited, failureOf { service("<html>", 429).translate("你好") })
    }

    @Test
    fun network_failure_is_offline() = runTest {
        val service = WorkerTranslationService(
            client = HttpClient(MockEngine { throw IOException("no route") }),
            proofFor = { CallerProof("X-Test", "proof") }
        )
        assertEquals(TranslationFailure.Offline, failureOf { service.translate("你好") })
        assertEquals(TranslationFailure.Offline, failureOf { service.translateStream("你好").toList() })
    }

    @Test
    fun nothing_is_sent_without_proof_or_when_too_long() = runTest {
        assertEquals(TranslationFailure.NotVerified, failureOf { service("", proof = { null }).translate("你好") })
        assertEquals(
            TranslationFailure.Offline,
            failureOf {
                service("", proof = { throw TranslationException(TranslationFailure.Offline) })
                    .translateStream("你好").toList()
            }
        )
        assertEquals(
            TranslationFailure.TextTooLong,
            failureOf { service("").translate("字".repeat(MAX_TEXT_LENGTH + 1)) }
        )
        assertTrue(requests.isEmpty())
    }

    @Test
    fun messages_never_show_raw_errors() {
        assertEquals("Something went wrong. Please try again.", messageFor(IllegalStateException("{\"raw\":1}")))
        assertEquals(
            "Can't connect. Check your internet and try again.",
            messageFor(TranslationException(TranslationFailure.Offline))
        )
    }
}
