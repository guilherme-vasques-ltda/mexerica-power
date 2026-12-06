package ai.nuphos.android.mexerica.transcription

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.intOrNull

/**
 * What the server offers for transcribing received media (`GET /agent/mexerica-transcription/capabilities`).
 * Null on a server without it, with it off or with nothing to pay for a transcription: nothing is shown.
 */
data class TranscriptionOffer(
    val media: List<String>,
    val contacts: List<String>,
    val defaults: Defaults,
    val personalKey: Boolean,
    val managed: Boolean,
    val overage: Boolean,
) {
    data class Defaults(val audio: Boolean, val video: Boolean, val contacts: String)

    companion object {
        /** The provider of the person's own key; its name is shown only beside that key. */
        const val KEY_PROVIDER = "mamute"

        /** Version 1 only; a broken or unknown answer is read as no offer, never guessed. */
        fun parse(body: String): TranscriptionOffer? {
            val root = runCatching { Json.parseToJsonElement(body) }.getOrNull() as? JsonObject ?: return null
            val offer = root["transcription"] as? JsonObject ?: return null
            if ((offer["version"] as? JsonPrimitive)?.takeUnless { it.isString }?.intOrNull != 1) return null
            val defaults = offer["defaults"] as? JsonObject ?: return null
            fun names(value: JsonElement?) = (value as? JsonArray)?.mapNotNull { (it as? JsonPrimitive)?.takeIf(JsonPrimitive::isString)?.content }
            fun flag(source: JsonObject, key: String) = (source[key] as? JsonPrimitive)?.takeUnless { it.isString }?.booleanOrNull
            val parsed = TranscriptionOffer(
                media = names(offer["media"]) ?: return null,
                contacts = names(offer["contacts"]) ?: return null,
                defaults = Defaults(
                    audio = flag(defaults, "audio") ?: return null,
                    video = flag(defaults, "video") ?: return null,
                    contacts = (defaults["contacts"] as? JsonPrimitive)?.takeIf { it.isString }?.content ?: return null,
                ),
                personalKey = flag(offer, "personalKey") == true,
                managed = flag(offer, "managed") == true,
                overage = flag(offer, "overage") == true,
            )
            return parsed.takeIf { it.personalKey || it.managed }
        }
    }
}

/** The person's managed minutes this month (`GET /agent/mexerica-transcription/usage`); null where there is no managed service. */
data class TranscriptionUsage(
    val month: String,
    val usedMinutes: Int,
    val reservedMinutes: Int,
    val limitMinutes: Int,
    val quotaExceeded: Boolean,
    /** Absent on an older server or with translation off. */
    val translation: TranslationUsage? = null,
) {
    companion object {
        /** `{}` is no managed service; any other answer that is not a usage throws, never read as "nothing used". */
        fun read(body: String): TranscriptionUsage? {
            val root = runCatching { Json.parseToJsonElement(body) }.getOrNull() as? JsonObject
            if (root != null && "usage" !in root) return null
            return parse(body) ?: throw java.io.IOException("transcription usage: unreadable answer")
        }

        fun parse(body: String): TranscriptionUsage? {
            val root = runCatching { Json.parseToJsonElement(body) }.getOrNull() as? JsonObject ?: return null
            val usage = root["usage"] as? JsonObject ?: return null
            fun minutes(key: String) = (usage[key] as? JsonPrimitive)?.takeUnless { it.isString }?.intOrNull?.takeIf { it >= 0 }
            return TranscriptionUsage(
                month = (usage["month"] as? JsonPrimitive)?.takeIf { it.isString }?.content ?: return null,
                usedMinutes = minutes("usedMinutes") ?: return null,
                reservedMinutes = minutes("reservedMinutes") ?: return null,
                limitMinutes = minutes("limitMinutes") ?: return null,
                quotaExceeded = (usage["code"] as? JsonPrimitive)?.content == "transcription_quota_exceeded",
                translation = TranslationUsage.parse(root["translation"] as? JsonObject),
            )
        }

        /** Minutes as whole hours and the minutes left over: 90 is 1 h 30 min. */
        fun hoursAndMinutes(minutes: Int): Pair<Int, Int> = minutes / 60 to minutes % 60
    }
}

/** The person's translated characters this month, next to the minutes; anything malformed is left out. */
data class TranslationUsage(val month: String, val usedChars: Int, val reservedChars: Int, val limitChars: Int, val quotaExceeded: Boolean) {
    /** Counted as the minutes are: what is used and what is held for a translation under way. */
    val shownChars: Int get() = usedChars + reservedChars

    companion object {
        fun parse(chars: JsonObject?): TranslationUsage? {
            if (chars == null) return null
            fun count(key: String) = (chars[key] as? JsonPrimitive)?.takeUnless { it.isString }?.intOrNull?.takeIf { it >= 0 }
            return TranslationUsage(
                month = (chars["month"] as? JsonPrimitive)?.takeIf { it.isString }?.content ?: return null,
                usedChars = count("usedChars") ?: return null,
                reservedChars = count("reservedChars") ?: return null,
                limitChars = count("limitChars") ?: return null,
                quotaExceeded = (chars["code"] as? JsonPrimitive)?.content == "translation_quota_exceeded",
            )
        }

        /** A count with the grouping of `locale`: 1,500 in English, 1.500 in Portuguese. */
        fun number(count: Int, locale: java.util.Locale): String = java.text.NumberFormat.getIntegerInstance(locale).format(count)
    }
}
