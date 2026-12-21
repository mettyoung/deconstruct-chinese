package com.mettyoung.deconstructchinese.network

import com.mettyoung.deconstructchinese.model.Language
import com.mettyoung.deconstructchinese.model.TranslationResult
import com.mettyoung.deconstructchinese.model.VocabularyItem
import io.ktor.client.HttpClient
import io.ktor.client.plugins.HttpTimeout
import io.ktor.client.plugins.logging.LogLevel
import io.ktor.client.plugins.logging.Logging
import io.ktor.client.request.HttpRequestBuilder
import io.ktor.client.request.header
import io.ktor.client.request.preparePost
import io.ktor.client.request.setBody
import io.ktor.client.statement.HttpResponse
import io.ktor.client.statement.bodyAsChannel
import io.ktor.client.statement.bodyAsText
import io.ktor.http.ContentType
import io.ktor.http.content.ByteArrayContent
import io.ktor.http.isSuccess
import io.ktor.util.date.getTimeMillis
import io.ktor.utils.io.readUTF8Line
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.flow
import kotlinx.io.IOException
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

/** Not a secret. Installed apps depend on it, so it can't change without a release. */
const val TRANSLATE_URL = "https://translate.mettyoung.com/v1/translate"

/**
 * Translates through our Worker (`worker/`), which holds the provider key, the model and
 * the prompts. Fails with [TranslationException] only.
 */
class WorkerTranslationService(
    private val client: HttpClient = sharedClient,
    private val baseUrl: String = TRANSLATE_URL,
    private val proofFor: suspend (ByteArray) -> CallerProof? = ::callerProof
) : TranslationService {

    override suspend fun translate(
        text: String,
        toEnglish: Boolean,
        useSimplified: Boolean,
        includeGrammarNote: Boolean
    ): TranslationResult = try {
        val request = WorkerRequest("full", text, toEnglish, useSimplified, includeGrammarNote)
        val reply = client.preparePost(baseUrl) { prove(request) }.execute { response ->
            response.requireSuccess()
            response.bodyAsText()
        }
        val content = json.decodeFromString<FullReply>(reply).choices.firstOrNull()?.message?.content
            ?: throw TranslationException(TranslationFailure.Unexpected)
        parseBreakdown(content, text, toEnglish, useSimplified)
    } catch (e: CancellationException) {
        throw e
    } catch (e: Exception) {
        throw e.toTranslationException()
    }

    override fun translateStream(
        text: String,
        toEnglish: Boolean,
        useSimplified: Boolean
    ): Flow<PartialTranslation> = flow {
        val startedAt = getTimeMillis()
        val request = WorkerRequest("stream", text, toEnglish, useSimplified, includeGrammarNote = false)
        client.preparePost(baseUrl) { prove(request) }.execute { response ->
            response.requireSuccess()
            val channel = response.bodyAsChannel()
            val received = StringBuilder()
            while (true) {
                val line = channel.readUTF8Line() ?: break
                if (!line.startsWith("data:")) continue
                val payload = line.removePrefix("data:").trim()
                if (payload.isEmpty()) continue
                if (payload == "[DONE]") break
                val chunk = json.decodeFromString<StreamChunk>(payload)
                // The provider can fail after the reply has started, under HTTP 200.
                if (chunk.error != null) throw TranslationException(TranslationFailure.Unexpected)
                val delta = chunk.choices.firstOrNull()?.delta?.content
                if (delta.isNullOrEmpty()) continue
                if (received.isEmpty()) println("[Translation] first text after ${getTimeMillis() - startedAt}ms")
                received.append(delta)
                emit(parsePartial(received.toString()))
            }
            if (received.isBlank()) throw TranslationException(TranslationFailure.Unexpected)
        }
    }.catch { throw it.toTranslationException() }

    private suspend fun HttpRequestBuilder.prove(request: WorkerRequest) {
        if (request.text.length > MAX_TEXT_LENGTH) throw TranslationException(TranslationFailure.TextTooLong)
        // The proof covers these exact bytes, so they are what gets sent.
        val body = json.encodeToString(WorkerRequest.serializer(), request).encodeToByteArray()
        val proof = proofFor(body) ?: throw TranslationException(TranslationFailure.NotVerified)
        header(proof.header, proof.value)
        setBody(ByteArrayContent(body, ContentType.Application.Json))
    }

    private suspend fun HttpResponse.requireSuccess() {
        if (status.isSuccess()) return
        val code = runCatching { json.decodeFromString<ErrorReply>(bodyAsText()).error?.code }.getOrNull()
        throw TranslationException(failureFor(status.value, code))
    }

    private companion object {
        val json = Json {
            ignoreUnknownKeys = true
            isLenient = true
        }

        // One HttpClient for the whole process: connection pool + TLS session
        // survive across popup launches and avoid a fresh handshake per call.
        val sharedClient: HttpClient by lazy {
            HttpClient {
                install(HttpTimeout) {
                    requestTimeoutMillis = 120_000
                    connectTimeoutMillis = 15_000
                    socketTimeoutMillis = 120_000
                }
                // Method, address and status only: headers hold the caller proof.
                install(Logging) { level = LogLevel.INFO }
            }
        }

        fun Throwable.toTranslationException(): TranslationException = when (this) {
            is TranslationException -> this
            is IOException -> TranslationException(TranslationFailure.Offline, this)
            else -> TranslationException(TranslationFailure.Unexpected, this)
        }

        /** `<translation>|||<pinyin>`: the translation shows while it arrives, then the pinyin. */
        fun parsePartial(received: String): PartialTranslation {
            val parts = received.split("|||", limit = 2)
            return PartialTranslation(
                translation = parts[0].trimEnd('|', '\n', ' '),
                pinyin = parts.getOrNull(1)?.trim().orEmpty()
            )
        }

        fun parseBreakdown(
            content: String,
            originalText: String,
            toEnglish: Boolean,
            useSimplified: Boolean
        ): TranslationResult {
            val cleaned = content.trim().removePrefix("```json").removePrefix("```").removeSuffix("```").trim()
            val parsed = json.decodeFromString<Breakdown>(cleaned)
            val chinese = if (useSimplified) Language.CHINESE_SIMPLIFIED else Language.CHINESE_TRADITIONAL
            return TranslationResult(
                originalText = originalText,
                translatedText = parsed.translatedText,
                chineseText = if (toEnglish) parsed.traditionalChineseText else parsed.translatedText,
                phoneticText = parsed.phoneticText,
                grammarNote = parsed.grammarNote,
                vocabulary = parsed.vocabulary.map {
                    VocabularyItem(it.word, it.phonetic, it.meaning, simplified = it.simplified)
                },
                sourceLanguage = if (toEnglish) chinese else Language.ENGLISH,
                targetLanguage = if (toEnglish) Language.ENGLISH else chinese
            )
        }
    }
}

/** No defaults: the Worker requires every field, and refuses any other. */
@Serializable
private data class WorkerRequest(
    val mode: String,
    val text: String,
    val toEnglish: Boolean,
    val useSimplified: Boolean,
    val includeGrammarNote: Boolean
)

@Serializable
private data class FullReply(val choices: List<Choice> = emptyList()) {
    @Serializable
    data class Choice(val message: Content? = null)
}

@Serializable
private data class StreamChunk(val choices: List<Choice> = emptyList(), val error: ErrorCode? = null) {
    @Serializable
    data class Choice(val delta: Content? = null)
}

@Serializable
private data class Content(val content: String? = null)

@Serializable
private data class ErrorReply(val error: ErrorCode? = null)

@Serializable
private data class ErrorCode(val code: String? = null)

@Serializable
private data class Breakdown(
    val traditionalChineseText: String = "",
    val translatedText: String,
    val phoneticText: String,
    val grammarNote: String = "",
    val vocabulary: List<Word>
) {
    @Serializable
    data class Word(
        val word: String,
        val simplified: String? = null,
        val phonetic: String,
        val meaning: String
    )
}
