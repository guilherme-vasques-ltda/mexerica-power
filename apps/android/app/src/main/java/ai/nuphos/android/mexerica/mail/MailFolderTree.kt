// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.mexerica.mail

import java.text.Collator
import java.util.Locale

/** A row of the person's own folders. [folder] is null for a parent that is no label of its own, or one hidden in Gmail. */
internal data class FolderNode(
    /** The names from the top down, so equal names on two branches stay apart. */
    val key: String,
    val label: String,
    val folder: MailFolder?,
    val children: List<FolderNode>,
) {
    fun holds(path: String): Boolean = children.any { it.folder?.path == path || it.holds(path) }
}

/**
 * Gmail writes a nested label as "Parent/Child" in its name. This turns those names into a tree for the screen
 * only: every label keeps its own id, and nothing changes in the mailbox. Desktop's `folder-tree.ts`, same cases.
 */
internal object MailFolderTree {
    /** What the short list keeps. */
    private val COMPACT_ROLES = setOf("inbox", "sent", "junk")

    fun inCompactList(folder: MailFolder) = folder.role in COMPACT_ROLES

    private class Row(val key: String, val label: String) {
        var folder: MailFolder? = null
        val children = LinkedHashMap<String, Row>()
    }

    /** The person's own folders: a tree for Gmail, the server's flat list for every other account. */
    fun of(folders: List<MailFolder>, nested: Boolean, locale: Locale = Locale.getDefault()): List<FolderNode> {
        val own = folders.filter { it.role == "other" }
        if (!nested) return own.map { FolderNode(it.path, it.name, it, emptyList()) }
        val top = LinkedHashMap<String, Row>()
        own.forEach { folder ->
            val split = folder.name.split('/')
            val names = if (split.all { it.isNotBlank() }) split else listOf(folder.name)
            var level = top
            names.forEachIndexed { depth, label ->
                val key = names.subList(0, depth + 1).joinToString("/")
                val row = level.getOrPut(key) { Row(key, label) }
                if (depth == names.lastIndex) row.folder = folder
                level = row.children
            }
        }
        val order = Collator.getInstance(locale).apply { strength = Collator.PRIMARY }
        fun nodes(level: Map<String, Row>): List<FolderNode> = level.values
            .sortedWith { a, b -> order.compare(a.label, b.label) }
            .map { FolderNode(it.key, it.label, it.folder, nodes(it.children)) }
        return nodes(top)
    }
}
