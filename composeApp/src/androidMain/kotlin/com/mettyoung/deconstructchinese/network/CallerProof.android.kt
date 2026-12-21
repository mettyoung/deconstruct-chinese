package com.mettyoung.deconstructchinese.network

import com.google.android.play.core.integrity.IntegrityManagerFactory
import com.google.android.play.core.integrity.StandardIntegrityException
import com.google.android.play.core.integrity.StandardIntegrityManager.PrepareIntegrityTokenRequest
import com.google.android.play.core.integrity.StandardIntegrityManager.StandardIntegrityTokenProvider
import com.google.android.play.core.integrity.StandardIntegrityManager.StandardIntegrityTokenRequest
import com.google.android.play.core.integrity.model.StandardIntegrityErrorCode
import com.mettyoung.deconstructchinese.BuildConfig
import com.mettyoung.deconstructchinese.audio.AppContext
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withTimeoutOrNull
import java.security.MessageDigest

actual suspend fun callerProof(body: ByteArray): CallerProof? {
    // Only debug builds can have one: Play can't vouch for an app it didn't install.
    if (BuildConfig.DEV_TOKEN.isNotEmpty()) return CallerProof("X-Dev-Token", BuildConfig.DEV_TOKEN)
    return CallerProof("X-Integrity-Token", PlayIntegrity.token(sha256Hex(body)))
}

internal fun sha256Hex(bytes: ByteArray): String =
    MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }

/** Play Integrity, standard requests: a slow preparation once, then a quick token per call. */
object PlayIntegrity {
    /** The `deconstruct-chinese` Google Cloud project. Not a secret. */
    private const val CLOUD_PROJECT_NUMBER = 1018012941320L
    private const val TIMEOUT_MS = 30_000L

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private val mutex = Mutex()
    private var provider: StandardIntegrityTokenProvider? = null

    /** Prepares early so the first translation doesn't wait. A failure shows up on that call. */
    fun warmUp() {
        if (BuildConfig.DEV_TOKEN.isNotEmpty()) return
        scope.launch { runCatching { provider() } }
    }

    suspend fun token(requestHash: String): String = try {
        withTimeoutOrNull(TIMEOUT_MS) {
            val current = provider()
            try {
                request(current, requestHash)
            } catch (e: StandardIntegrityException) {
                if (e.errorCode != StandardIntegrityErrorCode.INTEGRITY_TOKEN_PROVIDER_INVALID) throw e
                request(provider(expired = current), requestHash)
            }
        } ?: throw TranslationException(TranslationFailure.Offline)
    } catch (e: StandardIntegrityException) {
        println("[PlayIntegrity] error ${e.errorCode}")
        throw TranslationException(failureForIntegrity(e.errorCode), e)
    }

    private suspend fun request(provider: StandardIntegrityTokenProvider, requestHash: String): String =
        provider.request(StandardIntegrityTokenRequest.builder().setRequestHash(requestHash).build())
            .await()
            .token()

    /** [expired] is replaced once, even when several calls find it expired together. */
    private suspend fun provider(expired: StandardIntegrityTokenProvider? = null): StandardIntegrityTokenProvider =
        mutex.withLock {
            provider?.takeIf { it !== expired } ?: IntegrityManagerFactory.createStandard(AppContext.get())
                .prepareIntegrityToken(
                    PrepareIntegrityTokenRequest.builder().setCloudProjectNumber(CLOUD_PROJECT_NUMBER).build()
                )
                .await()
                .also { provider = it }
        }
}

/** Anything not known to be temporary means Play can't vouch for this install. */
internal fun failureForIntegrity(errorCode: Int): TranslationFailure = when (errorCode) {
    StandardIntegrityErrorCode.NETWORK_ERROR -> TranslationFailure.Offline
    StandardIntegrityErrorCode.TOO_MANY_REQUESTS -> TranslationFailure.RateLimited
    StandardIntegrityErrorCode.GOOGLE_SERVER_UNAVAILABLE,
    StandardIntegrityErrorCode.CLIENT_TRANSIENT_ERROR,
    StandardIntegrityErrorCode.INTERNAL_ERROR,
    StandardIntegrityErrorCode.CANNOT_BIND_TO_SERVICE -> TranslationFailure.Unavailable
    else -> TranslationFailure.NotVerified
}
