package ai.nuphos.android.mexerica.voice

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.put

/** What the app asks for when it opens a live call; model, voice and silence fall back to the server's. */
data class RelayCallRequest(
    val sessionId: String,
    val provider: String,
    val language: String,
    val model: String? = null,
    val voice: String? = null,
    val silenceSeconds: Int? = null,
    val teamId: String? = null,
    /** The owner's Bot: the server uses its live area and saved silence, and refuses when it is off. */
    val useBotSettings: Boolean = false,
)

/** The place `POST /relay/calls` keeps: its id and the protocol the server speaks on its socket. */
data class RelayTicket(val id: String, val protocol: Int) {
    companion object {
        private val ID = Regex("^[A-Za-z0-9_-]{1,200}$")

        fun parse(body: String): RelayTicket? {
            val call = relayObject(body)?.get("call") as? JsonObject ?: return null
            val id = call.text("id")?.takeIf(ID::matches) ?: return null
            return RelayTicket(id, call.int("protocol") ?: return null)
        }
    }
}

/** `GET/PUT /relay/gemini-terms`: the version of Google's terms and whether this person accepted it. */
data class GeminiTermsState(val version: Int, val accepted: Boolean) {
    companion object {
        fun parse(body: String): GeminiTermsState? {
            val root = relayObject(body) ?: return null
            val version = root.int("version")?.takeIf { it > 0 } ?: return null
            return GeminiTermsState(version, (root["accepted"] as? JsonPrimitive)?.takeUnless { it.isString }?.booleanOrNull ?: return null)
        }
    }
}

/**
 * `GET/PUT /relay/gemini-bot`: whether this person lets Gemini calls reach their Bot. Read strictly:
 * an answer without a version or a plain `decided` is no answer, and only a decided, plain `true` allows.
 */
data class GeminiBotChoice(val version: Int, val decided: Boolean, val allowed: Boolean) {
    companion object {
        fun parse(body: String): GeminiBotChoice? {
            val root = relayObject(body) ?: return null
            val version = root.int("version")?.takeIf { it > 0 } ?: return null
            val decided = root.flag("decided") ?: return null
            return GeminiBotChoice(version, decided, decided && root.flag("allowed") == true)
        }
    }
}

/**
 * What the server says on a call's socket (protocol 1). Only codes, never words: the app translates
 * them. A message this app does not know parses to null and is ignored, so a newer server stays usable.
 */
sealed interface RelayMessage {
    /** [pace] comes only from a server that can change it on this call; without it the app never asks for one. */
    data class Ready(val protocol: Int, val audio: String, val maxCallSeconds: Int, val silenceSeconds: Int?, val pace: String? = null, val destination: String? = null) : RelayMessage
    /** What became of a pace the app asked for. */
    data class Pace(val value: String, val applied: Boolean) : RelayMessage
    data class Phase(val name: String) : RelayMessage
    data class Audio(val seq: Int) : RelayMessage
    data class Flush(val seq: Int) : RelayMessage
    data class Notice(val code: String) : RelayMessage
    data class Card(val id: String, val canAllowByVoice: Boolean) : RelayMessage
    data class Ending(val reason: String, val inSeconds: Int) : RelayMessage
    data object EndingCancelled : RelayMessage
    data class Ended(val reason: String) : RelayMessage
    data class Ping(val n: Int) : RelayMessage

    companion object {
        /** Larger texts are not the server's: they are dropped unread. */
        const val MAX_TEXT_BYTES = 4096

        fun parse(text: String): RelayMessage? {
            if (text.length > MAX_TEXT_BYTES) return null
            val o = relayObject(text) ?: return null
            return when (o.text("type")) {
                "ready" -> {
                    val limits = o["limits"] as? JsonObject ?: return null
                    Ready(o.int("protocol") ?: return null, o.text("audio") ?: return null,
                        limits.int("maxCallSeconds") ?: return null, limits.int("silenceSeconds"), o.pace("pace"), o.text("destination")?.take(200))
                }
                "pace" -> Pace(o.pace("value") ?: return null, o.flag("applied") == true)
                "phase" -> Phase(o.text("name") ?: return null)
                "audio" -> Audio(o.int("seq") ?: return null)
                "flush" -> Flush(o.int("seq") ?: return null)
                "notice" -> Notice(o.text("code") ?: return null)
                "card" -> Card(o.text("id") ?: return null, (o["canAllowByVoice"] as? JsonPrimitive)?.booleanOrNull ?: false)
                "ending" -> Ending(o.text("reason") ?: return null, o.int("inSeconds") ?: return null)
                "ending_cancelled" -> EndingCancelled
                "ended" -> Ended(o.text("reason") ?: return null)
                "ping" -> Ping(o.int("n") ?: return null)
                else -> null
            }
        }
    }
}

/** The few controls the app may send; the server ends the call on anything else. */
object RelayControl {
    /** 40 ms of PCM16 mono at 24 kHz per microphone frame. */
    const val FRAME_BYTES = 1920

    fun mute(on: Boolean) = buildJsonObject { put("type", "mute"); put("on", on) }.toString()
    fun played(seq: Int, ms: Int) = buildJsonObject { put("type", "played"); put("seq", seq); put("ms", ms) }.toString()
    fun pace(value: String) = buildJsonObject { put("type", "pace"); put("value", value) }.toString()
    fun hangup() = buildJsonObject { put("type", "hangup") }.toString()
    fun pong(n: Int) = buildJsonObject { put("type", "pong"); put("n", n) }.toString()
}

private fun relayObject(text: String) = runCatching { Json.parseToJsonElement(text) }.getOrNull() as? JsonObject

private fun JsonObject.text(key: String) = (this[key] as? JsonPrimitive)?.takeIf { it.isString }?.content

private fun JsonObject.pace(key: String) = text(key)?.takeIf(BOT_VOICE_PACES::contains)

private fun JsonObject.flag(key: String) = (this[key] as? JsonPrimitive)?.takeUnless { it.isString }?.booleanOrNull

private fun JsonObject.int(key: String): Int? =
    (this[key] as? JsonPrimitive)?.takeUnless(JsonElement::isText)?.intOrNull?.takeIf { it >= 0 }

private fun JsonElement.isText() = this is JsonPrimitive && isString
