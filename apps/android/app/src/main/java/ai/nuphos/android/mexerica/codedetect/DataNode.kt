package ai.nuphos.android.mexerica.codedetect

/** Data as it was written: numbers stay text, names may repeat and keep their order. */
internal sealed interface DataNode {
    /** [bare] is a value written without quotes. */
    data class Value(val text: String, val bare: Boolean = false) : DataNode
    data class Items(val items: List<DataNode>, val of: String? = null) : DataNode
    data class Group(val entries: List<Pair<String, DataNode>>) : DataNode
}

internal val DataNode.size: Int
    get() = when (this) {
        is DataNode.Value -> 0
        is DataNode.Items -> items.size
        is DataNode.Group -> entries.size
    }

/** Where each JSON value of the block starts, or nothing when any of it is not JSON. */
private fun jsonStarts(source: String): List<Int> {
    val starts = mutableListOf<Int>()
    var at = 0
    while (true) {
        while (at < source.length && source[at].isWhitespace()) at++
        if (at >= source.length) return starts
        if (source[at] != '{' && source[at] != '[') return emptyList()
        val scan = scanJson(source, at)
        if (scan.status != JsonScan.Status.Ok) return emptyList()
        starts += at
        at = scan.end
    }
}

internal fun isJson(source: String) = jsonStarts(source).isNotEmpty()

/** Reads text already known to be JSON. */
private class JsonReader(private val source: String, private var at: Int) {
    private fun skip() { while (source[at].isWhitespace() || source[at] == ',' || source[at] == ':') at++ }

    private fun word(): String {
        val out = StringBuilder()
        at++
        while (source[at] != '"') {
            val char = source[at++]
            if (char != '\\') { out.append(char); continue }
            when (val next = source[at++]) {
                'b' -> out.append('\b')
                'f' -> out.append('\u000C')
                'n' -> out.append('\n')
                'r' -> out.append('\r')
                't' -> out.append('\t')
                'u' -> {
                    val code = source.substring(at, minOf(source.length, at + 4)).takeIf { it.length == 4 }?.toIntOrNull(16)
                    if (code == null) out.append("\\u") else { out.append(code.toChar()); at += 4 }
                }
                else -> out.append(next)
            }
        }
        at++
        return out.toString()
    }

    fun read(): DataNode {
        skip()
        when (source[at]) {
            '"' -> return DataNode.Value(word())
            '{' -> {
                val entries = mutableListOf<Pair<String, DataNode>>()
                at++
                skip()
                while (source[at] != '}') { entries += word() to read(); skip() }
                at++
                return DataNode.Group(entries)
            }
            '[' -> {
                val items = mutableListOf<DataNode>()
                at++
                skip()
                while (source[at] != ']') { items += read(); skip() }
                at++
                return DataNode.Items(items)
            }
        }
        val from = at
        while (at < source.length && (source[at].isLetterOrDigit() || source[at] in "-+.")) at++
        return DataNode.Value(source.substring(from, at), bare = true)
    }
}

/** One value, or a list when the block has one value after another. */
internal fun parseJson(source: String): DataNode? {
    val items = jsonStarts(source).map { JsonReader(source, it).read() }
    return if (items.size > 1) DataNode.Items(items) else items.firstOrNull()
}

/** The cells of a file with values set apart by commas, semicolons or tabs. */
internal fun parseTable(source: String): List<List<String>> {
    val header = source.lineSequence().first().replace(Regex("\"[^\"]*\""), "")
    val separator = ",;\t".maxBy { mark -> header.count { it == mark } }
    val rows = mutableListOf<List<String>>()
    var row = mutableListOf<String>()
    val cell = StringBuilder()
    var quoted = false
    fun endCell() { row += cell.toString(); cell.clear() }
    fun endRow() {
        endCell()
        if (row.size > 1 || row[0].isNotEmpty()) rows += row
        row = mutableListOf()
    }
    var i = 0
    while (i < source.length) {
        val char = source[i]
        when {
            quoted && char != '"' -> cell.append(char)
            quoted && source.getOrNull(i + 1) == '"' -> { cell.append(char); i++ }
            quoted -> quoted = false
            char == '"' && cell.isEmpty() -> quoted = true
            char == separator -> endCell()
            char == '\n' -> endRow()
            char != '\r' || source.getOrNull(i + 1) != '\n' -> cell.append(char)
        }
        i++
    }
    endRow()
    return rows
}

internal class DataTable(val columns: List<String>, val rows: List<List<DataNode?>>)

private const val MAX_COLUMNS = 24

/** A list whose items have mostly the same names, as a table; null when it reads better as a list. */
internal fun asTable(items: List<DataNode>): DataTable? {
    if (items.size < 2) return null
    val columns = LinkedHashMap<String, Int>()
    val rows = items.map { item ->
        if (item !is DataNode.Group) return null
        val row = arrayOfNulls<DataNode>(MAX_COLUMNS)
        for ((name, value) in item.entries) {
            val column = columns.getOrPut(name) { columns.size }
            if (column >= MAX_COLUMNS || row[column] != null) return null
            row[column] = value
        }
        row.asList()
    }
    if (columns.size < 2 || items.any { it.size * 2 < columns.size }) return null
    return DataTable(columns.keys.toList(), rows.map { it.subList(0, columns.size) })
}
