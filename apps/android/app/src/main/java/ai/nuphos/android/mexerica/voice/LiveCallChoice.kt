package ai.nuphos.android.mexerica.voice

import android.content.Context

/** The live call provider, model and voice a person picked, kept on this phone per account. */
object LiveCallChoice {
    private const val PREFS = "mexerica_voice"

    /** The providers this app can list live models and voices for. */
    val SUPPORTED = listOf(LiveCallOptions.OPENAI, LiveCallOptions.GOOGLE)

    /**
     * Providers a call can use now: offered for live calls by the server, placed by this app and
     * with a working key. A provider the server offers but this app cannot call is never shown.
     */
    fun usable(offer: VoiceCapabilities?, keys: List<VoiceKey>): List<String> {
        if (offer == null || "realtime" !in offer.call) return emptyList()
        return offer.realtime.filter { provider -> provider in SUPPORTED && keys.any { it.provider == provider && it.working } }
    }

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

    private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
}
