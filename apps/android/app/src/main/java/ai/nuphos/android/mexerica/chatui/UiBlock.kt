package ai.nuphos.android.mexerica.chatui

import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.model.ChatPart

/** `info-card@1` from `packages/chat-ui` (MEP-1107): a title and up to six headline numbers. */
data class InfoCard(
    val title: String,
    val subtitle: String?,
    val stats: List<Stat>,
    val source: String?,
    val asOf: String?,
) {
    data class Stat(val label: String, val value: JsonValue, val unit: String?, val delta: Delta?)

    data class Delta(val value: String, val direction: Direction, val good: Direction?) {
        val tone: Tone
            get() = when {
                direction == Direction.Flat || good == null -> Tone.Neutral
                direction == good -> Tone.Good
                else -> Tone.Bad
            }
    }

    enum class Direction { Up, Down, Flat }
    enum class Tone { Good, Bad, Neutral }
}

/** What the chat shows for a block: a card this app draws, its Markdown fallback, or nothing. */
sealed class UiBlock {
    data class Card(val card: InfoCard) : UiBlock()
    data class Draft(val draft: MessageDraft) : UiBlock()
    data class Statuses(val list: StatusList) : UiBlock()
    data class Fallback(val markdown: String) : UiBlock()

    companion object {
        const val FENCE = "mexerica-ui"
        private const val MAX_FALLBACK = 8_000
        const val MAX_BLOCK_BYTES = 64 * 1024
        const val MAX_BLOCKS_PER_MESSAGE = 10
        private val FENCE_BLOCK = Regex("^(`{3,}|~{3,})$FENCE[ \\t]*\\r?\\n([\\s\\S]*?)\\r?\\n\\1[ \\t]*$", RegexOption.MULTILINE)
        private val ISO_DATE = Regex("""(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(Z|[+-](\d{2}):(\d{2})))?""")
        private val ENVELOPE = setOf("v", "type", "props", "fallback")
        private val PROPS = setOf("title", "subtitle", "stats", "source", "asOf")
        private val STAT = setOf("label", "value", "unit", "delta")
        private val DELTA = setOf("value", "direction", "good")

        /**
         * The block is validated again here against the catalog's limits; only the blocks in
         * [MexericaUiCatalog] are drawn. Any other block, or an invalid one, shows the fallback the server stored.
         */
        fun resolve(value: JsonValue?): UiBlock? {
            infoCard(value)?.let { return Card(it) }
            MessageDraft.from(value)?.let { return Draft(it) }
            StatusList.from(value)?.let { return Statuses(it) }
            val fallback = value?.get("fallback")?.stringValue?.trim()?.take(MAX_FALLBACK)
            return fallback?.takeIf { it.isNotEmpty() }?.let(::Fallback)
        }

        fun fromFence(code: String): UiBlock? =
            if (code.encodeToByteArray().size > MAX_BLOCK_BYTES) null else resolve(JsonValue.parse(code))

        /**
         * A Bot message's parts with the server's per-message cap applied again, for a message
         * still streaming or from an older server: past [MAX_BLOCKS_PER_MESSAGE] cards, each block
         * shows its fallback instead.
         */
        fun capped(parts: List<ChatPart>): List<ChatPart> {
            var drawn = 0
            fun admit(block: UiBlock?) = block == null || block is Fallback || drawn++ < MAX_BLOCKS_PER_MESSAGE
            return parts.map { part ->
                when {
                    part is ChatPart.Text && part.text.contains(FENCE) -> {
                        val text = FENCE_BLOCK.replace(part.text) { match ->
                            val code = match.groupValues[2]
                            if (admit(fromFence(code))) match.value
                            else JsonValue.parse(code)?.get("fallback")?.stringValue?.trim()?.take(MAX_FALLBACK)
                                ?.takeIf { it.isNotEmpty() } ?: ""
                        }
                        if (text == part.text) part else part.copy(text = text)
                    }
                    part is ChatPart.Tool && !admit(fromTool(part)) -> {
                        val fallback = part.output?.get("fallback")?.stringValue?.trim()?.take(MAX_FALLBACK)?.takeIf { it.isNotEmpty() }
                        part.copy(output = fallback?.let { JsonValue.obj("fallback" to JsonValue.Str(it)) })
                    }
                    else -> part
                }
            }
        }

        /** A finished `render_ui` call's block; null keeps the usual tool row. */
        fun fromTool(part: ChatPart.Tool): UiBlock? {
            val name = part.toolName
            if (name != "render_ui" && !name.endsWith("__render_ui")) return null
            if (part.state != ChatPart.Tool.State.OutputAvailable) return null
            val output = part.output?.objectValue ?: return null
            return resolve(JsonValue.Obj(output - "label"))
        }

        /** The props of a block of [type] in a valid envelope, with no key the catalog does not know. */
        internal fun props(value: JsonValue?, type: String, keys: Set<String>): Map<String, JsonValue>? {
            val block = value?.objectValue ?: return null
            if (!ENVELOPE.containsAll(block.keys)) return null
            if (block["v"]?.numberValue != 1.0 || block["type"]?.stringValue != type) return null
            if (block["fallback"]?.let { it.stringValue == null || it.stringValue!!.length > MAX_FALLBACK } == true) return null
            return block["props"]?.objectValue?.takeIf { keys.containsAll(it.keys) }
        }

        fun infoCard(value: JsonValue?): InfoCard? {
            val props = props(value, "info-card", PROPS) ?: return null
            val stats = props["stats"]?.arrayValue ?: return null
            if (stats.size !in 1..6) return null
            return InfoCard(
                title = text(props["title"], 120) ?: return null,
                subtitle = optional(props["subtitle"], 500) { return null },
                stats = stats.map { stat(it) ?: return null },
                source = optional(props["source"], 120) { return null },
                asOf = props["asOf"]?.let { asOf(it) ?: return null },
            )
        }

        private fun stat(value: JsonValue): InfoCard.Stat? {
            val stat = value.objectValue ?: return null
            if (!STAT.containsAll(stat.keys)) return null
            val shown = stat["value"] ?: return null
            if (shown.numberValue?.isFinite() != true && text(shown, 80) == null) return null
            return InfoCard.Stat(
                label = text(stat["label"], 120) ?: return null,
                value = shown,
                unit = optional(stat["unit"], 24) { return null },
                delta = stat["delta"]?.let { delta(it) ?: return null },
            )
        }

        private fun delta(value: JsonValue): InfoCard.Delta? {
            val delta = value.objectValue ?: return null
            if (!DELTA.containsAll(delta.keys)) return null
            return InfoCard.Delta(
                value = text(delta["value"], 32) ?: return null,
                direction = direction(delta["direction"], flat = true) ?: return null,
                good = delta["good"]?.let { direction(it, flat = false) ?: return null },
            )
        }

        private fun direction(value: JsonValue?, flat: Boolean): InfoCard.Direction? = when (value?.stringValue) {
            "up" -> InfoCard.Direction.Up
            "down" -> InfoCard.Direction.Down
            "flat" -> InfoCard.Direction.Flat.takeIf { flat }
            else -> null
        }

        /** Trimmed before it is measured, as the catalog does; blank is invalid. */
        internal fun text(value: JsonValue?, max: Int): String? =
            value?.stringValue?.trim()?.takeIf { it.length in 1..max }

        private inline fun optional(value: JsonValue?, max: Int, invalid: () -> Nothing): String? =
            if (value == null) null else text(value, max) ?: invalid()

        /** An ISO 8601 date (`YYYY-MM-DD`) or a timestamp with its zone, as the catalog accepts. */
        private fun asOf(value: JsonValue): String? {
            val raw = value.stringValue?.takeIf { it.length in 10..40 } ?: return null
            val n = ISO_DATE.matchEntire(raw)?.groupValues?.map { it.toIntOrNull() } ?: return null
            if ((n[2] ?: 0) !in 1..12 || (n[3] ?: 0) !in 1..31) return null
            val hour = n[4] ?: return raw
            val (minute, second, fraction) = Triple(n[5] ?: -1, n[6] ?: 0, n[7] ?: 0)
            val midnight = hour == 24 && minute == 0 && second == 0 && fraction == 0
            if (hour !in 0..23 && !midnight || minute !in 0..59 || second !in 0..59) return null
            if ((n[9] ?: 0) !in 0..23 || (n[10] ?: 0) !in 0..59) return null
            return raw
        }
    }
}
