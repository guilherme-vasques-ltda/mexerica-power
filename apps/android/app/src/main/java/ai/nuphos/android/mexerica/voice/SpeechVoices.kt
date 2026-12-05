package ai.nuphos.android.mexerica.voice

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/** The model and voice that read aloud for one provider; a provider without models has none. */
data class SpeechChoice(val model: String?, val voice: String) {
    fun json(): JsonObject = buildJsonObject { put("model", model); put("voice", voice) }
}

/** What a provider offers to read aloud, with the person's current choice. */
data class SpeechVoiceOffer(val models: List<String>, val voices: List<String>, val chosen: SpeechChoice)

object SpeechVoices {
    /** A voice name as people read it: the providers list them in lower case. */
    fun label(voice: String): String = voice.replaceFirstChar { it.uppercase() }

    /** A choice as the server confirms it; anything else is not its answer. */
    fun choice(value: Any?): SpeechChoice? {
        val entry = value as? JsonObject ?: return null
        val voice = (entry["voice"] as? JsonPrimitive)?.takeIf { it.isString && it.content.isNotEmpty() }?.content ?: return null
        val model = when (val raw = entry["model"]) {
            is JsonNull -> null
            is JsonPrimitive -> raw.takeIf { it.isString }?.content ?: return null
            else -> return null
        }
        return SpeechChoice(model, voice)
    }

    fun parseChoice(body: String): SpeechChoice? =
        choice((runCatching { Json.parseToJsonElement(body) }.getOrNull() as? JsonObject)?.get("chosen"))

    /**
     * The offer per provider as the server sends it. A provider this app does not know is left out;
     * a broken entry for one it knows fails the whole answer (null), so a wrong list is never shown.
     */
    fun parse(body: String): Map<String, SpeechVoiceOffer>? {
        val voices = (runCatching { Json.parseToJsonElement(body) }.getOrNull() as? JsonObject)?.get("voices") as? JsonObject
            ?: return null
        fun names(value: Any?): List<String>? = (value as? JsonArray)?.map {
            (it as? JsonPrimitive)?.takeIf { p -> p.isString && p.content.isNotEmpty() }?.content ?: return null
        }
        val offers = mutableMapOf<String, SpeechVoiceOffer>()
        for (provider in VoiceCapabilities.PROVIDERS) {
            val entry = voices[provider] ?: continue
            if (entry !is JsonObject) return null
            val models = names(entry["models"]) ?: return null
            val list = names(entry["voices"])?.takeIf { it.isNotEmpty() } ?: return null
            offers[provider] = SpeechVoiceOffer(models, list, choice(entry["chosen"]) ?: return null)
        }
        return offers
    }
}
