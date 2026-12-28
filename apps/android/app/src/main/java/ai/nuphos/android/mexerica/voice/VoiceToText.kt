package ai.nuphos.android.mexerica.voice

import ai.nuphos.android.model.Words
import ai.nuphos.android.NuphosApplication
import ai.nuphos.android.R
import ai.nuphos.android.voice.NuphosWhisperTransport
import ai.nuphos.android.voice.Transcript
import ai.nuphos.android.voice.VoiceFailure
import ai.nuphos.android.voice.WhisperTransport
import android.content.Context
import kotlinx.coroutines.CancellationException
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import java.io.File
import java.io.IOException

/** The text of a recording as the server gives it, and whether the reserve the person authorized made it. */
data class VoiceTranscript(val text: String, val language: String?, val reserveUsed: Boolean = false) {
    companion object {
        fun parse(body: String): VoiceTranscript? {
            val root = runCatching { Json.parseToJsonElement(body) }.getOrNull() as? JsonObject ?: return null
            val text = (root["text"] as? JsonPrimitive)?.takeIf { it.isString }?.content ?: return null
            val language = (root["language"] as? JsonPrimitive)?.takeIf { it.isString }?.content?.takeIf { it.isNotEmpty() }
            return VoiceTranscript(text, language)
        }
    }
}

/**
 * Who turns dictation into text: the server's own dictation, this phone alone, or a provider with
 * the person's key.
 */
object VoiceToText {
    const val SERVER = "server"
    const val DEVICE = "device"
    const val DEVICE_UNAVAILABLE = "device_unavailable"
    const val DEVICE_LANGUAGE = "device_language"
    const val DEVICE_FAILED = "device_failed"
    /** No answer from this server at all. */
    const val OFFLINE = "voice_offline"
    const val LOST = "voice_key_lost"
    private const val PREFS = "mexerica_voice"
    private const val CHOSEN = "voiceToText"

    /**
     * The account a pick belongs to, `<user>@<server>`: the same user id on another server is
     * another person. Null when signed out.
     */
    fun account(userId: String?, origin: String): String? =
        userId?.takeIf { it.isNotEmpty() }?.let { "$it@${origin.trim().trimEnd('/')}" }

    /** The account a token signs in to. */
    fun accountFor(userId: String?, token: String?): String? =
        token?.let { account(userId, ai.nuphos.android.data.BackendOrigin.forToken(it)) }

    internal fun keyFor(account: String?): String? = account?.takeIf { it.isNotEmpty() }?.let { "$CHOSEN.$it" }

    /** Saved per account, so a paid provider one person picked is never used for another. Null: never picked. */
    fun chosen(context: Context, account: String?): String? =
        keyFor(account)?.let { offered(context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(it, null)) }

    /** A saved pick this app offers: "this phone" reads as never picked while it is not offered. */
    fun offered(chosen: String?): String? = chosen.takeUnless { it == DEVICE && !OnDeviceSpeech.OFFERED }

    /** The picks Settings lists: the server's dictation, this phone, the usable providers and a lost pick. */
    fun options(chosen: String?, device: Boolean, usable: List<String>, lost: Boolean): List<String> =
        listOf(SERVER) + listOfNotNull(DEVICE.takeIf { device || chosen == it }) + usable + listOfNotNull(chosen?.takeIf { lost })

    fun choose(context: Context, account: String?, choice: String) {
        val key = keyFor(account) ?: return
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(key, choice).apply()
    }

    /**
     * The provider actually used, only while the server transcribes with it and the person's key for
     * it works. Until the person picks, a saved key that works is used, since the server's own
     * dictation needs a key the server may not have; "Standard dictation" picked keeps the server's.
     * A provider the person picked is never swapped for another key or the server's dictation.
     */
    fun provider(chosen: String?, offered: VoiceCapabilities?, keys: List<VoiceKey>): String? {
        if (chosen == SERVER || chosen == DEVICE || offered == null) return null
        val usable = usable(offered, keys)
        return if (chosen != null) chosen.takeIf { it in usable } else usable.firstOrNull()
    }

    /**
     * A provider the person picked that cannot be used now: no valid offer with it, or no working key
     * for it. Dictation is refused until they pick again, never sent elsewhere, not even to the
     * server's own dictation.
     */
    fun lost(chosen: String?, offered: VoiceCapabilities?, keys: List<VoiceKey>): Boolean =
        chosen != null && chosen != SERVER && chosen != DEVICE && provider(chosen, offered, keys) == null

    private fun usable(offered: VoiceCapabilities, keys: List<VoiceKey>) =
        offered.stt.filter { provider -> keys.any { it.provider == provider && it.working } }

    /** What the person reads when dictation fails, by the error code only. Null keeps the original failure. */
    fun failure(context: Context, code: String?, offered: VoiceCapabilities?): String? = when (code) {
        "voice_unavailable" -> if (offered?.stt.isNullOrEmpty()) null else context.getString(R.string.mexerica_voice_stt_needs_key)
        "voice_key_missing" -> context.getString(R.string.mexerica_voice_stt_needs_key)
        "voice_key_invalid" -> context.getString(R.string.mexerica_voice_stt_key_broken)
        LOST -> context.getString(R.string.mexerica_voice_stt_key_lost)
        "voice_provider_refused" -> context.getString(R.string.mexerica_voice_stt_refused)
        "voice_provider_limited" -> context.getString(R.string.mexerica_voice_provider_limited)
        "voice_provider_unreachable", OFFLINE -> context.getString(R.string.mexerica_voice_key_unreachable)
        "voice_transcription_limited" -> context.getString(R.string.mexerica_voice_stt_limited)
        "voice_audio_invalid" -> context.getString(R.string.mexerica_voice_stt_audio_invalid)
        "recording_too_large" -> context.getString(R.string.mexerica_voice_stt_too_large)
        DEVICE_UNAVAILABLE -> context.getString(R.string.mexerica_voice_stt_device_unavailable)
        DEVICE_LANGUAGE -> context.getString(R.string.mexerica_voice_stt_device_language)
        DEVICE_FAILED -> context.getString(R.string.mexerica_voice_stt_device_failed)
        else -> null
    }
}

/** A dictation failure the person can act on, already in their language. */
class VoiceToTextFailure(message: String, val canRetry: Boolean = false) : IOException(message)

/** Dictation for this app: the person's pick, read from their account, with messages from its resources. */
fun chosenVoiceTransport(context: Context): WhisperTransport {
    val app = context.applicationContext
    return ChosenVoiceTransport(
        NuphosWhisperTransport(),
        { token -> VoiceToText.chosen(app, VoiceToText.accountFor((app as? NuphosApplication)?.authSession?.user?.id, token)) },
        explain = { code, offered -> VoiceToText.failure(app, code, offered) },
        device = { file -> if (OnDeviceSpeech.available(app)) OnDeviceSpeech.transcribe(app, file) else null },
        reserveUsed = { provider ->
            val name = VoiceKey.NAMES[provider] ?: provider
            android.os.Handler(android.os.Looper.getMainLooper()).post {
                android.widget.Toast.makeText(app, app.getString(R.string.mexerica_voice_reserve_used_dictation, name), android.widget.Toast.LENGTH_LONG).show()
            }
        },
    )
}

/**
 * Dictation's transport: the provider the person picked in Settings, read when each take ends, or
 * the server's own dictation. A provider's refusal keeps its fixed message; nothing from the body.
 */
class ChosenVoiceTransport(
    private val server: WhisperTransport,
    /** The pick of the account `token` signs in to. */
    private val chosen: (String) -> String?,
    /** Null when the server could not be asked: the offer is unknown, not absent. */
    private val offer: suspend (String) -> Pair<VoiceCapabilities?, List<VoiceKey>>? = { token ->
        VoiceOffer.refresh(token)
        if (VoiceOffer.confirmed(token)) VoiceOffer.capabilities to VoiceOffer.keys else null
    },
    private val api: (String) -> VoiceApi = { VoiceApi(it) },
    private val explain: (String?, VoiceCapabilities?) -> String? = { _, _ -> null },
    /** This phone's own transcript, or null where it has no offline recognizer. */
    private val device: suspend (File) -> Transcript? = { null },
    /** The account's dictation reserve that stands for this provider, or null; read only where the server offers it. */
    private val reserve: suspend (String, String) -> ReserveMark? = { token, provider -> VoiceReserves.mark(VoiceReserves.dictation(token), provider) },
    /** Told the destination the person chose when the server says the reserve made the text. */
    private val reserveUsed: (String) -> Unit = {},
) : WhisperTransport {
    override suspend fun transcribe(file: File, token: String, teamId: String, prompt: String): Transcript {
        val choice = chosen(token)
        // Picked "this phone": the recording stays here, never sent to the server or a provider instead.
        if (choice == VoiceToText.DEVICE) return onDevice(file)
        val read = offer(token)
        // A picked provider is never swapped for the server's dictation on an offer that could not be read.
        if (read == null && choice != null && choice != VoiceToText.SERVER) {
            throw explain(VoiceToText.OFFLINE, null)?.let { VoiceToTextFailure(it, canRetry = true) } ?: VoiceFailure(0)
        }
        val (offered, keys) = read ?: (null to emptyList())
        val provider = VoiceToText.provider(choice, offered, keys)
        if (VoiceToText.lost(choice, offered, keys)) {
            throw explain(VoiceToText.LOST, offered)?.let { VoiceToTextFailure(it) } ?: VoiceFailure(409, VoiceToText.LOST)
        }
        if (provider == null) {
            return try {
                server.transcribe(file, token, teamId, prompt)
            } catch (e: VoiceFailure) {
                throw explain(e.code, offered)?.let { VoiceToTextFailure(it, e.canRetry) } ?: e
            }
        }
        require(file.length() in 1..NuphosWhisperTransport.MAX_AUDIO_BYTES) { Words(R.string.fixed_recording_empty_large) }
        val mark = if (offered?.reserve?.dictation?.primary?.contains(provider) == true) reserve(token, provider) else null
        val reply = try {
            api(token).transcribe(provider, file, prompt, mark?.revision)
        } catch (e: CancellationException) { throw e }
        catch (e: VoiceApi.Refused) { throw explain(e.code, offered)?.let { VoiceToTextFailure(it, VoiceFailure.passing(e.status, e.code)) } ?: failure(e) }
        catch (e: IOException) { throw explain(VoiceToText.OFFLINE, offered)?.let { VoiceToTextFailure(it, canRetry = true) } ?: VoiceFailure(0) }
        if (reply.reserveUsed && mark != null) reserveUsed(mark.destination)
        return Transcript(reply.text.trim(), reply.language)
    }

    private suspend fun onDevice(file: File): Transcript {
        val code = try {
            device(file)?.let { return it }
            VoiceToText.DEVICE_UNAVAILABLE
        } catch (e: CancellationException) { throw e }
        catch (e: OnDeviceFailure) { if (e.language) VoiceToText.DEVICE_LANGUAGE else VoiceToText.DEVICE_FAILED }
        catch (e: IOException) { VoiceToText.DEVICE_FAILED }
        throw explain(code, null)?.let { VoiceToTextFailure(it) } ?: VoiceFailure(503, code)
    }

    private fun failure(refused: VoiceApi.Refused) = when {
        refused.code == "ai_consent_required" -> VoiceFailure(403, refused.code)
        refused.status == 401 || refused.status == 413 || refused.status == 429 -> VoiceFailure(refused.status, refused.code)
        else -> VoiceFailure(503, canRetry = VoiceFailure.passing(refused.status, refused.code))
    }
}
