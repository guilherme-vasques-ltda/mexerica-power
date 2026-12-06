package ai.nuphos.android.mexerica.reactions

import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.model.ChatMessage
import ai.nuphos.android.model.ChatPart
import ai.nuphos.android.model.ReplyFiles

/**
 * A bot's sticker: the `data-sticker` part a Mexerica server puts on its reply, right after the text
 * its mood's emoji closes. This app draws the art in the emoji's place; an app that does not know the
 * part shows the emoji.
 */
data class BotSticker(val art: String, val mood: String) {
    /** A sticker and the text its emoji closed, which the row draws above the art. */
    data class Closing(val sticker: BotSticker, val text: String)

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

        /** The sticker that closes the text row [rowId] of message [messageId], with the row's text without its emoji. */
        fun closing(rowId: String, messageId: String, messages: List<ChatMessage>): Closing? =
            closing(rowId, messages.firstOrNull { it.id == messageId })

        /**
         * The sticker that closes the text row [rowId]: its emoji ends the text, and the art follows it. A
         * reply split around download cards ends in the row `text.<id>.<part>.<segment>` of its last segment.
         */
        fun closing(rowId: String, message: ChatMessage?): Closing? {
            if (message == null) return null
            val ids = rowId.removePrefix("text.${message.id}.").takeIf { it != rowId }?.split('.') ?: return null
            val index = ids[0].toIntOrNull() ?: return null
            val text = message.parts.getOrNull(index) as? ChatPart.Text ?: return null
            val part = message.parts.getOrNull(index + 1) as? ChatPart.Data ?: return null
            val sticker = from(part.name, part.data) ?: return null
            val shown = when (ids.size) {
                1 -> text.text
                2 -> ReplyFiles.segments(text.text).let { segments ->
                    (segments.lastOrNull() as? ReplyFiles.Segment.Text)?.text?.takeIf { ids[1].toIntOrNull() == segments.lastIndex }
                } ?: return null
                else -> return null
            }.trimEnd()
            if (!shown.endsWith(sticker.emoji)) return null
            return Closing(sticker, shown.removeSuffix(sticker.emoji).trimEnd())
        }
    }
}
