package ai.nuphos.android.mexerica.keptchats

import android.content.Context
import androidx.core.content.edit
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.data.NuphosApi
import ai.nuphos.android.model.AgentConversation
import ai.nuphos.android.model.AgentConversationDetail
import ai.nuphos.android.model.ChatMessage
import ai.nuphos.android.model.ChatPart
import ai.nuphos.android.model.TransferUpload
import ai.nuphos.android.session.LaunchChats
import ai.nuphos.android.widget.BotWidgets
import java.io.File
import java.io.IOException

/**
 * What of a person's chats stays on this device, as on the computer: who wrote, when and the words.
 * Steps, reasoning, images and files do not, nor anything said to a reserved Bot or in what belongs to it.
 */
object KeptChats {
    /** Reserved, or still kept with a reserved Bot that left it. */
    val AgentConversation.closed: Boolean
        get() = reservedFromBots || externalBotDirect == true || externalBotPrivateRoom == true || reservedMemberId != null

    private val AgentConversationDetail.closed: Boolean
        get() = reservedFromBots == true || externalBotDirect == true || externalBotPrivateRoom == true || reservedMemberId != null

    /** The conversations this one belongs to: its Bot's, the one it came from, the Bots in it. */
    private val AgentConversation.above: List<String>
        get() = listOfNotNull(parentSessionId, botTopicOf?.stringValue, credentialSource?.get("sessionId")?.stringValue) + agentSessionIds.orEmpty()

    private val AgentConversationDetail.above: List<String>
        get() = listOfNotNull(parentSessionId, botTopicOf?.stringValue, credentialSource?.get("sessionId")?.stringValue) + agentSessionIds.orEmpty()

    /** What the last listing told apart: [open] chats may stay, [shut] ones may not. */
    data class Known(val open: Set<String> = emptySet(), val shut: Set<String> = emptySet()) {
        fun mayKeep(id: String, detail: AgentConversationDetail) = !detail.closed && id !in shut &&
            (detail.isOwner != false || id in open) && detail.above.all { it in open }
    }

    /** None that is reserved stays, nor one that belongs to a conversation not known to be open. */
    fun known(rows: List<AgentConversation>): Known {
        val ids = rows.mapTo(mutableSetOf()) { it.sessionId }
        val open = ids.toMutableSet().apply { rows.forEach { if (it.closed) remove(it.sessionId) } }
        do {
            val gone = rows.filter { it.sessionId in open && !open.containsAll(it.above) }.map { it.sessionId }
            open.removeAll(gone.toSet())
        } while (gone.isNotEmpty())
        return Known(open, ids - open)
    }

    /**
     * The rows a launch shows. A Bot or a chat that may not stay keeps only its name and face, so a tap
     * can say it needs a connection; a Task of it goes whole, since its title tells what was asked.
     */
    fun rows(rows: List<AgentConversation>, open: Set<String>): List<AgentConversation> = rows.mapNotNull { row ->
        when {
            row.sessionId in open -> row.copy(inputRequests = null)
            row.isBot || row.isChannel -> withoutWords(row)
            else -> null
        }
    }

    // Built anew, so a field added later is left out until someone names it here.
    private fun withoutWords(row: AgentConversation) = AgentConversation(
        sessionId = row.sessionId, teamId = row.teamId, title = row.title, messageCount = row.messageCount,
        createdAt = row.createdAt, lastActiveAt = row.lastActiveAt, archivedAt = row.archivedAt, owner = row.owner,
        isOwner = row.isOwner, watching = row.watching, readOnly = row.readOnly, activitySource = row.activitySource,
        activitySeq = row.activitySeq, readSeq = row.readSeq, readMarkVersion = row.readMarkVersion, unread = row.unread,
        parentSessionId = row.parentSessionId, canManage = row.canManage, canArchive = row.canArchive,
        agentRuntime = row.agentRuntime, runtimeId = row.runtimeId, runtimeLabel = row.runtimeLabel, kind = row.kind,
        group = row.group, faces = row.faces, groupPhoto = row.groupPhoto, avatar = row.avatar,
        visualOnlyAvatar = row.visualOnlyAvatar, avatarBackground = row.avatarBackground,
        reservedFromBots = row.reservedFromBots, reservedMemberId = row.reservedMemberId,
        externalBotDirect = row.externalBotDirect, externalBotPrivateRoom = row.externalBotPrivateRoom,
        botTopicOf = row.botTopicOf, credentialSource = row.credentialSource, agentSessionIds = row.agentSessionIds,
    )

    private val METADATA = setOf("version", "source", "sender", "sentAt", "sourceSessionId", "replyTo", "answeredIn",
        "requestId", "channelPost", "voice")
    // Parts nobody sees in the chat, so nothing is missing without them.
    private val UNSEEN = setOf("data-model-context", "data-mexerica-turn", "step-start")

    /** A chat's read reduced to its words. A field not named here is never written. */
    fun words(detail: AgentConversationDetail): AgentConversationDetail {
        var cut = false
        val messages = detail.messages.map { message ->
            val uploads = TransferUpload.display(message.parts).uploads.isNotEmpty()
            val texts = message.parts.mapNotNull { part ->
                val text = (part as? ChatPart.Text)?.text
                if (text != null && !(uploads && text.startsWith("[The user uploaded "))) ChatPart.Text(text = text, state = ChatPart.StreamState.Done)
                else { if (part.json["type"]?.stringValue !in UNSEEN) cut = true; null }
            }
            ChatMessage(message.id, message.role, texts, message.createdAt, metadata(message.metadata), message.turnOrigin,
                message.stoppedByUser, isUnreadable = message.isUnreadable)
        }
        return AgentConversationDetail(
            messages = messages, messagesFirstIndex = detail.messagesFirstIndex, watching = detail.watching,
            readOnly = detail.readOnly, isOwner = detail.isOwner, canManage = detail.canManage, canArchive = detail.canArchive,
            shareable = detail.shareable, agentRuntime = detail.agentRuntime, runtimeId = detail.runtimeId,
            runtimeLabel = detail.runtimeLabel, transcriptUpdatedAt = detail.transcriptUpdatedAt, activitySeq = detail.activitySeq,
            readSeq = detail.readSeq, readMarkVersion = detail.readMarkVersion, unread = detail.unread, title = detail.title,
            archivedAt = detail.archivedAt, credentialAccess = detail.credentialAccess, credentialSource = detail.credentialSource,
            kind = detail.kind, messageCount = detail.messageCount, faces = detail.faces, groupPhoto = detail.groupPhoto,
            group = detail.group, avatar = detail.avatar, questionsBotId = detail.questionsBotId, canRewind = detail.canRewind,
            rewinds = detail.rewinds, agentSessionIds = detail.agentSessionIds, mexericaCut = cut,
        )
    }

    private fun metadata(value: JsonValue?): JsonValue? =
        (value as? JsonValue.Obj)?.let { all -> JsonValue.Obj(all.value.filterKeys { it in METADATA }) }

    /** The server was not reached, so a chat this device does not keep opens once the connection is back. */
    fun needsConnection(e: Throwable) = e is IOException || e is NuphosApi.Failure.Offline ||
        e is NuphosApi.Failure.Unreachable || e is NuphosApi.Failure.TimedOut

    private const val PREFERENCES = "mexerica.kept-chats"
    private const val WORDS_ONLY = "wordsOnly"

    /**
     * Earlier versions kept whole chats, steps and reserved Bots included, and nothing in those files tells
     * them all apart: the first launch of this one erases them, and the posts the widgets held.
     */
    fun eraseWholeChats(context: Context) {
        val done = context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE)
        if (done.getBoolean(WORDS_ONLY, false)) return
        eraseWholeChats(LaunchChats.directory(context))
        context.getSharedPreferences("nuphos.launch-lists", Context.MODE_PRIVATE).edit(commit = true) { clear() }
        BotWidgets.forgetPosts(context)
        done.edit(commit = true) { putBoolean(WORDS_ONLY, true) }
    }

    /** A model picked for a chat's next reply is no part of what was said, so it stays. */
    internal fun eraseWholeChats(directory: File) {
        directory.listFiles()?.filterNot { it.name.endsWith(".model.json") || it.name.endsWith("-teams.json") }?.forEach { it.delete() }
    }
}
