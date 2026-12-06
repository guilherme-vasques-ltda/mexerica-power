package ai.nuphos.android.mexerica.voice

import android.content.Context

/** The live call provider, model and voice a person picked, kept on this phone per account. */
object LiveCallChoice {
    private const val PREFS = "mexerica_voice"

    /** The providers this app can list live models and voices for. */
    val SUPPORTED = listOf(LiveCallOptions.OPENAI, LiveCallOptions.GOOGLE)

    /**
     * Providers a call can use now: offered by the server's relay, placed by this app and with a
     * working key. A server without `relay` (older, or calls off) offers none, so no call button shows.
     * Gemini needs the server to announce its terms too: one that does not ask for them never gets the voice.
     */
    fun usable(offer: VoiceCapabilities?, keys: List<VoiceKey>): List<String> {
        val relay = offer?.relay ?: return emptyList()
        return relay.providers.filter { provider ->
            provider in SUPPORTED && keys.any { it.provider == provider && it.working } &&
                (provider != LiveCallOptions.GOOGLE || relay.geminiTerms != null)
        }
    }

    /** Why a live call cannot start yet; saved keys not read yet are never taken as "no key". */
    enum class Blocker { Off, KeysUnread, Key }

    /**
     * What is missing for a call: null when one can start. [keys] is null while they are not read.
     * When Google is the only provider offered and a working Google key cannot be used because the
     * server does not announce Gemini's terms, no key would help: this server does not offer the call.
     * With another provider offered, a key for it is what is missing.
     */
    fun blocker(offer: VoiceCapabilities?, keys: List<VoiceKey>?): Blocker? {
        val offered = offer?.relay?.providers.orEmpty().filter { it in SUPPORTED }
        return when {
            offered.isEmpty() -> Blocker.Off
            keys == null -> Blocker.KeysUnread
            usable(offer, keys).isNotEmpty() -> null
            offered.all { it == LiveCallOptions.GOOGLE } && keys.any { it.working && it.provider == LiveCallOptions.GOOGLE } -> Blocker.Off
            else -> Blocker.Key
        }
    }

    /** Why a call with [provider] cannot start here: Gemini terms in a version this app cannot show. */
    fun refusal(provider: String, offer: VoiceCapabilities.Relay): LiveCallProblem? =
        LiveCallProblem.UpdateApp.takeIf { provider == LiveCallOptions.GOOGLE && !GeminiTerms.known(offer.geminiTerms) }

    /** The saved silence while the server still offers it; otherwise none, and the server's default applies. */
    fun silence(saved: String?, offer: VoiceCapabilities.Relay): Int? = saved?.toIntOrNull()?.takeIf(offer.silenceChoices::contains)

    /** What the options are read for: the provider's saved key and when it was saved or checked, so saving one again reads them again. */
    fun optionsLoad(provider: String, keys: List<VoiceKey>): VoiceKey? = keys.firstOrNull { it.provider == provider }

    fun provider(saved: String?, usable: List<String>): String? = saved?.takeIf(usable::contains) ?: usable.firstOrNull()

    fun saved(context: Context, userId: String?, key: String): String? =
        userId?.takeIf { it.isNotEmpty() }?.let { prefs(context).getString("live.$key.$it", null) }

    fun save(context: Context, userId: String?, key: String, value: String) {
        if (userId.isNullOrEmpty()) return
        prefs(context).edit().putString("live.$key.$userId", value).apply()
    }

    fun providerKey() = "provider"
    fun modelKey(provider: String) = "model.$provider"
    fun voiceKey(provider: String) = "voice.$provider"
    fun silenceKey() = "silence"

    private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
}
