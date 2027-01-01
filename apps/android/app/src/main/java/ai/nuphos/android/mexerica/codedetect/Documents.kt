package ai.nuphos.android.mexerica.codedetect

import android.util.Xml
import java.io.StringReader
import java.util.IdentityHashMap
import org.snakeyaml.engine.v2.api.LoadSettings
import org.snakeyaml.engine.v2.api.lowlevel.Compose
import org.snakeyaml.engine.v2.common.ScalarStyle
import org.snakeyaml.engine.v2.nodes.MappingNode
import org.snakeyaml.engine.v2.nodes.Node
import org.snakeyaml.engine.v2.nodes.ScalarNode
import org.snakeyaml.engine.v2.nodes.SequenceNode
import org.snakeyaml.engine.v2.schema.FailsafeSchema
import org.xmlpull.v1.XmlPullParser

private const val MAX_DEPTH = 100

/** Elements with the same name in a row are a list; one with only text is a value. */
private fun readElement(parser: XmlPullParser, depth: Int): DataNode {
    require(depth <= MAX_DEPTH)
    val entries = (0 until parser.attributeCount)
        .mapTo(mutableListOf<Pair<String, DataNode>>()) { parser.getAttributeName(it) to DataNode.Value(parser.getAttributeValue(it)) }
    val plain = entries.isEmpty()
    while (parser.next() != XmlPullParser.END_TAG) {
        when (parser.eventType) {
            XmlPullParser.START_TAG -> { val name = parser.name; entries += name to readElement(parser, depth + 1) }
            XmlPullParser.TEXT -> if (parser.text.isNotBlank()) entries += "" to DataNode.Value(parser.text.trim())
            else -> error("The document ends inside an element")
        }
    }
    val (name, first) = entries.firstOrNull() ?: return DataNode.Value("")
    if (plain && entries.size == 1 && name.isEmpty()) return first
    if (plain && entries.size > 1 && name.isNotEmpty() && entries.all { it.first == name })
        return DataNode.Items(entries.map { it.second }, of = name)
    return DataNode.Group(entries)
}

/** The system's parser reads it without loading anything. */
internal fun parseXml(source: String): DataNode? {
    // Entities of its own could repeat themselves into a huge text.
    if (source.contains("<!ENTITY", ignoreCase = true)) return null
    return runCatching {
        val parser = Xml.newPullParser()
        parser.setInput(StringReader(source.trim()))
        parser.nextTag()
        val name = parser.name
        val root = readElement(parser, 0)
        while (parser.next() != XmlPullParser.END_DOCUMENT) check(parser.eventType != XmlPullParser.START_TAG)
        DataNode.Group(listOf(name to root))
    }.getOrNull()
}

private class YamlReader {
    private val seen = IdentityHashMap<Node, Unit>()

    private fun text(node: Node): String = (node as ScalarNode).value

    fun read(node: Node, depth: Int): DataNode {
        // A link brings back the same node.
        require(depth <= MAX_DEPTH && seen.put(node, Unit) == null)
        return when (node) {
            is MappingNode -> DataNode.Group(node.value.map { text(it.keyNode) to read(it.valueNode, depth + 1) })
            is SequenceNode -> DataNode.Items(node.value.map { read(it, depth + 1) })
            else -> DataNode.Value(text(node), bare = (node as ScalarNode).scalarStyle == ScalarStyle.PLAIN)
        }
    }
}

/** YAML keeps each value as written. One with links between its parts stays as code. */
internal fun parseYaml(source: String): DataNode? {
    val settings = LoadSettings.builder().setSchema(FailsafeSchema()).build()
    // Brackets without end can be too deep for the reader itself, which is an Error, not an Exception.
    val items = runCatching { Compose(settings).composeAllFromString(source).map { YamlReader().read(it, 0) } }.getOrNull() ?: return null
    val node = if (items.size > 1) DataNode.Items(items) else items.firstOrNull()
    return node.takeIf { it !is DataNode.Value }
}
