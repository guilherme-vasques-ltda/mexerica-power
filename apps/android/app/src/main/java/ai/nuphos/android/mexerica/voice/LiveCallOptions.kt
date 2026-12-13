package ai.nuphos.android.mexerica.voice

import ai.nuphos.android.R
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

private val MODEL_ID = Regex("^[A-Za-z0-9._:-]{1,100}$")

private fun root(body: String) = runCatching { Json.parseToJsonElement(body) }.getOrNull() as? JsonObject

private fun JsonObject.text(key: String) = (this[key] as? JsonPrimitive)?.takeIf { it.isString }?.content

private fun JsonObject.strings(key: String) = (this[key] as? JsonArray).orEmpty()
    .mapNotNull { (it as? JsonPrimitive)?.takeIf(JsonPrimitive::isString)?.content?.takeIf(String::isNotEmpty) }

/** What `GET /mexerica-voice/realtime/:provider/options` answers: models newest first and the voices. */
data class LiveCallOptions(
    val provider: String,
    val models: List<String>,
    val defaultModel: String,
    val voices: List<String>,
    val defaultVoice: String,
) {
    /** The saved model while the account still has it; otherwise the server's default. */
    fun model(saved: String?): String = saved?.takeIf(models::contains) ?: defaultModel

    fun voice(saved: String?): String = saved?.takeIf(voices::contains) ?: defaultVoice

    companion object {
        const val OPENAI = "openai"
        const val GOOGLE = "google"

        fun parse(body: String): LiveCallOptions? {
            val options = root(body)?.get("options") as? JsonObject ?: return null
            val provider = options.text("provider")?.takeIf(VoiceCapabilities.PROVIDERS::contains) ?: return null
            val models = options.strings("models").filter(MODEL_ID::matches).distinct()
            val voices = options.strings("voices").filter(MODEL_ID::matches).distinct()
            if (models.isEmpty() || voices.isEmpty()) return null
            val defaultModel = options.text("defaultModel")?.takeIf(models::contains) ?: models.first()
            val defaultVoice = options.text("defaultVoice")?.takeIf(voices::contains) ?: voices.first()
            return LiveCallOptions(provider, models, defaultModel, voices, defaultVoice)
        }
    }
}

/** Why live options or a preview could not be had, as the app says it; never what a provider said. */
enum class LiveCallProblem {
    KeyMissing, KeyInvalid, ModelUnavailable, VoiceUnavailable, CallsLimited, ProviderLimited,
    ProviderUnreachable, NoRealtimeModel, NotAvailable, ConsentRequired, AccountDeletionPending, PreviewNotPlayed, Failed,
    /** A call: the microphone was refused, the sound could not open, the server never got ready or the line dropped. */
    Microphone, AudioFailed, NoAnswer, ConnectionLost, ServerBusy, CallActive, UpdateApp, GeminiTerms;

    companion object {
        fun of(code: String?): LiveCallProblem = when (code) {
            "voice_key_missing" -> KeyMissing
            "voice_key_invalid" -> KeyInvalid
            "voice_model_unavailable" -> ModelUnavailable
            "voice_voice_unavailable" -> VoiceUnavailable
            "voice_calls_limited" -> CallsLimited
            "voice_provider_limited" -> ProviderLimited
            "voice_provider_unreachable" -> ProviderUnreachable
            "voice_no_realtime_model" -> NoRealtimeModel
            "not_found", "voice_insecure_server" -> NotAvailable
            "ai_consent_required" -> ConsentRequired
            "account_deletion_pending" -> AccountDeletionPending
            "voice_relay_busy" -> ServerBusy
            "voice_call_active" -> CallActive
            "voice_relay_upgrade" -> UpdateApp
            "voice_gemini_terms_required", "voice_gemini_terms_changed" -> GeminiTerms
            else -> Failed
        }

        fun of(error: Throwable): LiveCallProblem = when (error) {
            is VoiceApi.Refused -> of(error.code)
            is PreviewPlaybackFailed -> PreviewNotPlayed
            is java.io.IOException -> ProviderUnreachable
            else -> Failed
        }
    }
}

internal fun problemText(problem: LiveCallProblem): Int = when (problem) {
    LiveCallProblem.KeyMissing -> R.string.mexerica_live_error_key_missing
    LiveCallProblem.KeyInvalid -> R.string.mexerica_live_error_key_invalid
    LiveCallProblem.ModelUnavailable -> R.string.mexerica_live_error_model
    LiveCallProblem.VoiceUnavailable -> R.string.mexerica_live_error_voice
    LiveCallProblem.CallsLimited -> R.string.mexerica_live_error_calls_limited
    LiveCallProblem.ProviderLimited -> R.string.mexerica_live_error_provider_limited
    LiveCallProblem.ProviderUnreachable -> R.string.mexerica_live_error_unreachable
    LiveCallProblem.NoRealtimeModel -> R.string.mexerica_live_error_no_model
    LiveCallProblem.NotAvailable -> R.string.mexerica_live_error_not_available
    LiveCallProblem.ConsentRequired -> R.string.mexerica_live_error_consent
    LiveCallProblem.AccountDeletionPending -> R.string.mexerica_live_error_deleting
    LiveCallProblem.PreviewNotPlayed -> R.string.mexerica_live_error_preview
    LiveCallProblem.Failed -> R.string.mexerica_live_error_failed
    LiveCallProblem.Microphone -> R.string.mexerica_live_error_microphone
    LiveCallProblem.AudioFailed -> R.string.mexerica_live_error_audio
    LiveCallProblem.NoAnswer -> R.string.mexerica_live_error_no_answer
    LiveCallProblem.ConnectionLost -> R.string.mexerica_live_error_connection
    LiveCallProblem.ServerBusy -> R.string.mexerica_live_error_busy
    LiveCallProblem.CallActive -> R.string.mexerica_live_error_call_active
    LiveCallProblem.UpdateApp -> R.string.mexerica_live_error_update
    LiveCallProblem.GeminiTerms -> R.string.mexerica_live_gemini_needed
}

/**
 * What the picked provider does with a call beyond the voice: OpenAI bills a text model for the
 * actions too; Google may keep free-tier conversations, and its API does not say the tier.
 */
internal fun providerNote(provider: String): Int? = when (provider) {
    LiveCallOptions.OPENAI -> R.string.mexerica_live_openai_text_model
    LiveCallOptions.GOOGLE -> R.string.mexerica_live_google_free_tier
    else -> null
}

/** The phone could not play a voice sample the server sent. */
class PreviewPlaybackFailed : Exception("The voice sample could not be played")
