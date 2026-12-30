package ai.nuphos.android.mexerica.home

import android.content.Context
import java.text.Normalizer

enum class SearchFilter { All, Bots, Tasks, Projects, Messages, Inbox }

/** Matching for the Search tab: no difference between accents or letter case, with the matched span to underline. */
object SearchText {
    /** Keep every existing character and append the question at most once. */
    fun addingBergaQuestion(draft: String, question: String): String {
        if (draft.isBlank()) return question
        if (draft.lineSequence().any { it == question }) return draft
        val separator = if (draft.endsWith("\n") || draft.endsWith("\r")) "" else "\n"
        return draft + separator + question
    }

    private val marks = Regex("\\p{Mn}+")

    private fun fold(c: Char): String = marks.replace(Normalizer.normalize(c.toString(), Normalizer.Form.NFD), "").lowercase()

    /** [text] folded, with the index in [text] each folded character came from. */
    private fun folded(text: String): Pair<String, IntArray> {
        val out = StringBuilder()
        val origin = ArrayList<Int>(text.length)
        text.forEachIndexed { index, c -> fold(c).forEach { out.append(it); origin.add(index) } }
        return out.toString() to origin.toIntArray()
    }

    fun normalize(text: String): String = folded(text).first.trim()

    /** Where [query] first appears in [text], as a range of [text]; null when it does not. */
    fun match(text: String, query: String): IntRange? {
        val needle = normalize(query)
        if (needle.isEmpty()) return null
        val (hay, origin) = folded(text)
        val start = hay.indexOf(needle)
        if (start < 0) return null
        return origin[start]..origin[start + needle.length - 1]
    }

    fun matches(query: String, vararg texts: String?): Boolean = texts.any { it != null && match(it, query) != null }
}

/** The last searches, kept on this device only. */
class RecentSearches(context: Context) {
    private val prefs = context.applicationContext.getSharedPreferences("mexerica_home_search", Context.MODE_PRIVATE)

    fun list(): List<String> = prefs.getString(KEY, null)?.split(SEPARATOR)?.filter { it.isNotBlank() }.orEmpty()

    fun add(query: String): List<String> = save(remember(list(), query))

    fun remove(query: String): List<String> = save(list() - query)

    fun clear(): List<String> = save(emptyList())

    private fun save(items: List<String>): List<String> {
        prefs.edit().putString(KEY, items.joinToString(SEPARATOR)).apply()
        return items
    }

    companion object {
        private const val KEY = "recent"
        private const val SEPARATOR = "\u001F"
        const val LIMIT = 8

        /** Newest first, one entry per search whatever its case or accents. */
        fun remember(items: List<String>, query: String): List<String> {
            val text = query.trim().replace(SEPARATOR, " ")
            if (text.isEmpty()) return items
            return (listOf(text) + items.filterNot { SearchText.normalize(it) == SearchText.normalize(text) }).take(LIMIT)
        }
    }
}
