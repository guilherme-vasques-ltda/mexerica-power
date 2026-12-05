package ai.nuphos.android.mexerica.voice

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

/** The text of a recording as the server gives it. */
data class VoiceTranscript(val text: String, val language: String?) {
    companion object {
        fun parse(body: String): VoiceTranscript? {
            val root = runCatching { Json.parseToJsonElement(body) }.getOrNull() as? JsonObject ?: return null
            val text = (root["text"] as? JsonPrimitive)?.takeIf { it.isString }?.content ?: return null
            val language = (root["language"] as? JsonPrimitive)?.takeIf { it.isString }?.content?.takeIf { it.isNotEmpty() }
            return VoiceTranscript(text, language)
        }
    }
}

/** Who turns dictation into text: the server's own dictation, or a provider with the person's key. */
object VoiceToText {
    const val SERVER = "server"
    /** No answer from this server at all. */
    const val OFFLINE = "voice_offline"
    private const val PREFS = "mexerica_voice"
    private const val CHOSEN = "voiceToText"

    /** Saved per account, so a paid provider one person picked is never used for another. Null: never picked. */
    fun chosen(context: Context, userId: String?): String? =
        userId?.takeIf { it.isNotEmpty() }
            ?.let { context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("$CHOSEN.$it", null) }

    fun choose(context: Context, userId: String?, choice: String) {
        if (userId.isNullOrEmpty()) return
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("$CHOSEN.$userId", choice).apply()
    }

    /**
     * The provider actually used, only while the server transcribes with it and the person's key for
     * it works. Until the person picks, a saved key that works is used, since the server's own
     * dictation needs a key the server may not have; "Standard dictation" picked keeps the server's.
     */
    fun provider(chosen: String?, offered: VoiceCapabilities?, keys: List<VoiceKey>): String? {
        if (chosen == SERVER || offered == null) return null
        val usable = offered.stt.filter { provider -> keys.any { it.provider == provider && it.working } }
        return chosen?.takeIf { it in usable } ?: usable.firstOrNull()
    }

    /** What the person reads when dictation fails, by the error code only. Null keeps the original failure. */
    fun failure(context: Context, code: String?, offered: VoiceCapabilities?): String? = when (code) {
        "voice_unavailable" -> if (offered?.stt.isNullOrEmpty()) null else context.getString(R.string.mexerica_voice_stt_needs_key)
        "voice_key_missing" -> context.getString(R.string.mexerica_voice_stt_needs_key)
        "voice_key_invalid" -> context.getString(R.string.mexerica_voice_stt_key_broken)
        "voice_provider_refused" -> context.getString(R.string.mexerica_voice_stt_refused)
        "voice_provider_limited" -> context.getString(R.string.mexerica_voice_provider_limited)
        "voice_provider_unreachable", OFFLINE -> context.getString(R.string.mexerica_voice_key_unreachable)
        "voice_transcription_limited" -> context.getString(R.string.mexerica_voice_stt_limited)
        "voice_audio_invalid" -> context.getString(R.string.mexerica_voice_stt_audio_invalid)
        "recording_too_large" -> context.getString(R.string.mexerica_voice_stt_too_large)
        else -> null
    }
}

/** A dictation failure the person can act on, already in their language. */
class VoiceToTextFailure(message: String) : IOException(message)

/** Dictation for this app: the person's pick, read from their account, with messages from its resources. */
fun chosenVoiceTransport(context: Context): WhisperTransport {
    val app = context.applicationContext
    return ChosenVoiceTransport(
        NuphosWhisperTransport(),
        { VoiceToText.chosen(app, (app as? NuphosApplication)?.authSession?.user?.id) },
        explain = { code, offered -> VoiceToText.failure(app, code, offered) },
    )
}

/**
 * Dictation's transport: the provider the person picked in Settings, read when each take ends, or
 * the server's own dictation. A provider's refusal keeps its fixed message; nothing from the body.
 */
class ChosenVoiceTransport(
    private val server: WhisperTransport,
    private val chosen: () -> String?,
    private val offer: suspend (String) -> Pair<VoiceCapabilities?, List<VoiceKey>> = { token ->
        VoiceOffer.refresh(token)
        VoiceOffer.capabilities to VoiceOffer.keys
    },
    private val api: (String) -> VoiceApi = { VoiceApi(it) },
    private val explain: (String?, VoiceCapabilities?) -> String? = { _, _ -> null },
) : WhisperTransport {
    override suspend fun transcribe(file: File, token: String, teamId: String, prompt: String): Transcript {
        val choice = chosen()
        val (offered, keys) = offer(token)
        val provider = VoiceToText.provider(choice, offered, keys)
        if (provider == null) {
            return try {
                server.transcribe(file, token, teamId, prompt)
            } catch (e: VoiceFailure) {
                throw explain(e.code, offered)?.let(::VoiceToTextFailure) ?: e
            }
        }
        require(file.length() in 1..NuphosWhisperTransport.MAX_AUDIO_BYTES) { "The recording is empty or too large. Record a shorter message." }
        val reply = try {
            api(token).transcribe(provider, file, prompt)
        } catch (e: CancellationException) { throw e }
        catch (e: VoiceApi.Refused) { throw explain(e.code, offered)?.let(::VoiceToTextFailure) ?: failure(e) }
        catch (e: IOException) { throw explain(VoiceToText.OFFLINE, offered)?.let(::VoiceToTextFailure) ?: VoiceFailure(0) }
        return Transcript(reply.text.trim(), reply.language)
    }

    private fun failure(refused: VoiceApi.Refused) = when {
        refused.code == "ai_consent_required" -> VoiceFailure(403, refused.code)
        refused.status == 401 || refused.status == 413 || refused.status == 429 -> VoiceFailure(refused.status, refused.code)
        else -> VoiceFailure(503)
    }
}
