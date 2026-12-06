package ai.nuphos.android.mexerica.reactions

import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.model.ChatMessage
import ai.nuphos.android.model.ChatPart

/**
 * A bot's sticker: the `data-sticker` part a Mexerica server puts on its reply, right after the
 * mood's emoji in text. This app draws the art in the emoji's place; an app that does not know the
 * part shows the emoji.
 */
data class BotSticker(val art: String, val mood: String) {
    val emoji: String get() = MOODS.getValue(mood)

    /** The image the app ships (apps/ios/mexerica/render-figurinhas.py writes it). */
    val asset: String get() = "file:///android_asset/figurinhas/$art/$mood.webp"

    companion object {
        val MOODS = mapOf("comemorar" to "🎉", "combinado" to "👍", "pensando" to "🤔", "uau" to "😮", "acenar" to "👋")
        private val ART = Regex("^[a-z0-9-]{1,40}$")

        /** Only a part this app can draw: a known mood, and an art name that is a plain word. */
        fun from(name: String, data: JsonValue): BotSticker? {
            val art = data["art"]?.stringValue ?: return null
            val mood = data["mood"]?.stringValue ?: return null
            return if (name == "sticker" && mood in MOODS && ART.matches(art)) BotSticker(art, mood) else null
        }

        /** The sticker the text row [rowId] of message [messageId] stands for, if any. */
        fun forRow(rowId: String, messageId: String, messages: List<ChatMessage>): BotSticker? =
            forRow(rowId, messages.firstOrNull { it.id == messageId })

        /** The sticker the text row [rowId] stands for: the mood's emoji, right before its sticker. */
        fun forRow(rowId: String, message: ChatMessage?): BotSticker? {
            if (message == null) return null
            val index = rowId.removePrefix("text.${message.id}.").takeIf { it != rowId }?.toIntOrNull() ?: return null
            val text = message.parts.getOrNull(index) as? ChatPart.Text ?: return null
            val part = message.parts.getOrNull(index + 1) as? ChatPart.Data ?: return null
            return from(part.name, part.data)?.takeIf { it.emoji == text.text }
        }
    }
}
