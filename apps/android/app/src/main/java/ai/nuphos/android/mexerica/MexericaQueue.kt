package ai.nuphos.android.mexerica

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import ai.nuphos.android.R
import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.data.NuphosApi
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

    /** Messages this app queued with text alone: "Send now" can hand the runtime all of them. */
    var textOnly by mutableStateOf(emptySet<String>())
        private set

    /** Records what this app queued: steering sends text only, so a message with attachments never steers. */
    fun noteQueued(id: String, attachments: Boolean) {
        textOnly = if (attachments) textOnly - id else textOnly + id
    }

    /** "Send now" only for a message whose whole content the app holds: queued here with text alone,
     *  and short enough that the queue did not cut it. Any other stays in the queue. */
    fun canSendNow(item: AgentChatApi.QueuedMessage): Boolean =
        item.id in textOnly && item.text.isNotEmpty() && item.text.length < QUEUED_TEXT_LIMIT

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

    /** Puts the person's own waiting messages in [ids] order; the server's actual order, or null when it refused. */
    suspend fun reorder(ids: List<String>): List<String>? {
        if (!capabilities.queueReorder || busy) return null
        busy = true
        notice = null
        return try {
            val body = JsonValue.obj("ids" to JsonValue.Arr(ids.map { JsonValue.Str(it) }))
            val response = JsonValue.parse(http("POST", "agent/conversations/$sessionId/mexerica-queue/order", body))
            if (response?.get("ok")?.boolValue != true) throw NuphosApi.Failure.InvalidResponse
            response["ids"]?.arrayValue?.mapNotNull { it.stringValue } ?: throw NuphosApi.Failure.InvalidResponse
        } catch (e: CancellationException) { throw e }
        catch (_: Exception) { notice = R.string.mexerica_queue_reorder_failed; null }
        finally { busy = false }
    }

    companion object {
        const val TTL_MILLIS = 5 * 60 * 1000L
        /** The server keeps this many UTF-16 units of a waiting message's text; a longer one reads cut short. */
        const val QUEUED_TEXT_LIMIT = 4_000
        private val cache = java.util.concurrent.ConcurrentHashMap<String, Pair<MexericaQueueCapabilities, Long>>()

        internal fun clearCache() = cache.clear()

        /** [items] in [order] where it names them; anything it does not name keeps its place after. */
        fun arranged(items: List<AgentChatApi.QueuedMessage>, order: List<String>?): List<AgentChatApi.QueuedMessage> {
            order ?: return items
            val byId = items.associateBy { it.id }
            val first = order.mapNotNull { byId[it] }
            return first + items.filterNot { it in first }
        }

        /** [ids] with the one at [from] moved to [to]. */
        fun moved(ids: List<String>, from: Int, to: Int): List<String> {
            if (from !in ids.indices || to !in ids.indices || from == to) return ids
            return ids.toMutableList().apply { add(to, removeAt(from)) }
        }
    }
}
