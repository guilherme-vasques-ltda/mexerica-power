package ai.nuphos.android.mexerica

internal object PluginsCopy {
    const val NAME = "Mexerica Plugins"

    private val legacyName = Regex(
        """(?<![A-Za-z0-9_./-])Composio(?:(?![A-Za-z0-9_/-]|\.[A-Za-z0-9_])|(?=-managed\b))"""
    )

    fun errorMessage(message: String): String = legacyName.replace(message, NAME)
}
