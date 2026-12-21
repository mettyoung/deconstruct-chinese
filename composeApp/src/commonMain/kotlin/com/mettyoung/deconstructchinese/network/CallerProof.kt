package com.mettyoung.deconstructchinese.network

/** Request header that shows the Worker this call comes from the real app (ADR-0004). */
data class CallerProof(val header: String, val value: String)

/**
 * Proof for this exact [body], or null where the platform has none (everything but Android).
 * @throws TranslationException when the platform should have one but couldn't get it.
 */
expect suspend fun callerProof(body: ByteArray): CallerProof?
