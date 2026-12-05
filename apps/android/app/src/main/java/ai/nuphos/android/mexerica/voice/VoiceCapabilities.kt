package ai.nuphos.android.mexerica.voice

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.intOrNull

/**
 * What the server offers for voice (`GET /mexerica-voice/capabilities`). Null on a server
 * without voice or with it off: nothing about voice is shown and dictation stays as it is.
 */
data class VoiceCapabilities(
    val call: List<String>,
    val keys: List<String>,
    val realtime: List<String>,
    val tts: List<String>,
    val stt: List<String>,
    val maxCallSeconds: Int,
    val silenceSeconds: Int,
) {
    companion object {
        val PROVIDERS = listOf("openai", "google", "xai")
        val ENGINES = listOf("speech", "realtime")

        /**
         * Version 1 only. Values this app does not know are dropped, so a newer server stays
         * usable; an offer without its limits is refused, never guessed.
         */
        fun parse(body: String): VoiceCapabilities? {
            val root = runCatching { Json.parseToJsonElement(body) }.getOrNull() as? JsonObject ?: return null
            val voice = root["voice"] as? JsonObject ?: return null
            if (voice.number("version") != 1) return null
            val limits = voice["limits"] as? JsonObject ?: return null
            val maxCall = limits.number("maxCallSeconds")?.takeIf { it > 0 } ?: return null
            val silence = limits.number("silenceSeconds")?.takeIf { it > 0 } ?: return null
            fun known(key: String, values: List<String>): List<String> {
                val offered = (voice[key] as? JsonArray).orEmpty()
                    .mapNotNull { (it as? JsonPrimitive)?.takeIf(JsonPrimitive::isString)?.content }
                return values.filter(offered::contains)
            }
            return VoiceCapabilities(
                call = known("call", ENGINES),
                keys = known("keys", PROVIDERS),
                realtime = known("realtime", PROVIDERS),
                tts = known("tts", PROVIDERS),
                stt = known("stt", PROVIDERS),
                maxCallSeconds = maxCall,
                silenceSeconds = silence,
            )
        }

        private fun JsonObject.number(key: String): Int? =
            (this[key] as? JsonPrimitive)?.takeUnless(JsonElement::isStringOrBool)?.intOrNull
    }
}

private fun JsonElement.isStringOrBool(): Boolean =
    this is JsonPrimitive && (isString || content == "true" || content == "false")
