package com.mettyoung.deconstructchinese

import android.os.Build

class AndroidPlatform : Platform {
    override val name: String = "Android ${Build.VERSION.SDK_INT}"
}

actual fun getPlatform(): Platform = AndroidPlatform()

actual val isWebPlatform: Boolean = false

actual val supportsSelectionTranslate: Boolean = true
