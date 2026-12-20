package ai.nuphos.android.mexerica.about

internal object MexericaAbout {
    private val versionPattern = Regex("[0-9]{1,9}(?:\\.[0-9]{1,9}){0,3}(?:-[A-Za-z0-9]+(?:[.-][A-Za-z0-9]+)*)?")

    fun version(value: String?): String? =
        value?.takeIf { it.length <= 64 && versionPattern.matches(it) }

    fun copyVersion(installed: String?, write: (String) -> Unit): AboutCopyResult {
        val version = version(installed) ?: return AboutCopyResult.unavailable
        return try {
            write(version)
            AboutCopyResult.done
        } catch (_: RuntimeException) {
            AboutCopyResult.failed
        }
    }
}

internal enum class AboutCopyResult { done, unavailable, failed }
