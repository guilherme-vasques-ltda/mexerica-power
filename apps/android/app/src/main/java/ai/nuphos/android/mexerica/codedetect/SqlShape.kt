package ai.nuphos.android.mexerica.codedetect

private const val MAX_STATEMENT = 50_000
private const val NAME = """[\w."`\[\]]+"""
private val I = RegexOption.IGNORE_CASE
private val START = shape("""^(?:select|with|insert\s+into|update|delete\s+from|create|alter\s+table|drop\s+table)\b""", I)
private val CLAUSE = shape(
    """^\s*(?:select|from|where|(?:left|right|inner|outer|full|cross)\b.*\bjoin|join|on|and|or|group\s+by|order\s+by|having|limit|offset|union|values|set|returning|as|case|when|else|end|--|[()])""", I,
)
private val BREAK = shape(
    """\s+(?=(?:from|where|(?:(?:left|right|inner|full|cross)\s+)?(?:outer\s+)?join|group\s+by|order\s+by|having|limit|union(?:\s+all)?|values|set|returning)\b)""", I,
)
private val ITEM = shape("""^\s*(?:distinct\s+)?(?:\*|$NAME(?:\.\*)?(?:\(\))?(?:\s*[-+*/|]+\s*$NAME)*)(?:\s+as\s+$NAME)?\s*$""", I)
private val AFTER_TABLE = shape(
    """^(?:$NAME|\(\))(?:\s+(?:as\s+)?(?!where|join|on)\w+)?\s*(?:$|;|,|\b(?:where|join|left|right|inner|full|cross|group|order|having|limit|union)\b)""", I,
)
private val OTHERS = listOf(
    """^insert\s+into\s+$NAME\s*(?:\(\))?\s*(?:values\s*\(|select\b|default\s+values)""",
    """^update\s+$NAME\s+set\s+$NAME\s*=""",
    """^delete\s+from\s+$NAME\s*(?:;|where\s+$NAME\s*(?:=|<|>|!=|in\b|like\b|is\b))""",
    """^create\s+(?:or\s+replace\s+)?(?:temp(?:orary)?\s+|unique\s+)*(?:table|index|view)\s+(?:if\s+not\s+exists\s+)?$NAME\s*(?:\(|as\b|on\s+$NAME\s*\()""",
    """^alter\s+table\s+$NAME\s+(?:add|drop|rename|alter|modify)\s+\w+""",
    """^drop\s+table\s+(?:if\s+exists\s+)?$NAME\s*;""",
).map { shape(it, I) }
private val WITH = shape("""^with (?:recursive )?\w+ ?(?:\(\) ?)?as \(\)(?: ?, ?\w+ as \(\))* ?""", I)
private val SELECT = shape("""^(SELECT|select) (.+?) from (.+)$""", I)
private val EVIDENCE = shape("""[*,(.]|;$|[=<>]""")
private val GOES_ON = shape("""(?:[,(=]|\b(?:select|from|where|set|values|by))\s*$""", I)
private val ENDS = shape(""";\s*$""")
private val SPACES = shape("""\s+""")

/** The statement without strings, comments and what is inside parentheses. */
private fun outline(sql: String): String {
    val out = StringBuilder()
    var depth = 0
    var i = 0
    while (i < sql.length) {
        val char = sql[i]
        if (char == '\'') {
            val end = sql.indexOf('\'', i + 1)
            if (end < 0) return ""
            if (depth == 0) out.append('0')
            i = end
        } else if (sql.startsWith("--", i)) {
            val end = sql.indexOf('\n', i)
            i = if (end < 0) sql.length else end - 1
        } else if (char == '(') {
            if (depth++ == 0) out.append('(')
        } else if (char == ')') {
            if (--depth == 0) out.append(')')
            if (depth < 0) return ""
        } else if (depth == 0) out.append(char)
        i++
    }
    return if (depth == 0) out.replace(SPACES, " ").trim() else ""
}

private fun isStatement(sql: String): Boolean {
    if (sql.length > MAX_STATEMENT) return false
    val outline = outline(sql)
    if (OTHERS.any { it.isIn(outline) }) return true
    val (select, list, tables) = SELECT.find(outline.replaceFirst(WITH, ""))?.destructured ?: return false
    // A sentence starts with "Select"; a query is all in capitals or all in small letters.
    if (select != "SELECT" && select != "select") return false
    return list.split(',').all { ITEM.isIn(it) } && AFTER_TABLE.isIn(tables) && EVIDENCE.isIn(list + tables)
}

/** How many lines from [from] are one SQL statement, if any. */
internal fun sqlLines(lines: List<String>, from: Int): LineScan {
    if (!START.isIn(lines[from])) return LineScan(0, from + 1)
    var end = from
    var depth = 0
    while (end < lines.size) {
        val line = lines[end]
        if (line.isBlank()) break
        if (end > from && depth <= 0 && !line.first().isWhitespace() && !CLAUSE.isIn(line) && !GOES_ON.isIn(lines[end - 1])) break
        depth += line.count { it == '(' } - line.count { it == ')' }
        end++
        if (depth <= 0 && ENDS.isIn(line)) break
    }
    val sure = isStatement(lines.subList(from, end).joinToString("\n"))
    return LineScan(if (sure) end - from else 0, maxOf(end, from + 1))
}

/** Starts a line at each main clause, outside strings, names in quotes and parentheses. */
internal fun breakSql(sql: String): String {
    if ("\n" in sql || "--" in sql || "/*" in sql) return sql
    val out = StringBuilder()
    var depth = 0
    var i = 0
    while (i < sql.length) {
        val char = sql[i]
        if (char == '\'' || char == '"' || char == '`') {
            val end = sql.indexOf(char, i + 1)
            if (end < 0) return sql
            out.append(sql, i, end + 1)
            i = end + 1
            continue
        }
        if (char == '(') depth++
        if (char == ')') depth--
        val space = if (depth == 0 && char == ' ') BREAK.startingAt(sql, i) else null
        out.append(if (space != null) '\n' else char)
        i += space?.length ?: 1
    }
    return out.toString()
}
