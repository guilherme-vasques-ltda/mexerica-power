package ai.nuphos.android.mexerica.voice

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
    private const val PREFS = "mexerica_voice"
    private const val CHOSEN = "voiceToText"

    /** Saved per account, so a paid provider one person picked is never used for another. */
    fun chosen(context: Context, userId: String?): String =
        userId?.takeIf { it.isNotEmpty() }
            ?.let { context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("$CHOSEN.$it", null) }
            ?: SERVER

    fun choose(context: Context, userId: String?, choice: String) {
        if (userId.isNullOrEmpty()) return
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("$CHOSEN.$userId", choice).apply()
    }

    /**
     * The provider actually used: only while the server transcribes with it and the person's key for
     * it works. Otherwise the server's own dictation, as before, never a paid provider nobody picked.
     */
    fun provider(chosen: String, offered: VoiceCapabilities?, keys: List<VoiceKey>): String? =
        chosen.takeIf { it != SERVER && offered != null && it in offered.stt && keys.any { key -> key.provider == it && key.working } }
}

/**
 * Dictation's transport: the provider the person picked in Settings, read when each take ends, or
 * the server's own dictation. A provider's refusal keeps its fixed message; nothing from the body.
 */
class ChosenVoiceTransport(
    private val server: WhisperTransport,
    private val chosen: () -> String,
    private val offer: suspend (String) -> Pair<VoiceCapabilities?, List<VoiceKey>> = { token ->
        VoiceOffer.refresh(token)
        VoiceOffer.capabilities to VoiceOffer.keys
    },
    private val api: (String) -> VoiceApi = { VoiceApi(it) },
) : WhisperTransport {
    override suspend fun transcribe(file: File, token: String, teamId: String, prompt: String): Transcript {
        val choice = chosen()
        if (choice == VoiceToText.SERVER) return server.transcribe(file, token, teamId, prompt)
        val (offered, keys) = offer(token)
        val provider = VoiceToText.provider(choice, offered, keys) ?: return server.transcribe(file, token, teamId, prompt)
        require(file.length() in 1..ai.nuphos.android.voice.NuphosWhisperTransport.MAX_AUDIO_BYTES) { "The recording is empty or too large. Record a shorter message." }
        val reply = try {
            api(token).transcribe(provider, file, prompt)
        } catch (e: CancellationException) { throw e }
        catch (e: VoiceApi.Refused) { throw failure(e) }
        catch (e: IOException) { throw VoiceFailure(0) }
        return Transcript(reply.text.trim(), reply.language)
    }

    private fun failure(refused: VoiceApi.Refused) = when {
        refused.code == "ai_consent_required" -> VoiceFailure(403, refused.code)
        refused.status == 401 || refused.status == 413 || refused.status == 429 -> VoiceFailure(refused.status, refused.code)
        else -> VoiceFailure(503)
    }
}
