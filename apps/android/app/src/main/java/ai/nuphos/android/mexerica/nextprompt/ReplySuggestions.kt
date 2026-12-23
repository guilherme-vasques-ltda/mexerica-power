package ai.nuphos.android.mexerica.nextprompt

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.data.NuphosApi
import ai.nuphos.android.model.ChannelPost
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import java.time.Duration
import java.time.Instant

/** Whether an AI the person connected can write suggestions. */
enum class ReplyAi { Ready, Unsupported, Missing }

data class ReplySwitch(val enabled: Boolean, val ai: ReplyAi)

/** What the person may answer to the Bot's newest message (MEP-1770). */
data class ReplyOffer(val messageId: String, val options: List<String>)

internal typealias ReplyRequest = suspend (method: String, query: List<Pair<String, String>>, body: JsonValue?) -> String

/** The person's own switch and the suggestions for one Bot message. An older server answers 404. */
class ReplySuggestionsApi(private val request: ReplyRequest) {
    constructor(token: String) : this({ method, query, body ->
        // The server waits up to 20 s for the person's own AI.
        AgentChatApi.send(method, "mexerica-reply-suggestions", token, query, body, timeoutSeconds = 40)
    })

    suspend fun read(teamId: String): ReplySwitch? {
        val reply = try {
            JsonValue.parse(request("GET", listOf("teamId" to teamId), null))
        } catch (failure: NuphosApi.Failure.Http) {
            if (failure.code == 404) return null
            throw failure
        }
        if (reply?.get("version")?.numberValue != 1.0) return null
        val ai = when (reply["ai"]?.stringValue) {
            "ready" -> ReplyAi.Ready
            "unsupported" -> ReplyAi.Unsupported
            "missing" -> ReplyAi.Missing
            else -> return null
        }
        return ReplySwitch(reply["enabled"]?.boolValue ?: return null, ai)
    }

    suspend fun save(enabled: Boolean) {
        val reply = JsonValue.parse(request("PUT", emptyList(), JsonValue.Obj(mapOf("enabled" to JsonValue.Bool(enabled)))))
        if (reply?.get("version")?.numberValue != 1.0 || reply["enabled"]?.boolValue != enabled) throw NuphosApi.Failure.InvalidResponse
    }

    suspend fun suggest(channelId: String, messageId: String): List<String> {
        val body = JsonValue.Obj(mapOf("channelId" to JsonValue.Str(channelId), "messageId" to JsonValue.Str(messageId)))
        val reply = JsonValue.parse(request("POST", emptyList(), body))
        if (reply?.get("version")?.numberValue != 1.0 || reply["messageId"]?.stringValue != messageId) return emptyList()
        return reply["suggestions"]?.arrayValue.orEmpty().mapNotNull { it.stringValue?.trim()?.takeIf(String::isNotEmpty) }.take(3)
    }
}

object ReplySuggestions {
    /** A chat just opened waits this long before asking, so passing by asks for nothing. The server itself waits for the Bot to settle. */
    const val SETTLE_MS = 600L
    /** Opening an old chat asks for nothing. */
    private val FRESH: Duration = Duration.ofHours(24)

    /** Each account's switch, so the chat and Settings always agree. */
    private val switches = mutableStateMapOf<String, ReplySwitch>()

    fun of(account: String?): ReplySwitch? = account?.let(switches::get)

    /** Reads it again; one that can't be read keeps what was last known. */
    suspend fun load(account: String, teamId: String, api: ReplySuggestionsApi) {
        val read = try {
            api.read(teamId)
        } catch (failure: CancellationException) {
            throw failure
        } catch (_: Exception) {
            return
        }
        if (read == null) switches.remove(account) else switches[account] = read
    }

    /** Changes only once the server confirms; false otherwise. */
    suspend fun set(account: String, enabled: Boolean, api: ReplySuggestionsApi): Boolean = try {
        api.save(enabled)
        switches[account]?.let { switches[account] = it.copy(enabled = enabled) }
        true
    } catch (failure: CancellationException) {
        throw failure
    } catch (_: Exception) {
        false
    }

    /** The Bot's newest message, when it is the last thing said and recent. */
    fun answerable(posts: List<ChannelPost>, now: Instant = Instant.now()): String? {
        val last = posts.lastOrNull()?.takeIf { it.isAgent && !it.isRecord && !it.sending } ?: return null
        val sentAt = last.sentAt ?: return null
        return last.id.takeIf { Duration.between(sentAt, now) < FRESH }
    }
}

/**
 * Suggested replies for the person's private chat with their Bot. [free] says nothing else in the chat
 * waits for them: a question or an approval always comes first. While the Bot is still [working] they are
 * written, so they are ready when it finishes, and never shown.
 */
@Composable
fun rememberReplyOffer(
    account: String?, teamId: String, channelId: String, posts: List<ChannelPost>, free: Boolean, working: Boolean, api: ReplySuggestionsApi,
): ReplyOffer? {
    val answers = remember(account, channelId) { mutableStateMapOf<String, List<String>>() }
    var settled by remember(account, channelId) { mutableStateOf<String?>(null) }
    var opened by remember(account, channelId) { mutableStateOf(false) }
    val loaded = posts.isNotEmpty()
    LaunchedEffect(account, teamId, free) {
        if (free && account != null) ReplySuggestions.load(account, teamId, api)
    }
    val switch = ReplySuggestions.of(account)
    val newest = ReplySuggestions.answerable(posts)
    val id = if (free && switch?.enabled == true && switch.ai == ReplyAi.Ready) newest else null
    LaunchedEffect(account, channelId, loaded, newest) {
        if (!loaded) return@LaunchedEffect
        val arrived = opened
        opened = true
        if (newest == null) return@LaunchedEffect
        if (!arrived) delay(ReplySuggestions.SETTLE_MS)
        settled = newest
    }
    LaunchedEffect(account, channelId, id, settled) {
        if (id == null || settled != id || id in answers) return@LaunchedEffect
        answers[id] = try {
            api.suggest(channelId, id)
        } catch (failure: CancellationException) {
            throw failure
        } catch (_: Exception) {
            emptyList()
        }
    }
    return id?.takeUnless { working }?.let(answers::get)?.takeIf { it.isNotEmpty() }?.let { ReplyOffer(id, it) }
}
