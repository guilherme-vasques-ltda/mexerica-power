package ai.nuphos.android.mexerica.voice

import ai.nuphos.android.R

/** What a key test says: the key works, the provider refused it, or why there was no verdict. */
object VoiceKeyTest {
    /** Whether the key works, and the string that says it. Only the server's error code is read, never the provider's answer. */
    fun outcome(result: Result<VoiceKey>): Pair<Boolean, Int> = result.fold(
        onSuccess = { key -> if (key.working) true to R.string.mexerica_voice_key_works else false to R.string.mexerica_voice_key_invalid },
        onFailure = { failure ->
            false to when ((failure as? VoiceApi.Refused)?.code) {
                "voice_key_invalid" -> R.string.mexerica_voice_key_invalid
                "voice_key_checks_limited" -> R.string.mexerica_voice_key_limited
                "voice_provider_limited" -> R.string.mexerica_voice_provider_limited
                "voice_provider_unreachable" -> R.string.mexerica_voice_key_unreachable
                else -> R.string.mexerica_voice_key_test_failed
            }
        },
    )

    /** Each name read the way its language says it: "do Google", "da OpenAI". */
    fun pageLabel(provider: String): Int = when (provider) {
        "openai" -> R.string.mexerica_voice_key_get_openai
        "google" -> R.string.mexerica_voice_key_get_google
        else -> R.string.mexerica_voice_key_get_xai
    }
}
