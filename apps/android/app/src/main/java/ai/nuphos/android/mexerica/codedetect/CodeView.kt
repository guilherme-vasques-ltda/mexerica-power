package ai.nuphos.android.mexerica.codedetect

/** What a block can show besides its code. */
internal sealed interface CodeView {
    class Data(val read: () -> DataNode?) : CodeView
    class Table(val read: () -> List<List<String>>) : CodeView
    data object Text : CodeView
}

private const val DATA_MAX = 2_000_000
private const val DOCUMENT_MAX = 300_000
private const val TEXT_MAX = 60_000
// Enough of a table to tell that it is one.
private const val START = 20_000

private fun data(node: DataNode?) = node?.takeIf { it !is DataNode.Value }?.let { CodeView.Data { it } }

/** What [source] can show, or null when the code is all there is to see. Pages and drawings stay as code. */
internal fun codeView(language: String?, source: String): CodeView? = when (language) {
    "json", "jsonl", "ndjson" -> if (source.length <= DATA_MAX && isJson(source)) CodeView.Data { parseJson(source) } else null
    "yaml", "yml" -> if (source.length <= DOCUMENT_MAX) data(parseYaml(source)) else null
    "xml" -> if (source.length <= DOCUMENT_MAX) data(parseXml(source)) else null
    "csv", "tsv" -> {
        val start = parseTable(source.take(START))
        if (source.length <= DATA_MAX && start.size > 1 && start[0].size > 1) CodeView.Table { parseTable(source) } else null
    }
    "markdown", "md" -> if (source.length <= TEXT_MAX && source.isNotBlank()) CodeView.Text else null
    else -> null
}
