package ai.nuphos.android.mexerica.reactions

import ai.nuphos.android.R
import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CancellationException

/** Reactions on this device: what each server announced, and the changes on their way. */
class MexericaReactionsStore(
    private val http: suspend (method: String, path: String, token: String, query: List<Pair<String, String>>, body: JsonValue?) -> String =
        { method, path, token, query, body -> AgentChatApi.send(method, path, token, query, body) },
    private val clock: () -> Long = System::currentTimeMillis,
    private val reads: ReactionReads = ReactionReads.shared,
) {
    private val announced = mutableStateMapOf<String, MexericaReactionCapabilities>()
    private val readAt = mutableMapOf<String, Long>()

    var pending by mutableStateOf(PendingReactions())
        private set
    private var changes = 0L
    /** A short note after a reaction could not be saved, as a string resource. */
    var notice by mutableStateOf<Int?>(null)

    private fun key(token: String) = token.hashCode().toString()

    fun capabilities(token: String?): MexericaReactionCapabilities =
        token?.let { announced[key(it)] } ?: MexericaReactionCapabilities.OFF

    /** Asks the server once every five minutes; a 404 is "off", a failed read is asked again next time. */
    suspend fun refresh(token: String?, teamId: String?) {
        token ?: return
        val key = key(token)
        readAt[key]?.takeIf { clock() - it < TTL_MILLIS }?.let { return }
        readAt[key] = clock()
        val read = try {
            MexericaReactionCapabilities.decode(http("GET", "agent/mexerica-reactions/capabilities", token,
                teamId?.takeIf { it.isNotEmpty() }?.let { listOf("teamId" to it) }.orEmpty(), null))
        } catch (e: CancellationException) { throw e }
        catch (e: AgentChatApi.Conflict.Other) {
            if (e.status == 404) MexericaReactionCapabilities.OFF else { readAt.remove(key); return }
        } catch (_: Exception) { readAt.remove(key); return }
        if (announced[key] != read) announced[key] = read
    }

    /** The reactions to draw for [messageId]: the server's, with this device's changes not yet read back. */
    fun shown(messageId: String, server: List<MessageReaction>?, sessionId: String): List<MessageReaction>? =
        pending.reactions(messageId, server, reads.of(sessionId))

    /**
     * Adds or takes away the person's [emoji] at once, then reads the message again ([reload]). The
     * confirmed change stays drawn over the server's reactions until the session takes in a read it
     * started after the confirmation; from then on only the server counts. Whether a tap adds or takes away follows
     * what is drawn; a tap while a change to the message is on its way does nothing. A refused
     * reaction goes back; one the server does not take as an emoji (400) goes away without a word.
     */
    suspend fun toggle(emoji: String, messageId: String, reactions: List<MessageReaction>?, me: MessageReaction.Reactor,
                       token: String, teamId: String, sessionId: String, reload: suspend () -> Unit = {}) {
        if (pending.sending(messageId)) return
        val adding = shown(messageId, reactions, sessionId)?.firstOrNull { it.emoji == emoji }?.by
            ?.any { it.type == me.type && it.id == me.id } != true
        val change = PendingReactions.Change(emoji, me, adding, id = ++changes)
        pending = pending.show(change, messageId, reads.of(sessionId))
        try {
            http(if (adding) "PUT" else "DELETE", MessageReactions.path(sessionId, messageId, emoji), token, listOf("teamId" to teamId), null)
        } catch (e: CancellationException) {
            pending = pending.drop(messageId, change.id)
            throw e
        } catch (e: Exception) {
            pending = pending.drop(messageId, change.id)
            val refused = e as? AgentChatApi.Conflict.Other
            notice = when {
                refused?.code == "too_many_reactions" -> R.string.mexerica_reactions_too_many
                refused?.status == 400 -> null
                else -> R.string.mexerica_reactions_failed
            }
            return
        }
        pending = pending.confirm(messageId, change.id, reads.begun(sessionId))
        notice = null
        try { reload() } catch (e: CancellationException) { throw e } catch (_: Exception) {}
    }

    /** The person's setting, or null when the server does not give it (no session, an older server, an error). */
    suspend fun botReactionsOrNull(token: String): Boolean? = try {
        botReactions(token)
    } catch (e: CancellationException) { throw e } catch (_: Exception) { null }

    suspend fun botReactions(token: String): Boolean =
        MessageReactions.botReactions(http("GET", "agent/mexerica-reactions/preference", token, emptyList(), null))

    suspend fun setBotReactions(token: String, on: Boolean): Boolean =
        MessageReactions.botReactions(http("PUT", "agent/mexerica-reactions/preference", token, emptyList(),
            JsonValue.Obj(mapOf("botReactions" to JsonValue.Bool(on)))))

    companion object {
        const val TTL_MILLIS = 5 * 60 * 1000L
        val shared = MexericaReactionsStore()
    }
}
