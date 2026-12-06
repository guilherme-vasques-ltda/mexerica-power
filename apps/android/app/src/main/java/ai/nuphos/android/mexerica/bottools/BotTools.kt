package ai.nuphos.android.mexerica.bottools

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.data.NuphosApi
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CancellationException

/** Whether the bot may use the transcription and the translation tools, in any chat with it (MEP-191). */
data class BotTools(val transcription: Boolean, val translation: Boolean)

/** What the transcription offer says about the bot's tools; absent on an older server. */
data class BotToolsOffer(val translation: Boolean)

object BotToolsContract {
    /** Only `transcription.botTools` 1 shows the card; any other answer is an older server. */
    fun parseOffer(body: JsonValue?): BotToolsOffer? {
        val json = body as? JsonValue.Obj ?: return null
        if (json["transcription"]?.get("botTools")?.numberValue != 1.0) return null
        return BotToolsOffer(translation = json["translation"] is JsonValue.Obj)
    }

    fun parseTools(body: JsonValue?): BotTools? {
        val tools = body?.get("tools") as? JsonValue.Obj ?: return null
        return BotTools(tools["transcription"]?.boolValue == true, tools["translation"]?.boolValue == true)
    }
}

/** The routes under `/agent/mexerica-transcription` for the bot's tools, with the app's sign-in session. */
class BotToolsApi(
    private val http: suspend (method: String, path: String, query: List<Pair<String, String>>, body: JsonValue?) -> String,
) {
    constructor(token: String) : this({ method, path, query, body -> AgentChatApi.send(method, path, token, query, body) })

    private suspend fun json(method: String, path: String, body: JsonValue? = null) =
        http(method, path, emptyList(), body).let { if (it.isBlank()) JsonValue.Null else JsonValue.parse(it) }

    /** Null on an older server, with transcription off, or refusing this session: the card stays hidden. */
    suspend fun offer(): BotToolsOffer? = hidden { BotToolsContract.parseOffer(json("GET", "$ROOT/capabilities")) }

    /** Null for anyone but the bot's owner, a missing bot, or transcription off (404): the card stays hidden. */
    suspend fun tools(botId: String): BotTools? = hidden {
        BotToolsContract.parseTools(json("GET", path(botId))) ?: throw NuphosApi.Failure.InvalidResponse
    }

    /** Always sends both values: the server takes the whole choice. */
    suspend fun save(botId: String, tools: BotTools): BotTools = BotToolsContract.parseTools(json("PUT", path(botId),
        JsonValue.obj("transcription" to JsonValue.Bool(tools.transcription), "translation" to JsonValue.Bool(tools.translation))))
        ?: throw NuphosApi.Failure.InvalidResponse

    private suspend fun <T> hidden(read: suspend () -> T?): T? = try {
        read()
    } catch (e: CancellationException) { throw e } catch (e: AgentChatApi.Conflict.Other) {
        if (e.status == 404 || e.status == 403) null else throw e
    }

    private fun path(botId: String): String {
        require(ID.matches(botId)) { "invalid bot id" }

        return "$ROOT/bots/$botId/tools"
    }

    companion object {
        const val ROOT = "agent/mexerica-transcription"
        private val ID = Regex("^[A-Za-z0-9_-]{1,64}$")
    }
}

/** The card's state: hidden until the server offers the tools and answers for this bot. */
internal class BotToolsModel(private val api: BotToolsApi, private val botId: String) {
    var offer by mutableStateOf<BotToolsOffer?>(null)
        private set
    var tools by mutableStateOf<BotTools?>(null)
        private set
    var busy by mutableStateOf(false)
        private set
    var failed by mutableStateOf(false)
        private set

    suspend fun load() {
        val read = try {
            api.offer()?.let { found -> api.tools(botId)?.let { found to it } }
        } catch (e: CancellationException) { throw e } catch (_: Exception) { null }
        offer = read?.first
        tools = read?.second
    }

    /** Shows the change at once; a refused save puts the switch back and says so. */
    suspend fun save(change: BotTools) {
        val before = tools ?: return
        if (busy) return
        busy = true
        failed = false
        tools = change
        try {
            tools = api.save(botId, change)
        } catch (e: CancellationException) {
            tools = before
            throw e
        } catch (_: Exception) {
            tools = before
            failed = true
        } finally {
            busy = false
        }
    }
}
