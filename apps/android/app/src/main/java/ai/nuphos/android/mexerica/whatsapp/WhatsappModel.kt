package ai.nuphos.android.mexerica.whatsapp

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CancellationException

/**
 * What a bot's WhatsApp screen keeps (MEP-174), the Android side of Desktop's. Nothing shows until the server answers
 * `/mexerica-whatsapp/capabilities`; an older server, or one with WhatsApp off, leaves the bot's details as they were.
 */
internal class WhatsappModel(private val api: WhatsappApi, private val teamId: String, private val botId: String) {
    var capabilities by mutableStateOf<WhatsappCapabilities?>(null)
        private set
    var number by mutableStateOf<WhatsappNumber?>(null)
        private set
    /** Null hides the two switches: a server without transcription, or one that did not answer. */
    var transcription by mutableStateOf<Transcription?>(null)
        private set
    /** The code to type on the phone; kept only on screen, never saved or logged. */
    var code by mutableStateOf<String?>(null)
        private set
    var busy by mutableStateOf(false)
        private set
    var problem by mutableStateOf<WhatsappProblem?>(null)
    /** How the last disconnect ended, when the phone may still list the device. */
    var disconnected by mutableStateOf<String?>(null)
        private set
    val contacts = WhatsappContacts(api, teamId, botId)

    val offered: Boolean get() = capabilities != null

    /** Reads the offer first; the number and transcription only when there is one. */
    suspend fun load() {
        val offer = try { api.capabilities() } catch (e: CancellationException) { throw e } catch (_: Exception) { null }
        capabilities = offer
        if (offer == null) return
        refresh()
        transcription = try {
            if (api.transcriptionOffered()) api.transcription(teamId, botId) else null
        } catch (e: CancellationException) { throw e } catch (_: Exception) { null }
    }

    /** The number again; while pairing, the code is dropped once the phone is linked or the window closed. */
    suspend fun refresh() {
        val read = try { api.number(teamId, botId) } catch (e: CancellationException) { throw e } catch (_: Exception) { return }
        number = read
        if (read.state != "pairing") code = null
    }

    suspend fun acceptRisk() = act {
        number = api.acceptRisk(teamId, botId, WhatsappContract.RISK_NOTICE_VERSION)
    }

    /** Opens the pairing window when none is open, then asks the code for [phone] (digits with the country code). */
    suspend fun pair(phone: String) = act {
        if (number?.state != "pairing") number = api.startPairing(teamId, botId)
        code = WhatsappContract.formatCode(api.pairingCode(teamId, botId, phone))
    }

    suspend fun cancelPairing() = act {
        code = null
        api.disconnect(teamId, botId, local = false)
        number = api.number(teamId, botId)
    }

    suspend fun change(name: String, value: JsonValue) = act { number = api.settings(teamId, botId, name to value) }

    suspend fun transcribe(name: String, value: JsonValue) = act { transcription = api.setTranscription(teamId, botId, name to value) }

    /** Ends the link; without the bridge, the server allowing it turns the number off on its side only. */
    suspend fun disconnect() = act {
        code = null
        disconnected = try {
            api.disconnect(teamId, botId, local = false)
        } catch (e: AgentChatApi.Conflict.Other) {
            if (e.code != "whatsapp_unavailable" || capabilities?.localDisconnect != true) throw e
            api.disconnect(teamId, botId, local = true)
        }
        number = api.number(teamId, botId)
    }

    private suspend fun act(block: suspend () -> Unit) {
        if (busy) return
        busy = true
        problem = null
        try {
            block()
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            problem = WhatsappProblem.of((e as? AgentChatApi.Conflict.Other)?.code)
        } finally {
            busy = false
        }
    }
}

/** Why an action failed, as the server's code names it; each one has its own text. */
enum class WhatsappProblem {
    Unavailable, Failed, AlreadyLinked, Expired, NoticeRequired, Other;

    companion object {
        fun of(code: String?) = when (code) {
            "whatsapp_unavailable" -> Unavailable
            "whatsapp_failed" -> Failed
            "already_linked" -> AlreadyLinked
            "pairing_expired", "not_pairing" -> Expired
            "risk_notice_required", "risk_notice_outdated" -> NoticeRequired
            else -> Other
        }
    }
}
