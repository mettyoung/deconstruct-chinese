package com.mettyoung.deconstructchinese

interface Platform {
    val name: String
}

expect fun getPlatform(): Platform

expect val isWebPlatform: Boolean

/** Android PROCESS_TEXT popup (TranslatePopupActivity). FR3 shows a tip for it. */
expect val supportsSelectionTranslate: Boolean
