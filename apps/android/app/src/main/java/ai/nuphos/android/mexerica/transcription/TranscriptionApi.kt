package ai.nuphos.android.mexerica.transcription

import ai.nuphos.android.mexerica.voice.VoiceApi

/** The transcription routes, sent through the voice client: same sign-in, limits and key screen. */
class TranscriptionApi(val keys: VoiceApi) {
    constructor(token: String) : this(VoiceApi(token, routes = ROUTES, keyProviders = listOf(TranscriptionOffer.KEY_PROVIDER)))

    companion object {
        const val ROUTES = "agent/mexerica-transcription"
    }

    /** Null on an older server (404 or `{}`) or on any failure: the section then stays hidden. */
    suspend fun offer(): TranscriptionOffer? = runCatching { keys.send("GET", "capabilities") }.getOrNull()?.let(TranscriptionOffer::parse)

    suspend fun usage(): TranscriptionUsage? = runCatching { keys.send("GET", "usage") }.getOrNull()?.let(TranscriptionUsage::parse)
}
