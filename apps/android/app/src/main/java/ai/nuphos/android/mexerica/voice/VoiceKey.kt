package ai.nuphos.android.mexerica.voice

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/** A saved voice key as the server shows it: never the key, only its last four characters. */
data class VoiceKey(val provider: String, val last4: String, val working: Boolean, val checkedAt: String = "") {
    companion object {
        /**
         * The saved keys shown only to be removed: where the offer has no keys to manage, because voice
         * is off, AI sharing was withdrawn or the server is on plain HTTP.
         */
        fun onlyToRemove(offer: VoiceCapabilities?, saved: List<VoiceKey>): List<VoiceKey> =
            if (offer?.keys?.isNotEmpty() == true) emptyList() else saved

        /**
         * The saved keys after reading them again, and whether to offer a retry. A list or a refusal,
         * like a server without voice, is an answer; a server error (5xx) or a lost connection says
         * nothing about the keys, so the last list stays.
         */
        fun afterRead(previous: List<VoiceKey>, read: Result<List<VoiceKey>>): Pair<List<VoiceKey>, Boolean> {
            val error = read.exceptionOrNull() ?: return read.getOrThrow() to false
            return if (error is VoiceApi.Refused && error.status < 500) emptyList<VoiceKey>() to false else previous to true
        }

        /** How each provider is named and where a person gets a key. ElevenLabs fits as a fourth. */
        val NAMES = mapOf("openai" to "OpenAI", "google" to "Google", "xai" to "Grok (xAI)", "mamute" to "Mamute", "elevenlabs" to "ElevenLabs", "deepgram" to "Deepgram")
        val KEY_PAGES = mapOf(
            "openai" to "https://platform.openai.com/api-keys",
            "google" to "https://aistudio.google.com/apikey",
            "xai" to "https://console.x.ai",
        )

        /**
         * Null for a broken answer, which is never shown as "no key". A provider this app does not
         * know is left out; a broken entry for one it knows fails the whole list.
         */
        fun parseList(body: String, providers: List<String> = VoiceCapabilities.PROVIDERS): List<VoiceKey>? {
            val entries = root(body)?.get("keys") as? JsonArray ?: return null
            return entries.mapNotNull { entry ->
                val provider = ((entry as? JsonObject)?.get("provider") as? JsonPrimitive)
                    ?.takeIf { it.isString && it.content.isNotEmpty() }?.content ?: return null
                if (provider !in providers) null else parse(entry, providers) ?: return null
            }
        }

        fun parseOne(body: String, providers: List<String> = VoiceCapabilities.PROVIDERS): VoiceKey? =
            root(body)?.get("key")?.let { parse(it, providers) }

        private fun root(body: String) = runCatching { Json.parseToJsonElement(body) }.getOrNull() as? JsonObject

        private fun parse(value: JsonElement, providers: List<String>): VoiceKey? {
            val entry = value as? JsonObject ?: return null
            fun text(key: String) = (entry[key] as? JsonPrimitive)?.takeIf { it.isString }?.content
            val provider = text("provider")?.takeIf(providers::contains) ?: return null
            val last4 = text("last4")?.takeIf { it.length <= 4 } ?: return null
            val status = text("status")?.takeIf { it == "ok" || it == "invalid" } ?: return null
            val checkedAt = text("checkedAt") ?: return null
            return VoiceKey(provider, last4, status == "ok", checkedAt)
        }
    }
}

/**
 * Seeing or removing one's own saved voice keys is an account action, like signing out: it needs no
 * AI sharing consent. So is seeing one's transcription key and month. Only these; saving or testing a
 * key, and every other voice or transcription route, stays consent-gated.
 */
fun isVoiceKeyOwnerRequest(method: String, segments: List<String>): Boolean =
    (method == "GET" && segments == listOf("mexerica-voice", "keys")) ||
        (method == "DELETE" && segments.size == 3 && segments.take(2) == listOf("mexerica-voice", "keys") &&
            segments[2] in VoiceCapabilities.PROVIDERS) ||
        (method == "GET" && (segments == TRANSCRIPTION + "keys" || segments == TRANSCRIPTION + "usage")) ||
        (method == "DELETE" && segments == TRANSCRIPTION + listOf("keys", "mamute"))

private val TRANSCRIPTION = listOf("agent", "mexerica-transcription")
