package ai.nuphos.android.mexerica.chatui

import ai.nuphos.android.data.JsonValue

/** `message-draft@1` from `packages/chat-ui` (MEP-1742): a text the person can copy and send themselves. */
data class MessageDraft(val to: String?, val subject: String?, val body: String) {
    companion object {
        fun from(value: JsonValue?): MessageDraft? {
            val props = UiBlock.props(value, "message-draft", setOf("to", "subject", "body")) ?: return null
            return MessageDraft(
                to = props["to"]?.let { plainLine(it, 300) ?: return null },
                subject = props["subject"]?.let { plainLine(it, 200) ?: return null },
                body = plainText(props["body"], 4_000) ?: return null,
            )
        }
    }
}

/** `status-list@1` from `packages/chat-ui` (MEP-1742): items that are done, failed or waiting, problems first. */
data class StatusList(val title: String, val items: List<Item>) {
    /** In the order the list shows them. */
    enum class Status(val wire: String) { Failed("failed"), Waiting("waiting"), Done("done") }

    data class Item(val label: String, val status: Status, val detail: String?)

    /** How many items are in each situation, without the empty ones. */
    val counts: List<Pair<Status, Int>>
        get() = Status.entries.map { status -> status to items.count { it.status == status } }.filter { it.second > 0 }

    companion object {
        private val ITEM = setOf("label", "status", "detail")

        fun from(value: JsonValue?): StatusList? {
            val props = UiBlock.props(value, "status-list", setOf("title", "items")) ?: return null
            val items = props["items"]?.arrayValue?.takeIf { it.size in 1..50 } ?: return null
            return StatusList(
                title = plainLine(props["title"], 120) ?: return null,
                items = items.map { item(it) ?: return null }.sortedBy { it.status },
            )
        }

        private fun item(value: JsonValue): Item? {
            val item = value.objectValue ?: return null
            if (!ITEM.containsAll(item.keys)) return null
            return Item(
                label = plainLine(item["label"], 200) ?: return null,
                status = Status.entries.find { it.wire == item["status"]?.stringValue } ?: return null,
                detail = item["detail"]?.let { plainLine(it, 300) ?: return null },
            )
        }
    }
}

/**
 * Text shown exactly as written: anything invisible makes the block invalid, as in the catalog,
 * so what the person copies is what the card shows.
 */
private fun plainText(value: JsonValue?, max: Int): String? =
    UiBlock.text(value, max)?.takeIf { text -> text.codePoints().noneMatch(::isHidden) }

private fun plainLine(value: JsonValue?, max: Int): String? =
    plainText(value, max)?.takeIf { text -> text.none { it == '\n' || it == '\r' } }

private fun isHidden(code: Int): Boolean = when (code) {
    0x09, 0x0A, 0x0D -> false
    in 0x00..0x1F, in 0x7F..0x9F, 0x200B, in 0x2028..0x202E, in 0x2060..0x206F, 0xFEFF, in 0xE0000..0xE007F -> true
    else -> false
}
