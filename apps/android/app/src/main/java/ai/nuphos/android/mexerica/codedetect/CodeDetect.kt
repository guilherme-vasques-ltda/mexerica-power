package ai.nuphos.android.mexerica.codedetect

/** A piece of a message: its words, or code when it has a [language]. */
data class MessagePart(val text: String, val language: String? = null)

private class Found(val start: Int, var end: Int, val language: String)

private val FENCE = shape("""^ {0,3}(`{3,}|~{3,})""")
// Lists, quotes, headings, tables and indented blocks belong to Markdown.
private val MARKDOWN = shape("""^(?: {4}|\t| {0,3}(?:[-*+]\s|\d{1,9}[.)]\s|>|#{1,6}\s|\|))""")
private val ANY_CODE = shape("""[{[<]|[;:=(\t]|,\S|^(?:\$ |[a-z][\w-]* )""", RegexOption.MULTILINE)
private val INDENTED = shape("""\n[ \t]+\S""")
private val STRAY = shape("""^[.,;:]+(?=\s|$)""")
private val TICKS = shape("`+")

/** JSON inside the line, from [at]: whole values with named fields, set apart from the words around. */
private fun jsonAt(text: String, at: Int, lineStart: Int): Pair<Found?, Int> {
    val scan = scanJson(text, at)
    if (scan.status == JsonScan.Status.Unfinished) return null to text.length
    if (scan.status == JsonScan.Status.Invalid) return null to maxOf(scan.end, at + 1)
    val before = if (at == lineStart) ' ' else text[at - 1]
    // "field={…}" counts; the query of a web address does not.
    val word = text.substring(maxOf(lineStart, at - 200), at).takeLastWhile { !it.isWhitespace() }
    val after = text.getOrElse(scan.end) { ' ' }
    val alone = text.substring(lineStart, at).isBlank() && after.isWhitespace()
    val apart = (before.isWhitespace() || before in ":=") && '/' !in word && (after.isWhitespace() || after in ".,;:!?)")
    val found = Found(at, scan.end, "json").takeIf { scan.keys >= (if (alone) 1 else 2) && apart }
    return found to scan.end
}

private val READERS = listOf<Pair<String?, (List<String>, Int) -> LineScan>>(
    "bash" to ::commandLines, "sql" to ::sqlLines, "yaml" to ::yamlLines,
    "csv" to ::csvLines, "tsv" to ::tsvLines, null to ::sourceLines,
)

private class Finder(private val text: String, private val streaming: Boolean) {
    private val lines = text.split('\n')
    private val starts = IntArray(lines.size).also { starts ->
        for (i in 1 until lines.size) starts[i] = starts[i - 1] + lines[i - 1].length + 1
    }
    private val found = mutableListOf<Found>()
    // Each reader stays quiet up to where it last gave up, so no text is read twice by it.
    private var jsonFrom = 0
    private var markupFrom = 0
    private val readFrom = IntArray(READERS.size)

    private fun lineAt(offset: Int, from: Int): Int {
        var i = from
        while (i + 1 < lines.size && starts[i + 1] <= offset) i++
        return i
    }

    private fun blockAt(from: Int): Pair<Int, String>? {
        READERS.forEachIndexed { r, (language, read) ->
            if (from < readFrom[r]) return@forEachIndexed
            val scan = read(lines, from)
            readFrom[r] = scan.next
            if (scan.count > 0) return scan.count to
                (language ?: sourceLanguage(lines.subList(from, from + scan.count).joinToString("\n")))
        }
        return null
    }

    private fun unsettled(line: Int) = streaming && line >= lines.size - 1

    private fun add(item: Found) {
        // While the reply is being written, what touches its end may still change.
        if (streaming && item.end >= text.length) return
        val last = found.lastOrNull()?.takeIf { it.language == item.language }
        val gap = last?.let { text.substring(it.end, item.start) }
        if (gap != null && gap.isBlank() && (item.language != "json" || gap == "\n" || gap == "\r\n")) last.end = item.end
        else found += item
    }

    fun find(): List<Found> {
        var fence = ""
        var math = false
        var i = -1
        while (++i < lines.size) {
            val line = lines[i]
            val marker = FENCE.find(line)?.groupValues?.get(1).orEmpty()
            if (fence.isNotEmpty()) {
                if (marker.startsWith(fence) && line.trim().length == marker.length) fence = ""
                continue
            }
            if (marker.isNotEmpty()) { fence = marker; continue }
            if (line.split("$$").size % 2 == 0) math = !math
            if (math || line.isBlank() || MARKDOWN.isIn(line)) continue
            val start = starts[i]
            var column = 0
            if (line[0] == '<' && start >= markupFrom) {
                val markup = scanMarkup(text, start)
                markupFrom = markup.end
                if (markup.language != null) {
                    add(Found(start, markup.end, markup.language))
                    i = lineAt(markup.end, i)
                    column = markup.end - starts[i]
                }
            }
            if (column == 0 && !line[0].isWhitespace() && line[0] != '{' && line[0] != '[') {
                val block = blockAt(i)
                if (block != null) {
                    val last = i + block.first - 1
                    if (unsettled(last + 1)) break
                    add(Found(start, starts[last] + lines[last].length, block.second))
                    i = last
                    continue
                }
                // Lines still being written may turn out to be one block of code.
                if (unsettled(readFrom.max())) break
            }
            i = findJson(i, column)
        }
        return found
    }

    /** Adds the JSON in line [from] after [startColumn] and in the lines it ends on. Returns the last line read. */
    private fun findJson(from: Int, startColumn: Int): Int {
        var i = from
        var column = startColumn
        // Inside inline code it is already shown as code.
        var ticks = false
        var ticksTo = 0
        while (true) {
            val line = lines[i]
            val open = line.indexOfAny(charArrayOf('{', '['), maxOf(column, jsonFrom - starts[i]))
            if (open < 0) return i
            while (ticksTo < open) if (line[ticksTo++] == '`') ticks = !ticks
            column = open + 1
            if (ticks) continue
            val (json, next) = jsonAt(text, starts[i] + open, starts[i])
            jsonFrom = next
            if (json == null) continue
            add(json)
            val last = lineAt(json.end, i)
            if (last == i) continue
            i = last
            column = 0
            ticks = false
            ticksTo = json.end - starts[i]
        }
    }
}

/**
 * Splits a message into its words and the code in it, by the rule and examples of packages/code-detect.
 * Joined again, the parts are the exact message.
 */
fun detectCode(text: String, streaming: Boolean = false): List<MessagePart> {
    if (!ANY_CODE.isIn(text)) return listOf(MessagePart(text))
    val parts = mutableListOf<MessagePart>()
    var at = 0
    for (found in Finder(text, streaming).find()) {
        if (found.start > at) parts += MessagePart(text.substring(at, found.start))
        parts += MessagePart(text.substring(found.start, found.end), found.language)
        at = found.end
    }
    if (at < text.length || parts.isEmpty()) parts += MessagePart(text.substring(at))
    return parts
}

/** The code with line breaks and indentation. What its author already indented stays as written. */
fun formatCode(language: String, source: String): String = when {
    INDENTED.isIn(source) -> source
    language == "json" -> indentJson(source)
    language == "html" || language == "xml" -> indentMarkup(source, language)
    language == "sql" -> breakSql(source)
    else -> source
}

internal const val DETECTED = "detected-"

/** One part of code as a fence no run of backticks inside it can close. */
internal fun MessagePart.fenced(): String {
    val fence = "`".repeat(maxOf(2, TICKS.findAll(text).maxOfOrNull { it.value.length } ?: 0) + 1)
    return "$fence$DETECTED$language\n$text\n$fence"
}

/**
 * The parts for display: the comma or period right after a block, alone at the start of the next line,
 * would read as a mistake, so it is left out. Empty words go too.
 */
internal fun List<MessagePart>.shown(): List<MessagePart> = mapIndexedNotNull { i, part ->
    if (part.language != null) return@mapIndexedNotNull part
    val words = if (getOrNull(i - 1)?.language != null) part.text.replaceFirst(STRAY, "") else part.text
    if (size == 1) part else MessagePart(words.trim('\n', ' ', '\t', '\r')).takeIf { it.text.isNotEmpty() }
}

/** The parts of a message shown as typed, or the whole text when code is not looked for. */
internal fun shownParts(text: String, finds: Boolean): List<MessagePart> = if (finds) detectCode(text).shown() else listOf(MessagePart(text))

/** The message in Markdown, with a fence named detected-<language> around each part found. */
fun fenceDetectedCode(text: String, streaming: Boolean = false): String {
    val parts = detectCode(text, streaming)
    if (parts.all { it.language == null }) return text
    return parts.shown().joinToString("\n\n") { if (it.language == null) it.text else it.fenced() }
}
