package ai.nuphos.android.mexerica.codedetect

private val YAML_START = shape("""^(?:---\s*$|[a-z_][\w./-]*:(?:\s|$))""")
private val YAML_KEY = shape("""^(\s*)((?:- )?)("[^"]+"|[A-Za-z_][\w./-]*):(?:\s+(\S.*))?$""")
private val YAML_TOP = shape("""^[a-z_"]""")
private val YAML_OTHER = shape("""^\s*(?:- \S|#|---\s*$)""")

/** How many lines from [from] are one YAML document, if any. It needs a value nested under a key. */
internal fun yamlLines(lines: List<String>, from: Int): LineScan {
    if (!YAML_START.isIn(lines[from])) return LineScan(0, from + 1)
    var keys = 0
    var filled = 0
    var nested = false
    var parent = -1
    var end = from
    for (i in from until lines.size) {
        val line = lines[i]
        if (line.isBlank()) continue
        val key = YAML_KEY.find(line)?.groupValues
        val indent = line.length - line.trimStart().length
        if (key != null) {
            val (_, _, item, name, value) = key
            if (indent == 0 && item.isEmpty() && !YAML_TOP.isIn(name)) break
            keys++
            if (parent >= 0 && (indent > parent || item.isNotEmpty()) && value.isNotEmpty()) nested = true
            if (value.isEmpty()) parent = indent
        } else {
            if (!YAML_OTHER.isIn(line) && (indent == 0 || parent < 0)) break
            // A list or comment after a blank line is the message going on.
            if (indent == 0 && i > from && lines[i - 1].isBlank()) break
        }
        filled++
        end = i + 1
    }
    val sure = nested && keys >= 3 && filled >= 4
    return LineScan(if (sure) end - from else 0, maxOf(end, from + 1))
}

private const val MAX_LINE = 2000
private const val MODIFIERS = """(?:(?:export|default|async|public|private|protected|static|final|abstract|pub)\s+)*"""
private val STRONG = listOf(
    "^$MODIFIERS" + """function\b\*?\s*[\w$]*\s*\(""",
    "^$MODIFIERS" + """(?:class|interface|enum|struct|trait|impl|namespace)\s+[\w$].*[{:]$""",
    "^$MODIFIERS" + """(?:const|let|var|val)\s+[\w$[{][^=]*=\s*\S""",
    "^$MODIFIERS" + """type\s+\w+(?:<.+>)?\s*=\s*\S""",
    """^import\s+(?:.+\s+from\s+)?['"][^'"]+['"];?$""",
    """^from\s+[\w.]+\s+import\s+[\w*(]""",
    """^(?:async\s+)?def\s+\w+\s*\(.*\).*:?$""",
    """^(?:func|fn|fun|pub fn)\s+.*[({]""",
    """^(?:if|for|while|switch|catch)\s*\(.*\)\s*\{$""",
    """^(?:public|private|protected|static)\s+[\w<>[\], ]+\(.*\)\s*\{?$""",
    """^#include\s*[<"]""",
    """^<\?php\b""",
    """^[.#@:\w][\w\s.#:>,()@*=[\]"-]*\{$""",
).map { shape(it) }
private val WEAK = listOf(
    """^[\])}]+[;,)]*$""",
    """^\}\s*(?:else|catch|finally|while)\b.*$""",
    """^(?:return|throw|await|yield|raise)\b.*[;)\]}\w'"]$""",
    """^(?:import|package|using|use)\s+[\w.:*{}, ]+(?:\s+as\s+\w+)?;?$""",
    """^(?:if|for|while|with|try|elif|else|except|finally)\b.*:$""",
    """^[\w$.[\]'"]+\s*[-+*/]?=\s*\S""",
    """^[\w$.]+\(.*\)?[;,{]?$""",
    """^(?:\/\/|\/\*|\*\/)""",
    """^@\w+(?:\(.*\))?$""",
).map { shape(it) }
private val INDENTED = shape("""^(?: {2}|\t)""")
private val LIST = shape("""^(?:[-*+]|\d+[.)])\s""")
private val INSIDE = shape("""[;{}()=:,]$|^[.<]""")

private val LANGUAGES = listOf(
    "php" to """^<\?php\b""",
    "c" to """^#include\s*[<"]""",
    "python" to """^\s*(?:(?:async\s+)?def\s+\w+\s*\(.*\).*:|from\s+[\w.]+\s+import\s|class\s+\w+.*:)\s*$""",
    "python" to """^from\s+[\w.]+\s+import\s""",
    "go" to """^(?:package\s+\w+$|func\s.*\{$)""",
    "rust" to """^(?:pub\s+)?(?:fn\s|impl\s|use\s+\w+::)""",
    "java" to """^\s*(?:public|private|protected)\s+(?:static\s+|final\s+)*[\w<>[\]]+\s+\w+.*[{;]$""",
    "typescript" to """^\s*(?:export\s+|async\s+)*(?:function|const|let|var|import|interface|type|class)\b""",
    "css" to """^\s+[\w-]+:\s*[^;{]+;$""",
).map { (name, pattern) -> name to shape(pattern, RegexOption.MULTILINE) }

internal fun sourceLanguage(source: String): String =
    LANGUAGES.firstOrNull { (_, pattern) -> pattern.isIn(source) }?.first ?: "javascript"

/** How many lines from [from] are program code, if any. */
internal fun sourceLines(lines: List<String>, from: Int): LineScan {
    var strong = 0
    var shaped = 0
    var end = from
    for (i in from until lines.size) {
        val line = lines[i].trim()
        if (line.isEmpty()) continue
        if (line.length > MAX_LINE) break
        val indented = INDENTED.isIn(lines[i])
        val isStrong = STRONG.any { it.isIn(line) }
        val isWeak = !isStrong && WEAK.any { it.isIn(line) }
        if (i == from && (indented || !(isStrong || isWeak))) break
        if (!isStrong && !indented && !isWeak) break
        // An indented list or paragraph is Markdown, not code.
        if (indented && !isStrong && LIST.isIn(line)) break
        if (isStrong) strong++
        if (isStrong || isWeak || (indented && INSIDE.isIn(line))) shaped++
        end = i + 1
    }
    val sure = strong >= 1 && shaped >= 3 && lines.subList(from, end).count { it.isNotEmpty() } >= 3
    return LineScan(if (sure) end - from else 0, maxOf(end, from + 1))
}
