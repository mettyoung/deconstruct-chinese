package com.mettyoung.deconstructchinese.network

// Not supported yet, so the Worker refuses this platform (ADR-0004).
actual suspend fun callerProof(body: ByteArray): CallerProof? = null
