package com.mettyoung.deconstructchinese.storage

import com.russhwolf.settings.MapSettings
import kotlin.test.Test
import kotlin.test.assertEquals

class LegacyApiKeyTest {
    @Test
    fun removes_only_the_stored_key_and_can_repeat() {
        val settings = MapSettings("qwen_api_key" to "old", "use_simplified" to true)
        repeat(2) { removeLegacyApiKey(settings) }
        assertEquals(setOf("use_simplified"), settings.keys)
    }
}
