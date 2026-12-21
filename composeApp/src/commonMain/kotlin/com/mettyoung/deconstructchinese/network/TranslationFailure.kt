package com.mettyoung.deconstructchinese.network

/** Same limit as the Worker, which counts UTF-16 units too. */
const val MAX_TEXT_LENGTH = 1_000

sealed interface TranslationFailure {
    data object TextTooLong : TranslationFailure
    data object NotVerified : TranslationFailure
    data object RateLimited : TranslationFailure
    data object QuotaExceeded : TranslationFailure
    data object Unavailable : TranslationFailure
    data object Offline : TranslationFailure
    data object Unexpected : TranslationFailure
}

/** Flows fail by exception, so this carries the typed failure as far as the ViewModels. */
class TranslationException(
    val failure: TranslationFailure,
    cause: Throwable? = null
) : Exception(failure.toString(), cause)

/** [code] is the Worker's `error.code`. */
fun failureFor(status: Int, code: String?): TranslationFailure = when (status) {
    403 -> TranslationFailure.NotVerified
    413 -> TranslationFailure.TextTooLong
    429 -> if (code == "quota_exceeded") TranslationFailure.QuotaExceeded else TranslationFailure.RateLimited
    503 -> TranslationFailure.Unavailable
    else -> TranslationFailure.Unexpected
}

fun messageFor(error: Throwable): String =
    messageFor((error as? TranslationException)?.failure ?: TranslationFailure.Unexpected)

fun messageFor(failure: TranslationFailure): String = when (failure) {
    TranslationFailure.TextTooLong -> "That's too long. Try up to 1,000 characters at a time."
    TranslationFailure.NotVerified -> "Couldn't verify this app. Install or update it from Google Play."
    TranslationFailure.RateLimited -> "Too many requests. Wait a moment and try again."
    TranslationFailure.QuotaExceeded -> "You've reached today's translation limit. Please try again tomorrow."
    TranslationFailure.Unavailable -> "Translation is unavailable right now. Please try again later."
    TranslationFailure.Offline -> "Can't connect. Check your internet and try again."
    TranslationFailure.Unexpected -> "Something went wrong. Please try again."
}
