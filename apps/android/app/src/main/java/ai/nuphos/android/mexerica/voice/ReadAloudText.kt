package ai.nuphos.android.mexerica.voice

/** What a reply sounds like when read aloud, and who reads it. Kept free of Android so it is tested alone. */
object ReadAloudText {
    /** One request carries at most this much; the server refuses more. */
    const val CHUNK = 3800
    const val DEVICE = "device"

    /**
     * A provider only while the server reads with it and the person's key for it works. Otherwise the
     * phone's own voice, never a paid provider nobody picked.
     */
    fun voice(chosen: String, offered: VoiceCapabilities?, keys: List<VoiceKey>): String =
        if (chosen != DEVICE && offered != null && chosen in offered.tts && keys.any { it.provider == chosen && it.working }) chosen
        else DEVICE

    /**
     * Whether a reply goes on with the phone's voice after the server refused its provider, as it does
     * from the day a provider stops reading aloud. A preview keeps its voice and shows the error instead.
     */
    fun goesOnWithDevice(code: String?, preview: Boolean): Boolean = !preview && code == "not_found"

    private val rules = listOf(
        Regex("(?m)^(?: {0,3}> ?)+") to "",
        Regex("(?m)^ {0,3}(`{3,}|~{3,})[^\\n]*\\n[\\s\\S]*?(?:^ {0,3}\\1[`~]*[ \\t]*$|(?![\\s\\S]))") to "",
        Regex("(^|\\n[ \\t]*\\n)(?:(?: {4}|\\t)[^\\n]*(?:\\n|$))+") to "$1",
        Regex("```[\\s\\S]*?```") to " ",
        Regex("`([^`]*)`") to "$1",
        Regex("!\\[[^\\]]*]\\([^)]*\\)") to " ",
        Regex("\\[([^\\]]*)]\\([^)]*\\)") to "$1",
        Regex("(?m)^\\s{0,3}(#{1,6}|>|[-*+]|\\d+\\.)\\s+") to "",
        Regex("(?:[*_]|~~){1,3}((?:[^*_~]|(?<!~)~(?!~))+)(?:[*_]|~~){1,3}") to "$1",
        Regex("\\|") to " ",
        Regex("[ \\t]+") to " ",
        Regex("\\n{2,}") to "\n",
    )

    /** Markdown reduced to what is worth hearing: no code blocks, links read by their text. */
    fun speakable(markdown: String): String = rules.fold(markdown) { text, (regex, with) -> regex.replace(text, with) }.trim()

    /** Splits text at sentence ends so each part fits one request. */
    fun chunks(text: String, size: Int = CHUNK): List<String> {
        val parts = mutableListOf<String>()
        var rest = text
        while (rest.length > size) {
            val window = rest.substring(0, size)
            val cut = listOf(". ", "\n", "? ", "! ").maxOf { window.lastIndexOf(it) }
            val end = if (cut > size / 2) cut + 1 else if (rest[size - 1].isHighSurrogate()) size - 1 else size
            parts += rest.substring(0, end).trim()
            rest = rest.substring(end)
        }
        if (rest.isNotBlank()) parts += rest.trim()
        return parts
    }
}
