package ai.nuphos.android.mexerica.planstatus

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.data.NuphosApi
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import java.net.URLEncoder
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.util.Locale
import java.util.UUID
import kotlinx.coroutines.CancellationException

enum class PlanStatusAnswer { Once, SevenDays, Deny }

/** A plan-progress read the bot's turn waits on, with the durations the server offers for it (MEP-775). */
data class PlanStatusRequest(
    val toolCallId: String,
    val waitId: String,
    val planRef: String,
    val botName: String?,
    /** Past it, epoch milliseconds, the server takes the answer for this call only. */
    val waitUntil: Long,
    val sevenDaysUntil: Long,
)

/** A plan the bot may read for a while. */
data class PlanStatusRule(val id: String, val planRef: String, val expiresAt: Long)

object PlanStatusContract {
    const val CAPABILITY = "plan-status-approval-v1"
    private val PLAN = Regex("^[A-Fa-f0-9]{8}$")
    private val NAME = Regex("^[\\p{L}\\p{M}\\p{N} ._()-]{1,60}$")
    private const val MAX_DATE = 8.64e15

    /** The offer beside the request [toolCallId] waits on; null on an older server, for any other call or in another format. */
    fun request(snapshot: JsonValue?, toolCallId: String): PlanStatusRequest? {
        val request = snapshot?.get("requests")?.arrayValue?.firstOrNull { it["ref"]?.stringValue == toolCallId } ?: return null
        val waitId = request["waitId"]?.stringValue?.takeIf { it.isNotEmpty() } ?: return null
        val offer = request["toolCall"]?.get("planStatus") ?: return null
        if (offer["capability"]?.stringValue != CAPABILITY) return null
        val plan = offer["planRef"]?.stringValue?.takeIf(PLAN::matches) ?: return null
        val waitUntil = date(offer["waitUntil"]) ?: return null
        val sevenDaysUntil = date(offer["sevenDaysUntil"])?.takeIf { it > waitUntil } ?: return null
        return PlanStatusRequest(toolCallId, waitId, plan, offer["botName"]?.stringValue?.takeIf(NAME::matches), waitUntil, sevenDaysUntil)
    }

    fun rules(body: JsonValue?): List<PlanStatusRule> = body?.get("rules")?.arrayValue.orEmpty().mapNotNull { rule ->
        PlanStatusRule(
            id = rule["id"]?.stringValue?.takeIf { it.isNotEmpty() } ?: return@mapNotNull null,
            planRef = rule["planRef"]?.stringValue ?: return@mapNotNull null,
            expiresAt = date(rule["expiresAt"]) ?: return@mapNotNull null,
        )
    }

    private fun date(value: JsonValue?): Long? = value?.numberValue?.takeIf { it in 0.0..MAX_DATE }?.toLong()
}

internal fun planStatusDate(at: Long, locale: Locale = Locale.getDefault(), zone: ZoneId = ZoneId.systemDefault()): String =
    DateTimeFormatter.ofLocalizedDateTime(FormatStyle.MEDIUM, FormatStyle.SHORT).withLocale(locale).withZone(zone).format(Instant.ofEpochMilli(at))

/** The owner's answer and what they allowed for a while, with the app's sign-in session. */
class PlanStatusApi(
    private val http: suspend (method: String, path: String, query: List<Pair<String, String>>, body: JsonValue?) -> String,
) {
    constructor(token: String) : this({ method, path, query, body -> AgentChatApi.send(method, path, token, query, body, encodedPath = true) })

    /** Only the server gives the answer a duration; without one it is good for this call. */
    suspend fun decide(teamId: String, botId: String, request: PlanStatusRequest, answer: PlanStatusAnswer) =
        decide(teamId, botId, request.toolCallId, request.waitId, answer, UUID.randomUUID().toString())

    /** [resolutionId] makes the same answer sent again the same decision. */
    suspend fun decide(teamId: String, botId: String, toolCallId: String, waitId: String, answer: PlanStatusAnswer, resolutionId: String) {
        val fields = listOfNotNull(
            "decision" to JsonValue.Str(if (answer == PlanStatusAnswer.Deny) "reject" else "allow"),
            "waitId" to JsonValue.Str(waitId),
            "resolutionId" to JsonValue.Str(resolutionId),
            ("duration" to JsonValue.Str("sevenDays")).takeIf { answer == PlanStatusAnswer.SevenDays },
        )
        val reply = http("POST", "agent/conversations/${segment(botId)}/tool-approvals/${segment(toolCallId)}",
            listOf("teamId" to teamId), JsonValue.obj(*fields.toTypedArray()))
        if (JsonValue.parse(reply)?.get("ok")?.boolValue != true) throw NuphosApi.Failure.InvalidResponse
    }

    /** None on a server that does not keep them, and for anyone but the bot's owner. */
    suspend fun rules(teamId: String, botId: String): List<PlanStatusRule> = try {
        PlanStatusContract.rules(JsonValue.parse(http("GET", path(teamId, botId), emptyList(), null)))
    } catch (e: AgentChatApi.Conflict.Other) {
        if (e.status == 404 || e.status == 403) emptyList() else throw e
    }

    suspend fun revoke(teamId: String, botId: String, id: String): Boolean =
        JsonValue.parse(http("DELETE", "${path(teamId, botId)}/${segment(id)}", emptyList(), null))?.get("revoked")?.boolValue == true

    private fun path(teamId: String, botId: String) = "mexerica-plugins/${segment(teamId)}/plan-status/${segment(botId)}"

    private fun segment(value: String): String {
        require(value.isNotEmpty() && value != "." && value != "..") { "invalid id" }
        return URLEncoder.encode(value, "UTF-8").replace("+", "%20")
    }
}

/** What the bot's owner allowed for a while; empty hides the card. */
internal class PlanStatusModel(private val api: PlanStatusApi, private val teamId: String, private val botId: String) {
    var rules by mutableStateOf<List<PlanStatusRule>>(emptyList())
        private set
    var busy by mutableStateOf(false)
        private set
    var failed by mutableStateOf(false)
        private set

    suspend fun load() {
        try {
            rules = api.rules(teamId, botId)
        } catch (e: CancellationException) { throw e } catch (_: Exception) {}
    }

    suspend fun revoke(rule: PlanStatusRule) {
        if (busy) return
        busy = true
        failed = false
        try {
            failed = !api.revoke(teamId, botId, rule.id)
            if (!failed) rules = rules - rule
        } catch (e: CancellationException) { throw e } catch (_: Exception) {
            failed = true
        } finally {
            busy = false
        }
        load()
    }
}
