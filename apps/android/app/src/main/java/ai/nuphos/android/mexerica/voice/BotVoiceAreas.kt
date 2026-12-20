package ai.nuphos.android.mexerica.voice

import ai.nuphos.android.mexerica.bottools.BotTools
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.put

/** The three areas of a Bot's voice the server keeps apart, each saved on its own. */
enum class BotVoiceArea(val wire: String) { ReadAloud("readAloud"), Live("live"), Tools("tools") }

/** How the Bot's model is asked to sound: guidance, never a promise of exact intonation or speed. */
val BOT_VOICE_TONES = listOf("natural", "calm", "animated", "formal")
val BOT_VOICE_PACES = listOf("slow", "normal", "fast")

/** The read-aloud adjustments; [speed] is a multiplier, the other scales go from 0 to 1. */
data class ReadTuning(
    val speed: Double? = null,
    val tone: String? = null,
    val pace: String? = null,
    val stability: Double? = null,
    val similarity: Double? = null,
    val styleExaggeration: Double? = null,
) {
    fun number(key: String): Double? = when (key) {
        "speed" -> speed; "stability" -> stability; "similarity" -> similarity; "styleExaggeration" -> styleExaggeration; else -> null
    }

    fun with(key: String, value: Double): ReadTuning = when (key) {
        "speed" -> copy(speed = value); "stability" -> copy(stability = value); "similarity" -> copy(similarity = value)
        "styleExaggeration" -> copy(styleExaggeration = value); else -> this
    }

    val empty get() = this == ReadTuning()

    companion object {
        val NUMBERS = listOf("speed", "stability", "similarity", "styleExaggeration")
    }
}

/** Who reads the Bot's replies: this phone's voice, or a provider's model and voice paid with the maker's key. */
sealed interface ReadChoice {
    data class Device(val voice: String? = null) : ReadChoice
    data class Cloud(val provider: String, val model: String?, val voice: String, val tuning: ReadTuning? = null) : ReadChoice
}

/** `choice` null follows the account's own choice on each phone. */
data class ReadAloudValue(val enabled: Boolean, val choice: ReadChoice?)

data class LiveVoiceChoice(val provider: String, val model: String, val voice: String, val tone: String? = null, val pace: String? = null)

data class LiveValue(val enabled: Boolean, val choice: LiveVoiceChoice?, val silenceSeconds: Int? = null)

/**
 * One area of one Bot as the server shows it: [revision] is opaque and only sent back to change it. [reserve] is
 * read only for reading on a server that offers it, with the same revision as the value.
 */
data class BotVoiceView<T>(val value: T, val revision: String, val inherited: Boolean, val reserve: ReserveView<ReadReserve>? = null)

/** A change the server kept, with the value and reserve it replaced, which is what undo sends back. */
data class BotVoiceSaved<T>(val view: BotVoiceView<T>, val before: T?, val beforeReserve: ReserveView<ReadReserve>? = null)

/** One Bot's outcome in a change to several: each stands alone, a failure undoes no success. */
sealed interface BotVoiceResult<T> {
    val botId: String
    data class Saved<T>(override val botId: String, val saved: BotVoiceSaved<T>) : BotVoiceResult<T>
    data class Failed<T>(override val botId: String, val code: String) : BotVoiceResult<T>
}

/** How a setting may be moved: a range with steps, or a few named values. */
sealed interface VoiceControl {
    data class Range(val min: Double, val max: Double, val step: Double) : VoiceControl
    data class Values(val values: List<String>) : VoiceControl
}

/** The controls a provider's model offers in one area; [model] absent counts for every model of that provider. */
data class ModelControls(val provider: String, val model: String?, val anyModel: Boolean, val controls: Map<String, VoiceControl>)

/** What `voice.botVoiceAreas` announces; any other version is no offer and the earlier behavior stays. */
data class BotVoiceAreasOffer(
    val maxBots: Int,
    /** Null when the server says nothing about tools here. */
    val translation: Boolean?,
    val readTuning: List<ModelControls>,
    val liveTuning: List<ModelControls>,
) {
    /** The announced controls for this provider and model; anything not announced is never shown. */
    fun controls(area: BotVoiceArea, provider: String, model: String?): Map<String, VoiceControl> {
        val list = if (area == BotVoiceArea.Live) liveTuning else readTuning
        return list.firstOrNull { it.provider == provider && !it.anyModel && it.model == model }?.controls
            ?: list.firstOrNull { it.provider == provider && it.anyModel }?.controls
            ?: emptyMap()
    }

    companion object {
        const val VERSION = 1
        private val KEYS = ReadTuning.NUMBERS + listOf("tone", "pace")

        fun parse(voice: JsonObject): BotVoiceAreasOffer? {
            val areas = voice["botVoiceAreas"] as? JsonObject ?: return null
            if (areas.int("version") != VERSION) return null
            val maxBots = areas.int("maxBots")?.takeIf { it > 0 } ?: return null
            val translation = ((areas["tools"] as? JsonObject)?.get("translation") as? JsonPrimitive)?.takeUnless { it.isString }?.booleanOrNull
            val tuning = areas["tuning"] as? JsonObject
            fun list(key: String, providers: List<String>) = (tuning?.get(key) as? JsonArray).orEmpty().mapNotNull { entry ->
                val item = entry as? JsonObject ?: return@mapNotNull null
                val provider = item.text("provider")?.takeIf(providers::contains) ?: return@mapNotNull null
                val anyModel = "model" !in item
                val model = if (anyModel || item["model"] is JsonNull) null else item.text("model") ?: return@mapNotNull null
                val controls = (item["controls"] as? JsonObject).orEmpty().mapNotNull { (name, raw) ->
                    if (name !in KEYS) return@mapNotNull null
                    control(name, raw as? JsonObject ?: return@mapNotNull null)?.let { name to it }
                }.toMap()
                ModelControls(provider, model, anyModel, controls)
            }
            return BotVoiceAreasOffer(maxBots, translation, list("readAloud", BotVoiceCodec.READ_PROVIDERS), list("live", BotVoiceCodec.LIVE_PROVIDERS))
        }

        private fun control(name: String, raw: JsonObject): VoiceControl? {
            val values = (raw["values"] as? JsonArray)?.mapNotNull { (it as? JsonPrimitive)?.takeIf(JsonPrimitive::isString)?.content }
            if (values != null) {
                val known = if (name == "tone") BOT_VOICE_TONES else if (name == "pace") BOT_VOICE_PACES else return null
                return values.filter(known::contains).distinct().takeIf { it.isNotEmpty() }?.let(VoiceControl::Values)
            }
            if (name == "tone" || name == "pace") return null
            val min = raw.double("min") ?: return null
            val max = raw.double("max") ?: return null
            val step = raw.double("step")?.takeIf { it > 0 } ?: return null
            return VoiceControl.Range(min, max, step).takeIf { min < max }
        }
    }
}

/** How each area is read from and written to the server; a value this app does not fully know is no value. */
object BotVoiceCodec {
    internal val READ_PROVIDERS = listOf("google", "xai", "elevenlabs", "openai")
    internal val LIVE_PROVIDERS = listOf(LiveCallOptions.OPENAI, LiveCallOptions.GOOGLE)
    private const val NAME_MAX = 200

    fun readAloud(element: JsonElement?): ReadAloudValue? {
        val value = element as? JsonObject ?: return null
        val enabled = value.bool("enabled") ?: return null
        val choice = when (val raw = value["choice"]) {
            null, is JsonNull -> null
            is JsonObject -> readChoice(raw) ?: return null
            else -> return null
        }
        return ReadAloudValue(enabled, choice)
    }

    internal fun readChoice(raw: JsonObject): ReadChoice? {
        val provider = raw.text("provider") ?: return null
        if (provider == ReadAloudText.DEVICE) {
            val voice = when (val name = raw["voice"]) {
                null, is JsonNull -> null
                else -> (name as? JsonPrimitive)?.takeIf { it.isString && it.content.length <= NAME_MAX }?.content ?: return null
            }
            return ReadChoice.Device(voice?.takeIf(String::isNotEmpty))
        }
        if (provider !in READ_PROVIDERS) return null
        val model = when (val m = raw["model"]) {
            null, is JsonNull -> null
            else -> (m as? JsonPrimitive)?.takeIf { it.isString && it.content.isNotEmpty() }?.content ?: return null
        }
        val voice = raw.text("voice")?.takeIf(String::isNotEmpty) ?: return null
        return ReadChoice.Cloud(provider, model, voice, (raw["tuning"] as? JsonObject)?.let(::tuning)?.takeUnless { it.empty })
    }

    private fun tuning(raw: JsonObject) = ReadTuning(
        speed = raw.double("speed"),
        tone = raw.text("tone")?.takeIf(BOT_VOICE_TONES::contains),
        pace = raw.text("pace")?.takeIf(BOT_VOICE_PACES::contains),
        stability = raw.double("stability"),
        similarity = raw.double("similarity"),
        styleExaggeration = raw.double("styleExaggeration"),
    )

    fun live(element: JsonElement?): LiveValue? {
        val value = element as? JsonObject ?: return null
        val enabled = value.bool("enabled") ?: return null
        val choice = when (val raw = value["choice"]) {
            null, is JsonNull -> null
            is JsonObject -> LiveVoiceChoice(
                provider = raw.text("provider")?.takeIf(LIVE_PROVIDERS::contains) ?: return null,
                model = raw.text("model")?.takeIf(String::isNotEmpty) ?: return null,
                voice = raw.text("voice")?.takeIf(String::isNotEmpty) ?: return null,
                tone = raw.text("tone")?.takeIf(BOT_VOICE_TONES::contains),
                pace = raw.text("pace")?.takeIf(BOT_VOICE_PACES::contains),
            )
            else -> return null
        }
        val silence = when (val raw = value["silenceSeconds"]) {
            null, is JsonNull -> null
            else -> value.int("silenceSeconds") ?: return null
        }
        return LiveValue(enabled, choice, silence)
    }

    fun tools(element: JsonElement?): BotTools? {
        val value = element as? JsonObject ?: return null
        return BotTools(value.bool("transcription") ?: return null, value.bool("translation") ?: return null)
    }

    fun json(value: ReadAloudValue): JsonObject = buildJsonObject {
        put("enabled", value.enabled)
        when (val choice = value.choice) {
            null -> put("choice", JsonNull)
            is ReadChoice.Device -> put("choice", buildJsonObject { put("provider", ReadAloudText.DEVICE); choice.voice?.let { put("voice", it) } })
            is ReadChoice.Cloud -> put("choice", buildJsonObject {
                put("provider", choice.provider); put("model", choice.model); put("voice", choice.voice)
                choice.tuning?.takeUnless { it.empty }?.let { t ->
                    put("tuning", buildJsonObject {
                        ReadTuning.NUMBERS.forEach { key -> t.number(key)?.let { put(key, it) } }
                        t.tone?.let { put("tone", it) }
                        t.pace?.let { put("pace", it) }
                    })
                }
            })
        }
    }

    fun json(value: LiveValue): JsonObject = buildJsonObject {
        put("enabled", value.enabled)
        val choice = value.choice
        if (choice == null) put("choice", JsonNull) else put("choice", buildJsonObject {
            put("provider", choice.provider); put("model", choice.model); put("voice", choice.voice)
            choice.tone?.let { put("tone", it) }
            choice.pace?.let { put("pace", it) }
        })
        value.silenceSeconds?.let { put("silenceSeconds", it) }
    }

    fun json(value: BotTools): JsonObject = buildJsonObject { put("transcription", value.transcription); put("translation", value.translation) }

    /** The view of one area, or null when any part of it is not what this app knows; [reserve] reads its reserve too. */
    fun <T> view(element: JsonElement?, parse: (JsonElement?) -> T?, reserve: Boolean = false): BotVoiceView<T>? {
        val view = element as? JsonObject ?: return null
        val revision = view.text("revision")?.takeIf(String::isNotEmpty) ?: return null
        val saved = if (reserve) reserve(view["reserve"]) ?: return null else Keep
        @Suppress("UNCHECKED_CAST")
        return BotVoiceView(parse(view["value"]) ?: return null, revision, view.bool("inherited") ?: return null, saved as? ReserveView<ReadReserve>)
    }

    private object Keep

    /** A Bot's reserve field: the reserve, [Keep] for none, or null for a shape this app does not know. */
    private fun reserve(raw: JsonElement?): Any? = when (val field = ReserveCodec.field(raw, ReserveCodec::read)) {
        null -> Keep
        ReserveCodec.Unknown -> null
        else -> field
    }

    fun <T> saved(element: JsonElement?, parse: (JsonElement?) -> T?, reserve: Boolean = false): BotVoiceSaved<T>? {
        val saved = element as? JsonObject ?: return null
        val before = when (val raw = saved["before"]) {
            null, is JsonNull -> null
            else -> parse(raw) ?: return null
        }
        val beforeReserve = if (reserve) reserve(saved["beforeReserve"]) ?: return null else Keep
        @Suppress("UNCHECKED_CAST")
        return BotVoiceSaved(view(saved["view"], parse, reserve) ?: return null, before, beforeReserve as? ReserveView<ReadReserve>)
    }

    /** The results in the order asked; a success this app cannot read counts as a plain failure for that Bot. */
    fun <T> results(body: String, parse: (JsonElement?) -> T?, reserve: Boolean = false): List<BotVoiceResult<T>>? {
        val list = root(body)?.get("results") as? JsonArray ?: return null
        return list.map { entry ->
            val item = entry as? JsonObject ?: return null
            val botId = item.text("botId") ?: return null
            if (item.bool("ok") == true) {
                saved(item, parse, reserve)?.let { BotVoiceResult.Saved(botId, it) } ?: BotVoiceResult.Failed(botId, "failed")
            } else BotVoiceResult.Failed(botId, item.text("code") ?: "failed")
        }
    }

    fun root(body: String) = runCatching { Json.parseToJsonElement(body) }.getOrNull() as? JsonObject

    fun element(value: Any?): JsonElement = when (value) {
        null -> JsonNull
        is ReadAloudValue -> json(value)
        is LiveValue -> json(value)
        is BotTools -> json(value)
        else -> throw IllegalArgumentException("unknown bot voice value")
    }

    fun list(ids: List<Pair<String, String>>) = buildJsonArray {
        ids.forEach { (botId, revision) -> add(buildJsonObject { put("botId", botId); put("ifRevision", revision) }) }
    }
}

private fun JsonObject.text(key: String) = (this[key] as? JsonPrimitive)?.takeIf { it.isString }?.content
private fun JsonObject.bool(key: String) = (this[key] as? JsonPrimitive)?.takeUnless { it.isString }?.booleanOrNull
private fun JsonObject.int(key: String) = (this[key] as? JsonPrimitive)?.takeUnless { it.isString || it.booleanOrNull != null }?.intOrNull
private fun JsonObject.double(key: String) = (this[key] as? JsonPrimitive)?.takeUnless { it.isString || it.booleanOrNull != null }?.doubleOrNull
