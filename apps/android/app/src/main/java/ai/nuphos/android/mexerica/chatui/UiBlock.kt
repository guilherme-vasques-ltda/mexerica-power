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

/** What the chat shows for a block: the card this app draws, its Markdown fallback, or nothing. */
sealed class UiBlock {
    data class Card(val card: InfoCard) : UiBlock()
    data class Fallback(val markdown: String) : UiBlock()

    companion object {
        const val FENCE = "mexerica-ui"
        private const val MAX_FALLBACK = 8_000
        private val ENVELOPE = setOf("v", "type", "props", "fallback")
        private val PROPS = setOf("title", "subtitle", "stats", "source", "asOf")
        private val STAT = setOf("label", "value", "unit", "delta")
        private val DELTA = setOf("value", "direction", "good")

        /**
         * The block is validated again here against the catalog's limits; only an `info-card`
         * is drawn. Any other block, or an invalid one, shows the fallback the server stored.
         */
        fun resolve(value: JsonValue?): UiBlock? {
            infoCard(value)?.let { return Card(it) }
            val fallback = value?.get("fallback")?.stringValue?.trim()?.take(MAX_FALLBACK)
            return fallback?.takeIf { it.isNotEmpty() }?.let(::Fallback)
        }

        fun fromFence(code: String): UiBlock? = resolve(JsonValue.parse(code))

        /** A finished `render_ui` call's block; null keeps the usual tool row. */
        fun fromTool(part: ChatPart.Tool): UiBlock? {
            val name = part.toolName
            if (name != "render_ui" && !name.endsWith("__render_ui")) return null
            if (part.state != ChatPart.Tool.State.OutputAvailable) return null
            val output = part.output?.objectValue ?: return null
            return resolve(JsonValue.Obj(output - "label"))
        }

        fun infoCard(value: JsonValue?): InfoCard? {
            val block = value?.objectValue ?: return null
            if (!ENVELOPE.containsAll(block.keys)) return null
            if (block["v"]?.numberValue != 1.0 || block["type"]?.stringValue != "info-card") return null
            if (block["fallback"]?.let { it.stringValue == null || it.stringValue!!.length > MAX_FALLBACK } == true) return null
            val props = block["props"]?.objectValue ?: return null
            if (!PROPS.containsAll(props.keys)) return null
            val stats = props["stats"]?.arrayValue ?: return null
            if (stats.size !in 1..6) return null
            return InfoCard(
                title = text(props["title"], 120) ?: return null,
                subtitle = optional(props["subtitle"], 500) { return null },
                stats = stats.map { stat(it) ?: return null },
                source = optional(props["source"], 120) { return null },
                asOf = optional(props["asOf"], 40, min = 10) { return null },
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

        private fun text(value: JsonValue?, max: Int, min: Int = 1): String? =
            value?.stringValue?.takeIf { it.length in min..max }

        private inline fun optional(value: JsonValue?, max: Int, min: Int = 1, invalid: () -> Nothing): String? =
            if (value == null) null else text(value, max, min) ?: invalid()
    }
}
