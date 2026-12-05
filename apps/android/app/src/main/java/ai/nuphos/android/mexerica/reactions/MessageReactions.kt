package ai.nuphos.android.mexerica.reactions

import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.model.ChatMessage
import ai.nuphos.android.model.ChatPart
import ai.nuphos.android.model.ReplyFiles

/**
 * What the server announces on `/agent/mexerica-reactions/capabilities`. Each key is present only
 * when on; an older server answers 404, and that or anything unreadable leaves both parts off.
 */
data class MexericaReactionCapabilities(
    val reactions: Boolean = false,
    val botReactionsSetting: Boolean = false,
) {
    companion object {
        val OFF = MexericaReactionCapabilities()

        fun decode(data: String?): MexericaReactionCapabilities {
            val json = data?.let { JsonValue.parse(it) }?.takeIf { it is JsonValue.Obj } ?: return OFF
            return MexericaReactionCapabilities(
                reactions = json["reactions"]?.boolValue == true,
                botReactionsSetting = json["botReactionsSetting"]?.boolValue == true,
            )
        }
    }
}

/** One emoji on a message and who put it there, in the order the server keeps. */
data class MessageReaction(val emoji: String, val by: List<Reactor>) {
    data class Reactor(val type: String, val id: String, val name: String)

    fun includes(userId: String?): Boolean = userId != null && by.any { it.type == "user" && it.id == userId }
}

object MessageReactions {
    /** The short row offered when adding a reaction. */
    val COMMON = listOf("👍", "❤️", "😂", "🎉", "👀", "✅", "🙏", "😮")

    /** A message's `reactions`, grouped by emoji. Absent or not a list is none; an entry that does not read is skipped. */
    fun decode(json: JsonValue?): List<MessageReaction>? {
        val items = json?.arrayValue ?: return null
        return items.mapNotNull { item ->
            val emoji = item["emoji"]?.stringValue?.takeIf { it.isNotEmpty() } ?: return@mapNotNull null
            val by = item["by"]?.arrayValue.orEmpty().mapNotNull { who ->
                val type = who["type"]?.stringValue ?: return@mapNotNull null
                val id = who["id"]?.stringValue?.takeIf { it.isNotEmpty() } ?: return@mapNotNull null
                MessageReaction.Reactor(type, id, who["name"]?.stringValue.orEmpty())
            }
            if (by.isEmpty()) null else MessageReaction(emoji, by)
        }.ifEmpty { null }
    }

    /** [groups] with [me] added to or taken from [emoji]; an emoji no one keeps goes away. */
    fun toggled(groups: List<MessageReaction>?, emoji: String, me: MessageReaction.Reactor, adding: Boolean): List<MessageReaction>? {
        val result = groups.orEmpty().toMutableList()
        val index = result.indexOfFirst { it.emoji == emoji }
        if (index >= 0) {
            val others = result[index].by.filterNot { it.type == me.type && it.id == me.id }
            val by = if (adding) others + me else others
            if (by.isEmpty()) result.removeAt(index) else result[index] = result[index].copy(by = by)
        } else if (adding) {
            result += MessageReaction(emoji, listOf(me))
        }
        return result.ifEmpty { null }
    }

    /** One emoji exactly as the server takes it (see [ReactionEmoji]), or null. */
    fun single(text: String): String? = ReactionEmoji.normalize(text)

    /** The person's bot reactions setting: on unless the server says `false`. */
    fun botReactions(data: String?): Boolean =
        data?.let { JsonValue.parse(it) }?.get("botReactions")?.boolValue != false

    /** `…/messages/:id/reactions/:emoji`; the request percent-encodes the emoji as one path segment. */
    fun path(sessionId: String, messageId: String, emoji: String) =
        "agent/conversations/$sessionId/messages/$messageId/reactions/$emoji"

    /** The id of the transcript row for [message]'s last text, where its reactions go. */
    fun lastTextRow(message: ChatMessage): String? {
        for (pi in message.parts.indices.reversed()) {
            val part = message.parts[pi] as? ChatPart.Text ?: continue
            val segments = ReplyFiles.segments(part.text)
            val si = segments.indexOfLast { it is ReplyFiles.Segment.Text && it.text.isNotBlank() }
            if (si < 0) continue
            return if (segments.size == 1) "text.${message.id}.$pi" else "text.${message.id}.$pi.$si"
        }
        return null
    }
}

/**
 * What this device shows while its own change to a message's reactions is on its way, and once
 * the server confirmed it until the server's own reactions for that message come back changed.
 * An entry is only ever shown over the server state it was made from, so a later change from
 * another device is never covered.
 */
data class PendingReactions(private val shown: Map<String, Entry> = emptyMap()) {
    data class Entry(val base: List<MessageReaction>?, val value: List<MessageReaction>?, val sending: Boolean)

    fun reactions(messageId: String, server: List<MessageReaction>?): List<MessageReaction>? {
        val entry = shown[messageId] ?: return server
        return if (entry.base == server) entry.value else server
    }

    /** Whether a change to this message is still on its way. */
    fun sending(messageId: String) = shown[messageId]?.sending == true

    fun show(value: List<MessageReaction>?, messageId: String, server: List<MessageReaction>?) =
        PendingReactions(shown + (messageId to Entry(server, value, sending = true)))

    /** The server took the change: it stays only while the server state it was made from is still the one read. */
    fun confirmed(messageId: String, server: List<MessageReaction>?): PendingReactions {
        val entry = shown[messageId] ?: return this
        return if (entry.base == server) PendingReactions(shown + (messageId to entry.copy(sending = false))) else drop(messageId)
    }

    /** The server's reactions for the message as read now; a confirmed change made over other ones goes away. */
    fun read(messageId: String, server: List<MessageReaction>?): PendingReactions {
        val entry = shown[messageId] ?: return this
        return if (!entry.sending && entry.base != server) drop(messageId) else this
    }

    fun drop(messageId: String) = PendingReactions(shown - messageId)
}
