package com.mettyoung.deconstructchinese

/** Compile-time feature switches. See docs/specs/fr2-hide-speech-to-text.md. */
object FeatureFlags {
    /**
     * Hold-to-record speech input. Off: Android never requests RECORD_AUDIO at runtime and
     * desktop has no recognizer. Re-enable checklist is in the FR2 spec.
     */
    const val SPEECH_INPUT = false
}

fun isSpeechInputAvailable(
    flagEnabled: Boolean = FeatureFlags.SPEECH_INPUT,
    isWeb: Boolean = isWebPlatform,
): Boolean = flagEnabled && !isWeb
