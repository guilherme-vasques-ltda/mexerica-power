package ai.nuphos.android.mexerica.codedetect

internal class JsonScan(val end: Int, val status: Status, val keys: Int) {
    enum class Status { Ok, Invalid, Unfinished }
}

private val SCALAR_VALUE = shape("""^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][-+]?\d+)?)$""")
private const val MAX_DEPTH = 500
private const val SHORT_LIST = 72

private fun isJsonSpace(char: Char) = char == ' ' || char == '\t' || char == '\r' || char == '\n'
private fun isScalar(char: Char) = char in 'a'..'z' || char in 'A'..'Z' || char in '0'..'9' || char in "-+._"

private fun skipSpace(text: String, start: Int): Int {
    var at = start
    while (at < text.length && isJsonSpace(text[at])) at++
    return at
}

/** The index after the closing quote, -1 when the text ends first, -2 when it is not a JSON string. */
private fun stringEnd(text: String, start: Int): Int {
    var i = start + 1
    while (i < text.length) {
        val char = text[i]
        if (char == '"') return i + 1
        if (char < ' ') return -2
        if (char == '\\') {
            i++
            if (i < text.length && text[i] !in "\"\\/bfnrtu") return -2
        }
        i++
    }
    return -1
}

/** Reads one strict JSON object or array from [start], in one pass and without building it. */
internal fun scanJson(text: String, start: Int): JsonScan {
    val open = ArrayDeque<Char>()
    var keys = 0
    var at = start
    var expect = 'v' // a value, a (k)ey or what comes (n)ext
    var fresh = false // right after an opening bracket, the matching close is allowed
    fun stop(status: JsonScan.Status) = JsonScan(at, status, keys)
    fun failed(end: Int) = stop(if (end == -1) JsonScan.Status.Unfinished else JsonScan.Status.Invalid)
    while (true) {
        at = skipSpace(text, at)
        if (at >= text.length) return stop(JsonScan.Status.Unfinished)
        val char = text[at]
        if ((char == '}' || char == ']') && (expect == 'n' || fresh)) {
            if (open.removeLastOrNull() != char) return stop(JsonScan.Status.Invalid)
            at++
            if (open.isEmpty()) return stop(JsonScan.Status.Ok)
            expect = 'n'
            fresh = false
        } else if (expect == 'n') {
            if (char != ',') return stop(JsonScan.Status.Invalid)
            at++
            expect = if (open.lastOrNull() == '}') 'k' else 'v'
        } else if (expect == 'k') {
            val end = if (char == '"') stringEnd(text, at) else -2
            if (end < 0) return failed(end)
            at = skipSpace(text, end)
            if (at >= text.length) return stop(JsonScan.Status.Unfinished)
            if (text[at] != ':') return stop(JsonScan.Status.Invalid)
            at++
            keys++
            expect = 'v'
            fresh = false
        } else if (char == '{' || char == '[') {
            if (open.size >= MAX_DEPTH) return stop(JsonScan.Status.Invalid)
            open.addLast(if (char == '{') '}' else ']')
            at++
            expect = if (char == '{') 'k' else 'v'
            fresh = true
        } else if (char == '"') {
            val end = stringEnd(text, at)
            if (end < 0) return failed(end)
            at = end
            expect = 'n'
            fresh = false
        } else {
            var end = at
            while (end < text.length && isScalar(text[end])) end++
            if (end == text.length) return stop(JsonScan.Status.Unfinished)
            if (!SCALAR_VALUE.isIn(text.substring(at, end))) return stop(JsonScan.Status.Invalid)
            at = end
            expect = 'n'
            fresh = false
        }
    }
}

/** A list of plain values that fits on one line, with where it ends; null otherwise. */
private fun shortList(text: String, start: Int): Pair<String, Int>? {
    val shown = StringBuilder("[")
    var i = start + 1
    while (i < text.length && shown.length < SHORT_LIST) {
        val char = text[i]
        when {
            char == '{' || char == '[' -> return null
            char == ']' -> return shown.append(']').toString() to i + 1
            char == '"' -> {
                val end = stringEnd(text, i)
                if (end < 0) return null
                shown.append(text, i, end)
                i = end - 1
            }
            char == ',' -> shown.append(", ")
            !isJsonSpace(char) -> shown.append(char)
        }
        i++
    }
    return null
}

/** Indents JSON by moving only the space between values: numbers, order, repeated keys and escapes stay. */
internal fun indentJson(text: String): String {
    val out = StringBuilder()
    var depth = 0
    fun line() { out.append('\n'); repeat(depth) { out.append("  ") } }
    var i = 0
    while (i < text.length) {
        val char = text[i]
        when {
            char == '"' -> {
                val end = stringEnd(text, i)
                if (end < 0) return text
                out.append(text, i, end)
                i = end - 1
            }
            char == '{' || char == '[' -> {
                val after = skipSpace(text, i + 1)
                val close = if (char == '{') '}' else ']'
                val list = if (char == '[') shortList(text, i) else null
                if (text.getOrNull(after) == close) {
                    out.append(char).append(close)
                    i = after
                } else if (list != null) {
                    out.append(list.first)
                    i = list.second - 1
                } else {
                    out.append(char)
                    depth++
                    line()
                }
            }
            char == '}' || char == ']' -> { depth--; line(); out.append(char) }
            char == ',' -> { out.append(char); line() }
            char == ':' -> out.append(": ")
            !isJsonSpace(char) || (depth == 0 && char == '\n') -> out.append(char)
        }
        i++
    }
    return out.toString()
}
