package ai.nuphos.android.mexerica.voice

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.intOrNull
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull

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
    /** Where the person picks the model and voice that read aloud; empty on servers before it. */
    val speechVoices: List<String> = emptyList(),
    /** Set by this app, never by the server: the server is on plain HTTP, so voice is off here. */
    val insecureServer: Boolean = false,
    /** Live calls carried by the server; null on servers before them or with them off: no call button. */
    val relay: Relay? = null,
    /** The Voice screen in blocks; false from a server before it or one that turned it off, which keeps the earlier screen. */
    val settingsV2: Boolean = false,
    /** Each Bot's voice in areas; null on servers before it, which keep the earlier behavior. */
    val botVoiceAreas: BotVoiceAreasOffer? = null,
    /** The optional reserve for reading and dictation; null on servers without it, which keep the current flow. */
    val reserve: VoiceReserveOffer? = null,
) {
    /** The blocks of the Voice screen a provider's key serves on this server, in screen order. */
    fun uses(provider: String): List<VoiceUse> = listOfNotNull(
        VoiceUse.DICTATION.takeIf { provider in stt },
        VoiceUse.BOT_VOICE.takeIf { provider in tts },
        VoiceUse.LIVE_CONVERSATION.takeIf { relay?.providers?.contains(provider) == true },
    )

    /** What `relay` offers: the providers a call may use, its silences and the Gemini terms' version. */
    data class Relay(
        val providers: List<String>,
        val maxCallSeconds: Int,
        val silenceChoices: List<Int>,
        val geminiTerms: Int?,
        /** The version of the choice to let a Gemini call reach the Bot; null on servers before it. */
        val geminiBot: Int? = null,
        val requests: Boolean = false,
    ) {
        companion object {
            const val PROTOCOL = 1
            const val AUDIO = "pcm16-24k"

            /** Only the protocol and audio this app speaks; an offer outside them is no offer. */
            fun parse(relay: JsonObject?): Relay? {
                relay ?: return null
                if (relay.number("protocol") != PROTOCOL) return null
                val audio = (relay["audio"] as? JsonArray).orEmpty().mapNotNull { (it as? JsonPrimitive)?.takeIf(JsonPrimitive::isString)?.content }
                if (AUDIO !in audio) return null
                val offered = (relay["providers"] as? JsonArray).orEmpty().mapNotNull { (it as? JsonPrimitive)?.takeIf(JsonPrimitive::isString)?.content }
                val providers = PROVIDERS.filter(offered::contains)
                val maxCall = relay.number("maxCallSeconds")?.takeIf { it > 0 } ?: return null
                if (providers.isEmpty()) return null
                val silences = (relay["silenceChoices"] as? JsonArray).orEmpty()
                    .mapNotNull { (it as? JsonPrimitive)?.takeUnless(JsonElement::isStringOrBool)?.intOrNull?.takeIf { s -> s > 0 } }
                return Relay(providers, maxCall, silences.distinct().sorted(), relay.number("geminiTerms")?.takeIf { it > 0 },
                    relay.number("geminiBot")?.takeIf { it > 0 }, requests = relay.number("requests") == 1)
            }
        }
    }

    /** On a server that is not safe for voice, the offer stays only to say why: nothing can be used. */
    fun forOrigin(origin: String): VoiceCapabilities = if (originIsSafe(origin)) this
        else copy(call = emptyList(), keys = emptyList(), realtime = emptyList(), tts = emptyList(), stt = emptyList(), speechVoices = emptyList(), insecureServer = true, relay = null, botVoiceAreas = null, reserve = null)

    companion object {
        private val LOOPBACK = setOf("localhost", "127.0.0.1", "::1")

        /**
         * Whether a voice key or text read aloud may go to this server: only over HTTPS, or to this
         * device itself. Anything else would send them in the clear.
         */
        fun originIsSafe(origin: String): Boolean {
            val url = origin.toHttpUrlOrNull() ?: return false
            return url.isHttps || url.host in LOOPBACK
        }

        val PROVIDERS = listOf("openai", "google", "xai")
        val ENGINES = listOf("speech", "realtime")

        /**
         * Version 1 only. Values this app does not know are dropped, so a newer server stays
         * usable; an offer without its limits is refused, never guessed.
         */
        /**
         * Only two answers decide: `{}`, a server with voice off, or a valid offer. Anything else (a page,
         * a cut body, an error, an offer outside the contract) is a failure, not an absent offer.
         */
        fun read(body: String): VoiceCapabilities? {
            val root = runCatching { Json.parseToJsonElement(body) }.getOrNull() as? JsonObject
            if (root != null && root.isEmpty()) return null
            // Each list the offer carries, when present, is a list of names: a malformed one confirms nothing.
            val voice = root?.get("voice") as? JsonObject
            val whole = listOf("call", "keys", "realtime", "tts", "stt", "speechVoices").all { field ->
                val list = voice?.get(field) ?: return@all true
                list is JsonArray && list.all { it is JsonPrimitive && it.isString }
            }
            return (if (whole) parse(body) else null) ?: throw java.io.IOException("voice capabilities: unreadable answer")
        }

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
                speechVoices = known("speechVoices", PROVIDERS),
                maxCallSeconds = maxCall,
                silenceSeconds = silence,
                relay = Relay.parse(voice["relay"] as? JsonObject),
                settingsV2 = (voice["settingsV2"] as? JsonPrimitive)?.let { !it.isString && it.content == "true" } == true,
                botVoiceAreas = BotVoiceAreasOffer.parse(voice),
                reserve = VoiceReserveOffer.parse(voice),
            )
        }

    }
}

/** A block of the Voice screen a key can serve. */
enum class VoiceUse { DICTATION, BOT_VOICE, LIVE_CONVERSATION, TRANSCRIPTION }

private fun JsonObject.number(key: String): Int? =
    (this[key] as? JsonPrimitive)?.takeUnless(JsonElement::isStringOrBool)?.intOrNull

private fun JsonElement.isStringOrBool(): Boolean =
    this is JsonPrimitive && (isString || content == "true" || content == "false")
