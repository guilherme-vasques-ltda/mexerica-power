package ai.nuphos.android.mexerica.transcription

import ai.nuphos.android.R
import ai.nuphos.android.data.BackendOrigin
import ai.nuphos.android.mexerica.voice.VoiceApi
import ai.nuphos.android.mexerica.voice.VoiceCapabilities

/** The transcription routes, sent through the voice client: same sign-in, limits and key screen. */
class TranscriptionApi(val keys: VoiceApi, private val origin: String) {
    constructor(token: String, origin: String = BackendOrigin.forToken(token)) :
        this(VoiceApi(token, origin = origin, routes = ROUTES, keyProviders = listOf(TranscriptionOffer.KEY_PROVIDER)), origin)

    companion object {
        const val ROUTES = "agent/mexerica-transcription"
    }

    /** A key goes only to an HTTPS server or to this device, as for voice keys; elsewhere it is not offered. */
    fun ownKey(offer: TranscriptionOffer): Boolean = offer.personalKey && VoiceCapabilities.originIsSafe(origin)

    /** A key saved earlier, where it can no longer be set here, is only shown to be removed: the server keeps those routes. */
    fun keyOnlyToRemove(offer: TranscriptionOffer?): Boolean = offer == null || !ownKey(offer)

    /** The month-is-used notice suggests only what this server lets the person do. */
    fun quotaNotice(offer: TranscriptionOffer): Int = when {
        ownKey(offer) && offer.overage -> R.string.mexerica_transcription_quota_exceeded_buy
        ownKey(offer) -> R.string.mexerica_transcription_quota_exceeded
        offer.overage -> R.string.mexerica_transcription_quota_exceeded_buy_only
        else -> R.string.mexerica_transcription_quota_exceeded_plain
    }

    /** Null on an older server (404 or `{}`) or on any failure: the section then stays hidden. */
    suspend fun offer(): TranscriptionOffer? = runCatching { keys.send("GET", "capabilities") }.getOrNull()?.let(TranscriptionOffer::parse)

    /** Null where there is no managed service (404 or `{}`); a failed or unreadable answer is a failure, shown with a retry. */
    suspend fun usage(): Result<TranscriptionUsage?> = runCatching {
        val body = try {
            keys.send("GET", "usage")
        } catch (refused: VoiceApi.Refused) {
            if (refused.status == 404) return@runCatching null else throw refused
        }
        TranscriptionUsage.read(body)
    }.onFailure { if (it is kotlinx.coroutines.CancellationException) throw it }
}
