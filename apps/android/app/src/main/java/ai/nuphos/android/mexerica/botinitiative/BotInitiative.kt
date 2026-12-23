package ai.nuphos.android.mexerica.botinitiative

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.data.NuphosApi
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CancellationException

/** Whether a Bot may write to its owner first (MEP-1769), as the server keeps it. */
data class BotInitiative(
    /** False without a private chat between the person and the Bot: it has nowhere to speak. */
    val available: Boolean,
    /** Why it is not available. False from a server that does not say. */
    val deletionPending: Boolean = false,
    val enabled: Boolean,
    /** Minutes after midnight. */
    val quietStart: Int,
    val quietEnd: Int,
    /** It turned itself off for lack of answers. */
    val gaveUp: Boolean,
    val perBot: Int,
    val perPerson: Int,
    val ignored: Int,
) {
    companion object {
        /** An answer this app cannot read is null; it never reads as off. */
        fun parse(body: JsonValue?): BotInitiative? {
            val sent = body as? JsonValue.Obj ?: return null
            val limits = sent["limits"]
            fun count(value: JsonValue?) = value?.numberValue?.takeIf { it >= 0 && it % 1.0 == 0.0 }?.toInt()
            return BotInitiative(
                available = sent["available"]?.boolValue ?: return null,
                deletionPending = sent["deletionPending"]?.boolValue == true,
                enabled = sent["enabled"]?.boolValue ?: return null,
                quietStart = count(sent["quietStart"]) ?: return null,
                quietEnd = count(sent["quietEnd"]) ?: return null,
                gaveUp = sent["turnedOffAt"]?.stringValue != null,
                perBot = count(limits?.get("perBot")) ?: return null,
                perPerson = count(limits?.get("perPerson")) ?: return null,
                ignored = count(limits?.get("ignored")) ?: return null,
            )
        }
    }
}

/** The routes under `/mexerica-initiative`, with the app's sign-in session. */
class BotInitiativeApi(
    private val http: suspend (method: String, path: String, body: JsonValue?) -> String,
) {
    constructor(token: String) : this({ method, path, body -> AgentChatApi.send(method, path, token, body = body) })

    /** Null on an older server, or for a Bot that is not the person's (404). */
    suspend fun read(botId: String): BotInitiative? = try {
        answer(http("GET", path(botId), null))
    } catch (e: AgentChatApi.Conflict.Other) {
        if (e.status == 404) null else throw e
    }

    /** The phone's zone goes along: the quiet hours and the day's count follow it. */
    suspend fun save(botId: String, enabled: Boolean, timeZone: String): BotInitiative = answer(http("PUT", path(botId),
        JsonValue.obj("enabled" to JsonValue.Bool(enabled), "timeZone" to JsonValue.Str(timeZone))))

    private fun answer(text: String) = BotInitiative.parse(JsonValue.parse(text)) ?: throw NuphosApi.Failure.InvalidResponse

    private fun path(botId: String): String {
        require(ID.matches(botId)) { "invalid bot id" }

        return "mexerica-initiative/bots/$botId"
    }

    private companion object {
        val ID = Regex("^[A-Za-z0-9_-]{1,64}$")
    }
}

/** The card's state: hidden until the server answers for this Bot. */
internal class BotInitiativeModel(private val api: BotInitiativeApi, private val botId: String, private val timeZone: () -> String) {
    var choice by mutableStateOf<BotInitiative?>(null)
        private set
    /** The server has this, but the choice could not be read: said, never shown as off. */
    var unread by mutableStateOf(false)
        private set
    var busy by mutableStateOf(false)
        private set
    var failed by mutableStateOf(false)
        private set

    suspend fun load() {
        try {
            choice = api.read(botId)
            unread = false
        } catch (e: CancellationException) { throw e } catch (_: Exception) {
            unread = true
        }
    }

    /** Shows the change at once; a refused save puts the switch back and says so. */
    suspend fun set(enabled: Boolean) {
        val before = choice ?: return
        if (busy) return
        busy = true
        failed = false
        choice = before.copy(enabled = enabled)
        try {
            choice = api.save(botId, enabled, timeZone())
        } catch (e: CancellationException) {
            choice = before
            throw e
        } catch (_: Exception) {
            choice = before
            failed = true
        } finally {
            busy = false
        }
    }
}
