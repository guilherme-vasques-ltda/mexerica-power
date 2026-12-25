// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.data

import ai.nuphos.android.model.Words
import ai.nuphos.android.R
import kotlinx.serialization.Serializable

@Serializable
data class TriggerPlace(val event: String)

@Serializable
data class ConversationTrigger(
    val id: String,
    val name: String,
    val enabled: Boolean,
    val triggerType: String,
    val scheduleDescription: String? = null,
    val cronExpression: String? = null,
    val nextRunAt: String? = null,
    /** A place Trigger only: arriving or leaving. Where is known only to its owner's iPhone. */
    val place: TriggerPlace? = null,
    val canManage: Boolean = false,
    /** This server runs one press of Run now once, paused or not; absent from older servers. */
    val canRunNow: Boolean = false,
    val messageTemplate: String? = null,
    /** The message is the event's text alone, with nothing for the Bot to do; absent from older servers. */
    val eventOnlyMessage: Boolean = false,
    val source: String? = null,
) {
    val schedule: String get() = place?.let { Words(if (it.event == "leave") R.string.fixed_place_leave else R.string.fixed_place_arrive) } ?: scheduleDescription ?: if (triggerType == "cron") Words(R.string.fixed_schedule, cronExpression.orEmpty()) else Words(R.string.fixed_webhook_when)
}

object ConversationTriggersApi {
    suspend fun list(token: String, team: String, session: String): List<ConversationTrigger> =
        Http.json.decodeFromString(AgentChatApi.send("GET", "agent/triggers", token,
            listOf("teamId" to team, "targetSessionId" to session)))

    suspend fun toggle(token: String, team: String, id: String, enabled: Boolean) {
        AgentChatApi.send("PATCH", "agent/triggers/$id", token, listOf("teamId" to team),
            JsonValue.obj("enabled" to JsonValue.Bool(enabled)))
    }

    /** Runs it once. The same [press] sent again, as after a lost answer, never runs it twice. */
    suspend fun run(token: String, team: String, id: String, press: String) {
        AgentChatApi.send("POST", "agent/triggers/$id/test-fire", token, listOf("teamId" to team),
            JsonValue.obj("requestId" to JsonValue.Str(press)))
    }
}
