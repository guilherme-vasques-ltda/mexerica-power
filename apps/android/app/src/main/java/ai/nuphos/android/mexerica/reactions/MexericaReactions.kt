package ai.nuphos.android.mexerica.reactions

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import androidx.compose.runtime.mutableStateMapOf
import kotlinx.coroutines.CancellationException

/** Whether each server announced reactions, and the person's bot reactions setting. */
class MexericaReactionsStore(
    private val http: suspend (method: String, path: String, token: String, query: List<Pair<String, String>>, body: JsonValue?) -> String =
        { method, path, token, query, body -> AgentChatApi.send(method, path, token, query, body) },
    private val clock: () -> Long = System::currentTimeMillis,
) {
    private val announced = mutableStateMapOf<String, MexericaReactionCapabilities>()
    private val readAt = mutableMapOf<String, Long>()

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

    /** Tests only: stands in for the server's answer for [token]; null forgets it. */
    internal fun announce(token: String, capabilities: MexericaReactionCapabilities?) {
        if (capabilities == null) announced.remove(key(token)) else announced[key(token)] = capabilities
    }

    /** The person's setting, or null when the server does not give it (no session, an older server, an error). */
    suspend fun botReactionsOrNull(token: String): Boolean? = try {
        botReactions(token)
    } catch (e: CancellationException) { throw e } catch (_: Exception) { null }

    suspend fun botReactions(token: String): Boolean =
        MexericaBotReactions.decode(http("GET", "agent/mexerica-reactions/preference", token, emptyList(), null))

    suspend fun setBotReactions(token: String, on: Boolean): Boolean =
        MexericaBotReactions.decode(http("PUT", "agent/mexerica-reactions/preference", token, emptyList(),
            JsonValue.Obj(mapOf("botReactions" to JsonValue.Bool(on)))))

    companion object {
        const val TTL_MILLIS = 5 * 60 * 1000L
        val shared = MexericaReactionsStore()
    }
}
