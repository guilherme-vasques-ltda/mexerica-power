package ai.nuphos.android.mexerica.nextprompt

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.data.NuphosApi
import ai.nuphos.android.model.ChannelPost
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import java.time.Duration
import java.time.Instant

/** Whether an AI the person connected can write suggestions. */
enum class ReplyAi { Ready, Unsupported, Missing }

data class ReplySwitch(
    val enabled: Boolean,
    val ai: ReplyAi,
    val preferences: ReplyPreferences? = null,
    val models: List<ReplyModel> = emptyList(),
    val revision: String? = null,
    val decisionModels: List<ReplyModel> = emptyList(),
)

data class ReplySelection(val runtimeId: String, val model: String)
data class ReplyModel(val selection: ReplySelection, val label: String)
sealed interface ReplyDecision {
    data object Off : ReplyDecision
    data object Chat : ReplyDecision
    data class Model(val selection: ReplySelection) : ReplyDecision
}

data class ReplyPreferences(
    val selection: ReplySelection?,
    val prompt: String,
    val personalize: Boolean,
    // An absent field keeps both the UI and the request compatible with the previous server.
    val decision: ReplyDecision? = null,
) {
    companion object { const val MAX_PROMPT_LENGTH = 2000 }
}

internal enum class ReplySaveResult { Saved, InvalidInstructions, Failed }

/** What the person may answer to the Bot's newest message (MEP-1770). */
data class ReplyOffer(val messageId: String, val options: List<String>, val revision: String? = null)

internal typealias ReplyRequest = suspend (method: String, query: List<Pair<String, String>>, body: JsonValue?) -> String

/** The person's own switch and the suggestions for one Bot message. An older server answers 404. */
class ReplySuggestionsApi(private val send: ReplyRequest) {
    constructor(token: String) : this({ method, query, body ->
        // The server waits up to 20 s for the person's own AI.
        AgentChatApi.send(method, "mexerica-reply-suggestions", token, query, body, timeoutSeconds = 40)
    })

    private suspend fun request(method: String, query: List<Pair<String, String>>, body: JsonValue?): String = try {
        send(method, query, body)
    } catch (failure: AgentChatApi.Conflict.Other) {
        // AgentChatApi wraps HTTP errors, including the old server's 404, as chat conflicts.
        throw NuphosApi.Failure.Http(failure.status, failure.serverMessage, failure.code)
    }

    suspend fun read(teamId: String): ReplySwitch? {
        val reply = try {
            JsonValue.parse(request("GET", listOf("teamId" to teamId), null))
        } catch (failure: NuphosApi.Failure.Http) {
            if (failure.code == 404) return null
            throw failure
        }
        return settings(reply)
    }

    private fun selection(item: JsonValue): ReplySelection? {
        val runtimeId = item["runtimeId"]?.stringValue?.takeIf(String::isNotBlank) ?: return null
        val model = item["model"]?.stringValue?.takeIf(String::isNotBlank) ?: return null
        return ReplySelection(runtimeId, model)
    }

    private fun settings(reply: JsonValue?): ReplySwitch? {
        if (reply?.get("version")?.numberValue != 1.0) return null
        val ai = when (reply["ai"]?.stringValue) {
            "ready" -> ReplyAi.Ready
            "unsupported" -> ReplyAi.Unsupported
            "missing" -> ReplyAi.Missing
            else -> return null
        }
        val preferences = reply["preferences"]?.takeUnless { it.isNull }?.let { prefs ->
            val selected = prefs["selection"]?.takeUnless { it.isNull }?.let { selection(it) ?: return null }
            val decision = prefs["decision"]?.let {
                when (it["mode"]?.stringValue) {
                    "off" -> ReplyDecision.Off
                    "chat" -> ReplyDecision.Chat
                    "model" -> ReplyDecision.Model(selection(it) ?: return null)
                    else -> return null
                }
            }
            ReplyPreferences(selected, prefs["prompt"]?.stringValue ?: return null, prefs["personalize"]?.boolValue ?: return null, decision)
        }
        fun models(key: String) = reply[key]?.arrayValue.orEmpty().mapNotNull {
            ReplyModel(selection(it) ?: return@mapNotNull null, it["label"]?.stringValue?.takeIf(String::isNotBlank) ?: return@mapNotNull null)
        }
        return ReplySwitch(reply["enabled"]?.boolValue ?: return null, ai, preferences, models("models"),
            reply["revision"]?.stringValue, models("decisionModels"))
    }

    suspend fun savePreferences(teamId: String, value: ReplyPreferences): ReplySwitch {
        require(value.prompt.length <= ReplyPreferences.MAX_PROMPT_LENGTH)
        fun ReplySelection.fields() = mapOf("runtimeId" to JsonValue.Str(runtimeId), "model" to JsonValue.Str(model))
        val preferences = JsonValue.Obj(buildMap {
            put("selection", value.selection?.let { JsonValue.Obj(it.fields()) } ?: JsonValue.Null)
            put("prompt", JsonValue.Str(value.prompt))
            put("personalize", JsonValue.Bool(value.personalize))
            value.decision?.let { decision ->
                put("decision", when (decision) {
                    ReplyDecision.Off -> JsonValue.obj("mode" to JsonValue.Str("off"))
                    ReplyDecision.Chat -> JsonValue.obj("mode" to JsonValue.Str("chat"))
                    is ReplyDecision.Model -> JsonValue.Obj(decision.selection.fields() + ("mode" to JsonValue.Str("model")))
                })
            }
        })
        val body = JsonValue.obj("teamId" to JsonValue.Str(teamId), "preferences" to preferences)
        return settings(JsonValue.parse(request("PUT", emptyList(), body)))?.takeIf { it.preferences == value }
            ?: throw NuphosApi.Failure.InvalidResponse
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

    /** The switch follows the account. Connected models and writing preferences belong to a team. */
    private val switches = mutableStateMapOf<Pair<String, String>, ReplySwitch>()

    fun of(account: String?, teamId: String): ReplySwitch? = account?.let { switches[it to teamId] }

    /** Reads it again; one that can't be read keeps what was last known. */
    suspend fun load(account: String, teamId: String, api: ReplySuggestionsApi) {
        val key = account to teamId
        val before = switches[key]
        val read = try {
            api.read(teamId)
        } catch (failure: CancellationException) {
            throw failure
        } catch (_: Exception) {
            return
        }
        if (switches[key] !== before) return
        if (read == null) switches.remove(key) else switches[key] = read
    }

    internal suspend fun configure(account: String, teamId: String, value: ReplyPreferences, api: ReplySuggestionsApi): ReplySaveResult = try {
        switches[account to teamId] = api.savePreferences(teamId, value)
        ReplySaveResult.Saved
    } catch (failure: CancellationException) {
        throw failure
    } catch (failure: NuphosApi.Failure.Http) {
        if (failure.code == 400 && failure.errorCode == "invalid_reply_instructions") ReplySaveResult.InvalidInstructions
        else ReplySaveResult.Failed
    } catch (_: Exception) {
        ReplySaveResult.Failed
    }

    /** Changes only once the server confirms; false otherwise. */
    suspend fun set(account: String, enabled: Boolean, api: ReplySuggestionsApi): Boolean = try {
        api.save(enabled)
        switches.keys.filter { it.first == account }.forEach { key ->
            switches[key]?.let { switches[key] = it.copy(enabled = enabled) }
        }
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
 * waits for them: a question or an approval always comes first. Wait for a visible, idle composer
 * and the end of the turn before spending a call.
 */
@Composable
fun rememberReplyOffer(
    account: String?, teamId: String, channelId: String, posts: List<ChannelPost>, free: Boolean, working: Boolean, api: ReplySuggestionsApi,
    dismissed: String? = null, editorIdle: Boolean = true,
): ReplyOffer? {
    val lifecycle by LocalLifecycleOwner.current.lifecycle.currentStateFlow.collectAsState()
    val switch = ReplySuggestions.of(account, teamId)
    val answers = remember(account, teamId, channelId, switch?.revision, switch?.preferences) { mutableStateMapOf<String, List<String>>() }
    var settled by remember(account, teamId, channelId) { mutableStateOf<String?>(null) }
    var opened by remember(account, teamId, channelId) { mutableStateOf(false) }
    val loaded = posts.isNotEmpty()
    LaunchedEffect(account, teamId, free) {
        if (free && account != null) ReplySuggestions.load(account, teamId, api)
    }
    val newest = ReplySuggestions.answerable(posts)
    val active = lifecycle == Lifecycle.State.RESUMED && editorIdle && free && !working
    val id = if (active && switch?.enabled == true && switch.ai == ReplyAi.Ready && newest != dismissed) newest else null
    LaunchedEffect(account, teamId, channelId, loaded, newest) {
        if (!loaded) return@LaunchedEffect
        val arrived = opened
        opened = true
        if (newest == null) return@LaunchedEffect
        if (!arrived) delay(ReplySuggestions.SETTLE_MS)
        settled = newest
    }
    LaunchedEffect(account, teamId, channelId, switch?.revision, switch?.preferences, id, settled) {
        if (id == null || settled != id || id in answers) return@LaunchedEffect
        answers[id] = try {
            api.suggest(channelId, id)
        } catch (failure: CancellationException) {
            throw failure
        } catch (_: Exception) {
            emptyList()
        }
    }
    return id?.let(answers::get)?.takeIf { it.isNotEmpty() }?.let { ReplyOffer(id, it, switch?.revision) }
}
