package ai.nuphos.android.mexerica.codedetect

/**
 * Compiles a pattern of packages/code-detect so it means the same here as on Desktop: word characters and
 * digits are ASCII only, and a bracket or brace is itself unless the pattern says otherwise.
 */
internal fun shape(pattern: String, vararg options: RegexOption): Regex {
    val out = StringBuilder()
    var inClass = false
    var i = 0
    while (i < pattern.length) {
        val char = pattern[i]
        val next = pattern.getOrNull(i + 1)
        when {
            char == '\\' && next == 'w' -> { out.append(if (inClass) WORD else "[$WORD]"); i++ }
            char == '\\' && next == 'd' -> { out.append(if (inClass) "0-9" else "[0-9]"); i++ }
            char == '\\' && next == 'b' -> { out.append("(?:(?<![$WORD])(?=[$WORD])|(?<=[$WORD])(?![$WORD]))"); i++ }
            char == '\\' -> { out.append(char).append(next); i++ }
            inClass && char == ']' -> { inClass = false; out.append(char) }
            inClass && char in "[{}&" -> out.append('\\').append(char)
            inClass -> out.append(char)
            char == '[' -> {
                inClass = true
                out.append(char)
                if (next == '^') { out.append(next); i++ }
            }
            char == '{' -> {
                val count = QUANTIFIER.find(pattern, i)?.takeIf { it.range.first == i }?.value
                if (count == null) out.append("\\{") else { out.append(count); i += count.length - 1 }
            }
            char == '}' -> out.append("\\}")
            else -> out.append(char)
        }
        i++
    }
    return Regex(out.toString(), options.toSet())
}

private const val WORD = "A-Za-z0-9_"
private val QUANTIFIER = Regex("\\{[0-9]+(?:,[0-9]*)?\\}")

internal fun Regex.isIn(text: String) = containsMatchIn(text)

/** The match that starts exactly at [index]. */
internal fun Regex.startingAt(text: String, index: Int): String? = matchAt(text, index)?.value

internal fun wordSet(list: String) = list.split(' ').toHashSet()

/** How many lines were recognized, and where to try again when none were. */
internal class LineScan(val count: Int, val next: Int)
