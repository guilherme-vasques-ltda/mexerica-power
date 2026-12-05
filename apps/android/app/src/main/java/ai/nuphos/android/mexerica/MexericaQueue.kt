package ai.nuphos.android.mexerica

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import kotlinx.coroutines.CancellationException

/** What the server announces on `/agent/mexerica-queue/capabilities`; every key off when it says nothing. */
data class MexericaQueueCapabilities(
    val queueFirst: Boolean = false,
    val queueReorder: Boolean = false,
) {
    val any get() = queueFirst || queueReorder

    companion object {
        val OFF = MexericaQueueCapabilities()

        /** Anything but a JSON object is an older server: everything stays off. */
        fun decode(data: String?): MexericaQueueCapabilities {
            val json = data?.let { JsonValue.parse(it) }?.takeIf { it is JsonValue.Obj } ?: return OFF
            return MexericaQueueCapabilities(
                queueFirst = json["queueFirst"]?.boolValue == true,
                queueReorder = json["queueReorder"]?.boolValue == true,
            )
        }
    }
}

/**
 * The chat queue's Mexerica actions (MEP-162), each only when the server announces it;
 * otherwise the app behaves as upstream.
 */
class MexericaQueue(
    private val token: String,
    private val teamId: String,
    private val sessionId: String,
    private val http: suspend (method: String, path: String, body: JsonValue?) -> String = { method, path, body ->
        AgentChatApi.send(method, path, token, listOf("teamId" to teamId), body)
    },
    private val clock: () -> Long = System::currentTimeMillis,
) {
    var capabilities by mutableStateOf(MexericaQueueCapabilities.OFF)
        internal set
    var busy by mutableStateOf(false)
        private set
    /** A short note for the strip, as a string resource. */
    var notice by mutableStateOf<Int?>(null)
        private set

    /** A message sent while the agent works waits in the server queue; steering is only "Send now". */
    val queueFirst get() = capabilities.queueFirst

    /** Reads the capabilities once per account and team, kept for five minutes; a failure is "all off". */
    suspend fun ensureCapabilities() {
        val key = "$teamId|${token.hashCode()}"
        cache[key]?.takeIf { clock() - it.second < TTL_MILLIS }?.let { capabilities = it.first; return }
        val read = try {
            MexericaQueueCapabilities.decode(http("GET", "agent/mexerica-queue/capabilities", null))
        } catch (e: CancellationException) { throw e }
        catch (_: AgentChatApi.Conflict) { MexericaQueueCapabilities.OFF }
        catch (_: Exception) { capabilities = MexericaQueueCapabilities.OFF; return }
        cache[key] = read to clock()
        capabilities = read
    }

    /** The server queue, as `AgentChatApi.queue` reads it, after checking what the server announces. */
    suspend fun read(): AgentChatApi.Queue {
        ensureCapabilities()
        return AgentChatApi.decodeQueue(http("GET", "agent/conversations/$sessionId/queue", null))
    }

    companion object {
        const val TTL_MILLIS = 5 * 60 * 1000L
        private val cache = java.util.concurrent.ConcurrentHashMap<String, Pair<MexericaQueueCapabilities, Long>>()

        internal fun clearCache() = cache.clear()
    }
}
