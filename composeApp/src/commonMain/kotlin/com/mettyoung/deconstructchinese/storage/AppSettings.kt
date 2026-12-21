package com.mettyoung.deconstructchinese.storage

import com.russhwolf.settings.Settings
import com.russhwolf.settings.set

object AppSettings {
    private val settings: Settings = Settings()
    private const val KEY_USE_SIMPLIFIED = "use_simplified"
    private const val KEY_HOW_TO_USE_DISMISSED = "how_to_use_dismissed"

    init {
        removeLegacyApiKey(settings)
    }

    var useSimplified: Boolean
        get() = settings.getBoolean(KEY_USE_SIMPLIFIED, false)
        set(value) {
            settings[KEY_USE_SIMPLIFIED] = value
        }

    var howToUseDismissed: Boolean
        get() = settings.getBoolean(KEY_HOW_TO_USE_DISMISSED, false)
        set(value) {
            settings[KEY_HOW_TO_USE_DISMISSED] = value
        }
}

/** Builds before June 2026 could store a provider key. The app no longer uses one (FR4). */
internal fun removeLegacyApiKey(settings: Settings) = settings.remove("qwen_api_key")

