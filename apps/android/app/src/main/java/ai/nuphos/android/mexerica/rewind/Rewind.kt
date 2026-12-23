package ai.nuphos.android.mexerica.rewind

import ai.nuphos.android.R
import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.model.AgentConversationDetail
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import java.net.URLEncoder
import kotlinx.coroutines.CancellationException
import kotlinx.serialization.Serializable

/** What a rewind set aside after [messageId] and can bring back (MEP-1551). */
@Serializable
data class ConversationRewind(val id: String = "", val messageId: String = "", val at: String? = null, val hidden: Int = 0)

sealed interface RewindChange {
    data class To(val messageId: String) : RewindChange
    data class Undo(val rewindId: String) : RewindChange
}

/** A change the server refused, and the sentence that says why. */
data class RewindRefusal(val change: RewindChange, val reason: Int)

class RewindApi(private val http: suspend (path: String, body: JsonValue) -> Unit) {
    constructor(token: String) : this({ path, body -> AgentChatApi.send("POST", path, token, body = body, encodedPath = true) })

    suspend fun send(teamId: String, sessionId: String, change: RewindChange) {
        val path = "agent/conversations/${URLEncoder.encode(sessionId, "UTF-8").replace("+", "%20")}/rewind"
        val team = "teamId" to JsonValue.Str(teamId)
        when (change) {
            is RewindChange.To -> http(path, JsonValue.obj("messageId" to JsonValue.Str(change.messageId), team))
            is RewindChange.Undo -> http("$path/undo", JsonValue.obj("rewindId" to JsonValue.Str(change.rewindId), team))
        }
    }

    companion object {
        /** Desktop's words for the same refusals. */
        fun reason(error: Exception): Int = when (error) {
            is AgentChatApi.Conflict.ConversationBusy -> R.string.mexerica_rewind_busy
            is AgentChatApi.Conflict.Other -> when (error.code) {
                "decision_pending" -> R.string.mexerica_rewind_decision_pending
                "runtime_moving" -> R.string.mexerica_rewind_busy
                "rewind_mixed" -> R.string.mexerica_rewind_mixed
                "rewind_inside_reply" -> R.string.mexerica_rewind_inside_reply
                "rewind_changed", "rewind_not_found", "message_not_found" -> R.string.mexerica_rewind_changed
                else -> R.string.mexerica_rewind_connection
            }
            else -> R.string.mexerica_rewind_connection
        }
    }
}

/** Rewinding one conversation: whether its viewer may, what is set aside, and the change being asked or made. */
@Stable
class Rewinder(
    /** The owner's 1:1 chat with a Bot, whose words also say what happens to group chats (MEP-1787). */
    val chat: Boolean,
    private val lastMessageId: () -> String?,
    private val working: () -> Boolean,
    private val send: suspend (RewindChange) -> Unit,
    private val reread: suspend () -> Unit,
) {
    private var allowed by mutableStateOf(false)
    private var cuts by mutableStateOf<List<ConversationRewind>>(emptyList())
    /** Waiting for the viewer to confirm. */
    var asking by mutableStateOf<RewindChange?>(null)
        private set
    /** Confirmed and on its way. */
    var running by mutableStateOf<RewindChange?>(null)
        private set
    var refusal by mutableStateOf<RewindRefusal?>(null)
        private set

    /** The server refuses while a reply is on its way. */
    val busy: Boolean get() = running != null || working()

    /** Takes what a read says. True when something was set aside or brought back since the last one. */
    fun follow(detail: AgentConversationDetail): Boolean {
        val before = cuts.map { it.id }
        allowed = detail.canRewind == true && detail.readOnly != true
        cuts = detail.rewinds.orEmpty()
        return before != cuts.map { it.id }
    }

    /** Nothing comes after the last message, so it has nothing to rewind. */
    fun offers(messageId: String): Boolean = allowed && lastMessageId() != messageId

    fun after(messageId: String): List<ConversationRewind> = if (allowed) cuts.filter { it.messageId == messageId } else emptyList()

    fun ask(messageId: String) {
        if (offers(messageId) && !busy) asking = RewindChange.To(messageId)
    }

    /** Only what was said since is worth a question: it is set aside in place of what returns. */
    fun undo(rewind: ConversationRewind) {
        if (!allowed || busy) return
        val change = RewindChange.Undo(rewind.id)
        if (lastMessageId() == rewind.messageId) running = change else asking = change
    }

    fun confirm() {
        running = asking
        asking = null
    }

    fun dismiss() {
        asking = null
        refusal = null
    }

    /** Makes the confirmed change, then reads the conversation again whatever the server answered. */
    suspend fun run() {
        val change = running ?: return
        try {
            try {
                send(change)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                refusal = RewindRefusal(change, RewindApi.reason(e))
            }
            reread()
        } finally {
            running = null
        }
    }
}
