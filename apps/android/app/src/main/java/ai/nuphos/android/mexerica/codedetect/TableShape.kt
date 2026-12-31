package ai.nuphos.android.mexerica.codedetect

private const val MAX_LINE = 2000
private val HEADER_CELL = Regex("""^"?[\p{L}_][^"]{0,39}"?$""")
// A number, a date, a time, an amount, an e-mail, an address or a yes or no: what a table's column holds.
private val TYPED = shape(
    """^"?(?:[-+]?(?:[A-Z]{0,3}[$€£] ?)?\d[\d.,]*%?|\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}(?:[T ][\d:.]+Z?)?|\d{1,2}:\d{2}(?::\d{2})?|[^\s@"]+@[^\s@"]+\.\w+|https?:\/\/\S+|true|false)"?$""",
    RegexOption.IGNORE_CASE,
)
private val QUOTED = shape("\"[^\"]*\"")
private val SENTENCE_COMMA = shape("[,;] ")

/** The cells of one line, or null when a quote stays open. */
private fun cells(line: String, separator: Char): List<String>? {
    val out = mutableListOf<String>()
    var quoted = false
    var from = 0
    line.forEachIndexed { i, char ->
        if (char == '"') quoted = !quoted
        else if (char == separator && !quoted) { out += line.substring(from, i); from = i + 1 }
    }
    if (quoted) return null
    out += line.substring(from)
    return out
}

private fun readRow(written: String?, separator: Char): List<String>? {
    val line = written?.removeSuffix("\r") ?: return null
    // A sentence puts a space after its commas; a table does not.
    if (line.isBlank() || line.length > MAX_LINE) return null
    if (separator != '\t' && SENTENCE_COMMA.isIn(QUOTED.replace(line, "\"\""))) return null
    return cells(line, separator)
}

private fun headerOf(line: String, separator: Char): List<String>? = readRow(line, separator)?.takeIf { header ->
    header.size >= (if (separator == '\t') 2 else 3) && header.all { HEADER_CELL.isIn(it) } && header.toSet().size == header.size
}

private fun rowsOf(lines: List<String>, from: Int, separator: Char): Int {
    fun read(i: Int) = readRow(lines.getOrNull(i), separator)
    val header = headerOf(lines[from], separator) ?: return 0
    val first = listOf(read(from + 1), read(from + 2)).map { if (it?.size == header.size) it else return 0 }
    // Decided by the first rows alone, so a table being written never goes back to text.
    val typed = header.indices.any { column -> first.all { TYPED.isIn(it[column]) } }
    if (!typed && !(separator == '\t' && header.size >= 3)) return 0
    var end = from + 3
    while (end < lines.size && read(end)?.size == header.size) end++
    return end - from
}

/** How many lines from [from] are one table of values set apart by one of [separators], if any. */
private fun tableLines(lines: List<String>, from: Int, separators: String): LineScan {
    for (separator in separators) {
        val count = rowsOf(lines, from, separator)
        if (count > 0) return LineScan(count, from + count)
    }
    // While its first rows are still being written, a header alone is not yet decided.
    val undecided = lines.size - from < 4 && separators.any { headerOf(lines[from], it) != null }
    return LineScan(0, if (undecided) lines.size else from + 1)
}

internal fun csvLines(lines: List<String>, from: Int) = tableLines(lines, from, ",;")
internal fun tsvLines(lines: List<String>, from: Int) = tableLines(lines, from, "\t")
