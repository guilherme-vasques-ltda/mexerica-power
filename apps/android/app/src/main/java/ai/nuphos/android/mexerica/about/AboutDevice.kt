package ai.nuphos.android.mexerica.about

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import ai.nuphos.android.BuildConfig

internal fun installedAboutVersion(): String? = MexericaAbout.version(BuildConfig.VERSION_NAME)

internal fun copyInstalledAboutVersion(context: Context, version: String?): AboutCopyResult =
    MexericaAbout.copyVersion(version) { value ->
        val clipboard = checkNotNull(context.getSystemService(ClipboardManager::class.java))
        clipboard.setPrimaryClip(ClipData.newPlainText("Mexerica", value))
    }
