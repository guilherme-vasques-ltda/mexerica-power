package ai.nuphos.android.mexerica.messagesearch

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.Http
import ai.nuphos.android.data.Instants
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.model.ChatMessage
import ai.nuphos.android.model.ReadableChatMessagesSerializer
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CancellationException
import kotlinx.serialization.Serializable
import java.time.Instant

/** One message the server found (MEP-1743), in a conversation the person can open. */
data class MessageHit(
    val sessionId: String,
    val conversationTitle: String,
    val isChannel: Boolean,
    val isBot: Boolean,
    val messageId: String,
    val messageIndex: Int,
    val senderName: String?,
    val createdAt: Instant?,
    /** The attachment whose name or text matched, when it was not the message itself. */
    val fileName: String?,
    val snippet: String,
    /** Where the words are in [snippet]. */
    val matches: List<IntRange>,
) {
    val key: String get() = "$sessionId:$messageId"

    /** The message to open, with the words as they are written in it. */
    val target: MessageTarget get() = MessageTarget(messageId, messageIndex, matches.firstOrNull()?.let(snippet::substring))
}

data class MessageHits(val hits: List<MessageHit>, val nextCursor: String?, val indexing: Boolean)

/** A page of older messages; [firstIndex] is the position of its first one in the conversation. */
@Serializable
data class MessagePage(
    @Serializable(with = ReadableChatMessagesSerializer::class)
    val messages: List<ChatMessage> = emptyList(),
    val firstIndex: Int = 0,
)

/** The server has no search inside messages. */
class MessageSearchMissing : Exception()

object MessageSearchContract {
    const val MAX_QUERY = 200
    const val PAGE = 20

    /** Fields this app does not know are ignored; a hit that cannot be opened is left out. */
    fun parse(json: JsonValue?): MessageHits {
        val hits = json?.get("hits")?.arrayValue ?: throw IllegalStateException("hits")
        return MessageHits(hits.mapNotNull(::hit), json["nextCursor"]?.stringValue?.takeIf { it.isNotEmpty() },
            json["indexingPending"]?.boolValue == true)
    }

    private fun hit(json: JsonValue): MessageHit? {
        val kind = json["conversationKind"]?.stringValue
        if (kind != "channel" && kind != "agent") return null
        val snippet = json["snippet"]?.stringValue.orEmpty()
        return MessageHit(
            sessionId = json["sessionId"]?.stringValue?.takeIf { it.isNotEmpty() } ?: return null,
            conversationTitle = json["conversationTitle"]?.stringValue.orEmpty(),
            isChannel = kind == "channel",
            isBot = json["isBot"]?.boolValue == true,
            messageId = json["messageId"]?.stringValue?.takeIf { it.isNotEmpty() } ?: return null,
            messageIndex = json["messageIndex"]?.numberValue?.toInt()?.takeIf { it >= 0 } ?: return null,
            senderName = json["senderName"]?.stringValue?.takeIf { it.isNotBlank() },
            createdAt = Instants.parse(json["createdAt"]?.stringValue),
            fileName = json["attachment"]?.get("fileName")?.stringValue?.takeIf { it.isNotBlank() },
            snippet = snippet,
            matches = json["matchRanges"]?.arrayValue.orEmpty().mapNotNull { range ->
                val start = range["start"]?.numberValue?.toInt() ?: return@mapNotNull null
                val end = range["end"]?.numberValue?.toInt() ?: return@mapNotNull null
                (start until end).takeIf { start >= 0 && end > start && end <= snippet.length }
            },
        )
    }
}

class MessageSearchApi(private val teamId: String, private val http: suspend (path: String, query: List<Pair<String, String>>) -> String) {
    constructor(token: String, teamId: String) : this(teamId, { path, query -> AgentChatApi.send("GET", path, token, query) })

    suspend fun search(text: String, cursor: String? = null): MessageHits = try {
        MessageSearchContract.parse(JsonValue.parse(http("mexerica-search/messages", listOf("teamId" to teamId,
            "q" to text.trim().take(MessageSearchContract.MAX_QUERY), "limit" to "${MessageSearchContract.PAGE}") +
            listOfNotNull(cursor?.let { "cursor" to it }))))
    } catch (e: AgentChatApi.Conflict.Other) {
        if (e.status == 404) throw MessageSearchMissing() else throw e
    }

    /** The [limit] messages before position [before] of a conversation. */
    suspend fun earlier(sessionId: String, before: Int, limit: Int): MessagePage = Http.json.decodeFromString(MessagePage.serializer(),
        http("agent/conversations/$sessionId/messages", listOf("teamId" to teamId, "before" to "$before", "limit" to "$limit")))
}

/** The Search tab's messages for one workspace. Home keeps it, so coming back from a result finds the list as it was. */
@Stable
class MessageSearchState(private val api: MessageSearchApi?) {
    enum class Phase { Idle, Searching, Failed, Found }

    var phase by mutableStateOf(Phase.Idle)
        private set
    var hits by mutableStateOf<List<MessageHit>>(emptyList())
        private set
    /** Older messages are still being added to the server's search. */
    var indexing by mutableStateOf(false)
        private set
    var loadingMore by mutableStateOf(false)
        private set
    var moreFailed by mutableStateOf(false)
        private set
    /** False once a server answered that it has no such search: nothing about messages is shown then. */
    var available by mutableStateOf(api != null)
        private set
    private var cursor by mutableStateOf<String?>(null)
    val hasMore: Boolean get() = cursor != null
    private var query = ""

    fun clear() {
        query = ""; hits = emptyList(); cursor = null; indexing = false; moreFailed = false; phase = Phase.Idle
    }

    /** [wait] runs before the request, so typing on cancels it. */
    suspend fun search(text: String, wait: suspend () -> Unit = {}) {
        val asked = text.trim()
        if (asked.isEmpty() || api == null || !available) { clear(); return }
        if (asked == query && phase == Phase.Found) return
        clear()
        query = asked
        phase = Phase.Searching
        wait()
        try {
            val page = api.search(asked)
            if (asked != query) return
            hits = page.hits.distinctBy { it.key }
            cursor = page.nextCursor
            indexing = page.indexing
            phase = Phase.Found
        } catch (e: CancellationException) {
            throw e
        } catch (_: MessageSearchMissing) {
            available = false
            clear()
        } catch (_: Exception) {
            if (asked == query) phase = Phase.Failed
        }
    }

    suspend fun more() {
        val asked = query
        val from = cursor ?: return
        if (api == null || loadingMore) return
        loadingMore = true
        moreFailed = false
        try {
            val page = api.search(asked, from)
            if (asked != query || cursor != from) return
            hits = (hits + page.hits).distinctBy { it.key }
            cursor = page.nextCursor?.takeIf { it != from }
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            if (asked == query) moreFailed = true
        } finally {
            loadingMore = false
        }
    }
}
