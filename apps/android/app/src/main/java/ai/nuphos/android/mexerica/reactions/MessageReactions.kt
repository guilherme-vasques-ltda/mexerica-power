package ai.nuphos.android.mexerica.reactions

import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.model.ChatMessage
import ai.nuphos.android.model.ChatPart
import ai.nuphos.android.model.ReplyFiles
import androidx.compose.runtime.mutableStateMapOf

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
 * This device's own changes to a message's reactions, drawn over what the server sends: one on its
 * way, and one the server confirmed, until the session takes in a read it started after that. A
 * change's [Change.confirmedAt] is the session's count of reads started ([ReactionReads.begun])
 * when the server confirmed it; once a later read is taken in, only the server counts.
 */
data class PendingReactions(private val changes: Map<String, List<Change>> = emptyMap()) {
    data class Change(val emoji: String, val me: MessageReaction.Reactor, val adding: Boolean, val id: Long = 0, val confirmedAt: Long? = null)

    private fun live(messageId: String, read: Long) =
        changes[messageId].orEmpty().filter { it.confirmedAt == null || it.confirmedAt >= read }

    /** The reactions to draw for [messageId]: the server's [server], from the read started [read]th, with this device's changes. */
    fun reactions(messageId: String, server: List<MessageReaction>?, read: Long): List<MessageReaction>? =
        live(messageId, read).fold(server) { list, change -> MessageReactions.toggled(list, change.emoji, change.me, change.adding) }

    /** Whether a change to this message is still on its way. */
    fun sending(messageId: String) = changes[messageId].orEmpty().any { it.confirmedAt == null }

    fun show(change: Change, messageId: String, read: Long) =
        put(messageId, live(messageId, read).filterNot { it.emoji == change.emoji } + change)

    fun confirm(messageId: String, id: Long, read: Long) =
        put(messageId, changes[messageId].orEmpty().map { if (it.id == id) it.copy(confirmedAt = read) else it })

    /** Takes back the change [id] alone. */
    fun drop(messageId: String, id: Long) = put(messageId, changes[messageId].orEmpty().filterNot { it.id == id })

    private fun put(messageId: String, list: List<Change>) =
        PendingReactions(if (list.isEmpty()) changes - messageId else changes + (messageId to list))
}

/**
 * The reads of each session's messages (by its id): [begin] numbers a read as it starts, and [note]
 * records that the session took in the one it numbered [started].
 */
class ReactionReads {
    private val begun = mutableMapOf<String, Long>()
    private val taken = mutableStateMapOf<String, Long>()

    /** The newest read the session took in, by the number [begin] gave it. */
    fun of(sessionId: String): Long = taken[sessionId] ?: 0L

    /** How many reads the session has started. */
    @Synchronized fun begun(sessionId: String): Long = begun[sessionId] ?: 0L

    @Synchronized fun begin(sessionId: String): Long = (begun(sessionId) + 1).also { begun[sessionId] = it }

    fun note(sessionId: String, started: Long) { if (started > of(sessionId)) taken[sessionId] = started }

    companion object {
        val shared = ReactionReads()
    }
}
