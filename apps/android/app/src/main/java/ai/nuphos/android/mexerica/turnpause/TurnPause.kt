package ai.nuphos.android.mexerica.turnpause

import ai.nuphos.android.R
import ai.nuphos.android.data.JsonValue

/** What the server announces on `/agent/mexerica-turn-pause/capabilities` (MEP-1787); all off when it says nothing. */
data class TurnPauseCapabilities(
    val resume: Boolean = false,
    val cancel: Boolean = false,
    val reassign: Boolean = false,
    /** The pauses of a chat with Bots; a server without it only knows a conversation's own pause. */
    val chats: Boolean = false,
) {
    val offered get() = resume && cancel

    companion object {
        val OFF = TurnPauseCapabilities()

        fun decode(data: String?): TurnPauseCapabilities {
            val json = data?.let(JsonValue::parse)?.get("turnPause") ?: return OFF
            if ((json["version"]?.numberValue ?: 0.0) < 1) return OFF
            return TurnPauseCapabilities(
                resume = json["continue"]?.boolValue == true,
                cancel = json["cancel"]?.boolValue == true,
                reassign = json["reassign"]?.boolValue == true,
                chats = json["chats"]?.boolValue == true,
            )
        }
    }
}

enum class PauseAction(val path: String) { Continue("continue"), Cancel("cancel"), Reassign("reassign") }

data class PauseCandidate(val sessionId: String, val title: String)

/** A turn that stopped by itself and waits for a person. The tool it stopped on is never read, so it is never shown. */
data class TurnPause(
    val id: String,
    /** The conversation that decides it: the Bot's own, not the chat it is shown in. */
    val sessionId: String,
    val headline: Int,
    val count: Long,
    val candidates: List<PauseCandidate> = emptyList(),
    val botName: String? = null,
    val canDecide: Boolean = true,
    /** The Bot waits on a pause of another chat, of which nothing more is said. */
    val away: Boolean = false,
) {
    companion object {
        /** `{pause}` of a conversation; anything strange is no pause at all. */
        fun ofConversation(data: String, sessionId: String): List<TurnPause> =
            listOfNotNull(JsonValue.parse(data)?.get("pause")?.let { from(it, sessionId, canDecide = true) })

        /** `{pauses}` of a chat with Bots, each with the Bot's own conversation, then `{away}`, which an older server does not tell. */
        fun ofChat(data: String): List<TurnPause> {
            val json = JsonValue.parse(data)
            val here = json?.get("pauses")?.arrayValue.orEmpty().mapNotNull { item ->
                item["sessionId"]?.stringValue?.let { from(item, it, canDecide = item["canDecide"]?.boolValue == true) }
            }
            val away = json?.get("away")?.arrayValue.orEmpty().mapNotNull { item ->
                item["sessionId"]?.stringValue?.takeIf { it.isNotBlank() }?.let {
                    TurnPause("away:$it", it, R.string.mexerica_turn_pause_away, 0,
                        botName = item["botName"]?.stringValue?.takeIf(String::isNotBlank), canDecide = false, away = true)
                }
            }
            return (here + away).distinctBy { it.id }
        }

        private fun from(json: JsonValue, sessionId: String, canDecide: Boolean): TurnPause? {
            if (json["status"]?.stringValue != "paused") return null
            return TurnPause(
                id = json["id"]?.stringValue ?: return null,
                sessionId = sessionId,
                headline = when (json["code"]?.stringValue) {
                    "repeat" -> R.string.mexerica_turn_pause_repeat
                    "cycle" -> R.string.mexerica_turn_pause_cycle
                    "error" -> R.string.mexerica_turn_pause_error
                    else -> return null
                },
                count = json["count"]?.numberValue?.toLong() ?: return null,
                candidates = json["candidates"]?.arrayValue.orEmpty().mapNotNull {
                    PauseCandidate(it["sessionId"]?.stringValue ?: return@mapNotNull null, it["title"]?.stringValue ?: return@mapNotNull null)
                },
                botName = json["botName"]?.stringValue?.takeIf { it.isNotBlank() },
                canDecide = canDecide,
            )
        }
    }
}
