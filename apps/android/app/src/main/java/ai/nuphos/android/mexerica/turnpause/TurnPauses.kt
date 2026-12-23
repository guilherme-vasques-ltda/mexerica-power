package ai.nuphos.android.mexerica.turnpause

import ai.nuphos.android.R
import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.data.NuphosApi
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import java.util.concurrent.ConcurrentHashMap
import kotlinx.coroutines.CancellationException

/** What a decision came to, in words: on its card, or in its place once the card has gone. */
data class PauseNotice(val pauseId: String, val text: Int, val name: String? = null, val failed: Boolean = false)

/**
 * The open pauses of a conversation, or of a chat with Bots ([chat]), as the server last listed them.
 * Nothing is decided here: a decision is sent once and the list is read again.
 */
class TurnPauses(
    private val token: String,
    private val teamId: String,
    private val conversationId: String,
    private val chat: Boolean = false,
    private val http: suspend (method: String, path: String, query: List<Pair<String, String>>, body: JsonValue?) -> String = { method, path, query, body ->
        AgentChatApi.send(method, path, token, query, body)
    },
    private val clock: () -> Long = System::currentTimeMillis,
) {
    var capabilities by mutableStateOf(TurnPauseCapabilities.OFF)
        private set
    var list by mutableStateOf(emptyList<TurnPause>())
        private set
    /** The decision on its way for a pause; its buttons are off until the server answers. */
    var working by mutableStateOf(emptyMap<String, PauseAction>())
        private set
    var notice by mutableStateOf<PauseNotice?>(null)
        private set
    /** Bumped by the live frame of a turn that paused, which only says when to read again. */
    var signals by mutableStateOf(0)
        private set
    private var reads = 0

    private val team = listOf("teamId" to teamId)

    /** `atlas-turn-guard`; its other guards are not a pause. */
    fun guard(frame: JsonValue) {
        if (frame["guard"]?.stringValue == "paused") signals++
    }

    fun dismiss(shown: PauseNotice) {
        if (notice == shown) notice = null
    }

    /** False when the server could not be asked: what it last listed stays. An older read never replaces a newer one. */
    suspend fun refresh(): Boolean {
        val read = ++reads
        val offered = readCapabilities()
        if (read == reads) capabilities = offered
        val found = if (!offered.offered || (chat && !offered.chats)) emptyList() else try {
            if (chat) TurnPause.ofChat(http("GET", "agent/conversations/$conversationId/mexerica-turn-pauses", team, null))
            else TurnPause.ofConversation(http("GET", "agent/conversations/$conversationId/mexerica-turn-pause", team, null), conversationId)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            if (status(e) !in setOf(403, 404)) return false
            emptyList()
        }
        if (read == reads) list = found
        return true
    }

    suspend fun answer(pause: TurnPause, action: PauseAction, target: PauseCandidate? = null) {
        if (!pause.canDecide || pause.id in working) return
        working = working + (pause.id to action)
        notice = null
        try {
            val body = if (target == null) JsonValue.obj() else JsonValue.obj("targetSessionId" to JsonValue.Str(target.sessionId))
            val failure = try {
                http("POST", "agent/conversations/${pause.sessionId}/mexerica-turn-pause/${NuphosApi.requirePathId(pause.id)}/${action.path}", team, body)
                null
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                FAILURES[status(e)] ?: R.string.mexerica_turn_pause_failed
            }
            // The server answered, so what it lists now is the truth; unread, the settled card still goes.
            if (failure != R.string.mexerica_turn_pause_failed && !refresh()) list = list.filterNot { it.id == pause.id }
            notice = when {
                failure != null -> PauseNotice(pause.id, failure, failed = true)
                action == PauseAction.Cancel -> PauseNotice(pause.id, R.string.mexerica_turn_pause_cancelled)
                target != null -> PauseNotice(pause.id, R.string.mexerica_turn_pause_reassigned, target.title)
                else -> null
            }
        } finally {
            working = working - pause.id
        }
    }

    /** Asked once per account and server and kept for five minutes; only an answer is kept, and a 404 is one. */
    private suspend fun readCapabilities(): TurnPauseCapabilities {
        val key = "${NuphosApi.baseUrl(token)}|${token.hashCode()}"
        cache[key]?.takeIf { clock() - it.second < TTL_MILLIS }?.let { return it.first }
        val read = try {
            TurnPauseCapabilities.decode(http("GET", "agent/mexerica-turn-pause/capabilities", emptyList(), null))
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            if (status(e) != 404) return TurnPauseCapabilities.OFF
            TurnPauseCapabilities.OFF
        }
        cache[key] = read to clock()
        return read
    }

    companion object {
        /** Sent with every message, so the server knows this app can show the card; an older one ignores it. */
        val ANNOUNCED = "turnPause" to JsonValue.Bool(true)

        const val TTL_MILLIS = 5 * 60 * 1000L
        private val FAILURES = mapOf(
            409 to R.string.mexerica_turn_pause_settled,
            410 to R.string.mexerica_turn_pause_expired,
            404 to R.string.mexerica_turn_pause_gone,
            403 to R.string.mexerica_turn_pause_refused,
        )
        private val cache = ConcurrentHashMap<String, Pair<TurnPauseCapabilities, Long>>()

        internal fun clearCache() = cache.clear()

        private fun status(e: Exception): Int? = (e as? AgentChatApi.Conflict.Other)?.status
    }
}
