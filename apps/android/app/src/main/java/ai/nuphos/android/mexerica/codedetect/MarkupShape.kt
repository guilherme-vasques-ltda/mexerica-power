package ai.nuphos.android.mexerica.codedetect

private val VOID = wordSet("area base br col embed hr img input link meta source track wbr")
private val INLINE = wordSet("a abbr b bdi bdo cite code del dfn em i ins kbd label mark q s samp small span strong sub sup time u var")
private val PAGE = wordSet("html head body script style svg")
private val LAYOUT = wordSet("article aside button div fieldset footer form header input label link main meta nav ol section select template textarea ul")
private val HTML = VOID + INLINE + PAGE + LAYOUT + wordSet(
    "audio blockquote canvas caption center colgroup datalist dd details dialog dl dt figcaption figure font h1 h2 h3 h4 h5 h6 iframe legend li noscript object optgroup option p picture pre progress summary table tbody td tfoot th thead title tr video",
)
// Their text is not markup, and its space counts.
private val RAW = wordSet("script style pre textarea")
private val TAG_NAME = shape("""[A-Za-z][\w:.-]*""")
private val CODE_ATTRIBUTE = shape("""\s(?:class|id|on[a-z]+|data-[\w-]+|type|name|for|action)\s*=""")
private val DECLARED = shape("""^<(?:\?xml|!doctype)\b""", RegexOption.IGNORE_CASE)
private val NEXT_ELEMENT = shape("""^[ \t]*\r?\n?[ \t]*(?=<[A-Za-z!])""")
private val WRITTEN = shape("""\*\*|\]\(""")

internal class Markup(val end: Int, val language: String?)

private class Tag(val name: String, val end: Int, val close: Boolean, val alone: Boolean, val attributes: String)

private fun readTag(text: String, start: Int): Tag? {
    val close = text.getOrNull(start + 1) == '/'
    val nameAt = start + if (close) 2 else 1
    if (nameAt >= text.length) return null
    val name = TAG_NAME.startingAt(text, nameAt) ?: return null
    val from = nameAt + name.length
    var quote: Char? = null
    for (i in from until text.length) {
        val char = text[i]
        if (quote != null) {
            if (char == quote) quote = null
        } else if (char == '"' || char == '\'') quote = char
        else if (char == '<') return null
        else if (char == '>') return Tag(name, i + 1, close, text[i - 1] == '/', text.substring(from, i))
    }
    return null
}

private val DECLARATIONS = listOf("<!--" to "-->", "<![CDATA[" to "]]>", "<?xml" to "?>", "<!" to ">")

/** After a comment, declaration or CDATA; 0 when [start] opens none, -1 when it never closes. */
private fun afterDeclaration(text: String, start: Int): Int {
    val (_, close) = DECLARATIONS.firstOrNull { text.startsWith(it.first, start) } ?: return 0
    val at = text.indexOf(close, start)
    return if (at < 0) -1 else at + close.length
}

/**
 * Reads the balanced elements from [start]. A language comes back only for what is surely source:
 * the simple HTML a reply may use to lay out its text (details, a table, a centred image) stays as it is.
 */
internal fun scanMarkup(text: String, start: Int): Markup {
    val open = ArrayDeque<String>()
    val names = LinkedHashSet<String>()
    val declared = DECLARED.find(text.substring(start, minOf(text.length, start + 12)))?.value
    var count = 0
    var depth = 0
    var marked = false
    var prose = false
    var done = -1
    var at = start
    while (at < text.length) {
        if (open.isEmpty() && done >= 0) {
            // Another element may follow, on the next line at most.
            at += NEXT_ELEMENT.find(text.substring(at, minOf(text.length, at + 200)))?.value?.length ?: break
        }
        val angle = text.indexOf('<', at)
        if (angle < 0) break
        val between = text.substring(at, angle)
        if (open.isEmpty() && between.isNotBlank()) break
        prose = prose || between.length > 200 || WRITTEN.isIn(between)
        val skipped = afterDeclaration(text, angle)
        if (skipped < 0) break
        if (skipped > 0) { at = skipped; continue }
        val tag = readTag(text, angle)
        if (tag == null) {
            if (open.isEmpty()) break
            at = angle + 1
            continue
        }
        val name = tag.name.lowercase().takeIf { it in HTML } ?: tag.name
        at = tag.end
        if (tag.close) {
            if (open.removeLastOrNull() != name) return Markup(maxOf(at, done), null)
        } else {
            count++
            names += name
            marked = marked || CODE_ATTRIBUTE.isIn(tag.attributes)
            if (!tag.alone && name !in VOID) {
                open.addLast(name)
                depth = maxOf(depth, open.size)
                if (name in RAW) {
                    val close = text.indexOf("</" + tag.name, at)
                    if (close < 0) break
                    at = close
                }
            }
        }
        if (open.isEmpty()) done = at
    }
    if (done < 0) return Markup(text.length, null)
    if (open.isNotEmpty()) return Markup(done, null)
    val html = names.count { it in HTML }
    val language = when {
        declared != null && declared.contains("xml", ignoreCase = true) -> "xml"
        declared != null || names.any { it in PAGE } -> "html"
        // Tags around written text are a reply's own layout.
        html == 0 && count >= 3 && depth >= 2 && !prose -> "xml"
        html == names.size && count >= 2 && marked && names.any { it in LAYOUT } -> "html"
        else -> null
    }
    return Markup(done, language)
}

/** Indents markup by adding lines only between two tags that touch, never beside text or inline tags. */
internal fun indentMarkup(text: String, language: String): String {
    val out = StringBuilder()
    var depth = 0
    var at = 0
    var last: Tag? = null
    while (at < text.length) {
        val angle = text.indexOf('<', at)
        if (angle < 0) break
        val skipped = afterDeclaration(text, angle)
        val tag = if (skipped == 0) readTag(text, angle) else null
        if (skipped < 0 || (skipped == 0 && tag == null)) break
        val name = tag?.name?.lowercase().orEmpty()
        val before = last
        val empty = tag != null && tag.close && before != null && !before.close && !before.alone && before.name == tag.name
        val inline = language == "html" && (name in INLINE || before?.name?.lowercase() in INLINE)
        if (tag?.close == true) depth = maxOf(0, depth - 1)
        out.append(text, at, angle)
        if (angle == at && at > 0 && !empty && !inline) { out.append('\n'); repeat(depth) { out.append("  ") } }
        at = tag?.end ?: skipped
        out.append(text, angle, at)
        last = tag
        if (tag == null || tag.close || tag.alone || (language == "html" && name in VOID)) continue
        depth++
        if (language != "html" || name !in RAW) continue
        val close = text.indexOf("</" + tag.name, at)
        if (close < 0) break
        out.append(text, at, close)
        at = close
        depth--
        val end = readTag(text, at) ?: break
        out.append(text, at, end.end)
        at = end.end
        last = end
    }
    return out.append(text, at, text.length).toString()
}
