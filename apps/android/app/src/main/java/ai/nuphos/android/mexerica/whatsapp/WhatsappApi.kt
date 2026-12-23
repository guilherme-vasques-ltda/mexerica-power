package ai.nuphos.android.mexerica.whatsapp

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.data.NuphosApi
import kotlinx.coroutines.CancellationException

/**
 * The routes of a bot's WhatsApp under `/mexerica-whatsapp`, with the app's sign-in session. Nothing here logs:
 * the answers carry the masked number and the pairing code.
 */
class WhatsappApi(
    private val http: suspend (method: String, path: String, query: List<Pair<String, String>>, body: JsonValue?) -> String,
) {
    constructor(token: String) : this({ method, path, query, body -> AgentChatApi.send(method, path, token, query, body) })

    private suspend fun json(method: String, path: String, body: JsonValue? = null, query: List<Pair<String, String>> = emptyList()) =
        http(method, path, query, body).let { if (it.isBlank()) JsonValue.Null else JsonValue.parse(it) }

    /** Null on a server without WhatsApp (404), with it off, or refusing this session: the screen stays hidden. */
    suspend fun capabilities(): WhatsappCapabilities? = try {
        WhatsappContract.parseCapabilities(json("GET", "$ROOT/capabilities"))
    } catch (e: CancellationException) { throw e } catch (e: AgentChatApi.Conflict.Other) {
        if (e.status == 404 || e.status == 403) null else throw e
    }

    suspend fun number(teamId: String, botId: String): WhatsappNumber = parsed(json("GET", bot(teamId, botId)))

    suspend fun acceptRisk(teamId: String, botId: String, version: Int): WhatsappNumber =
        parsed(json("POST", "${bot(teamId, botId)}/risk", JsonValue.obj("version" to JsonValue.Number(version.toDouble()))))

    suspend fun settings(teamId: String, botId: String, change: Pair<String, JsonValue>): WhatsappNumber =
        parsed(json("PATCH", "${bot(teamId, botId)}/settings", JsonValue.obj(change)))

    suspend fun startPairing(teamId: String, botId: String): WhatsappNumber = parsed(json("POST", "${bot(teamId, botId)}/pair"))

    suspend fun pairingCode(teamId: String, botId: String, phone: String): String =
        WhatsappContract.parseCode(json("POST", "${bot(teamId, botId)}/pair/code", JsonValue.obj("phone" to JsonValue.Str(phone))))
            ?: throw NuphosApi.Failure.InvalidResponse

    /** Without the bridge, a server that allows it turns the number off on its side only (`forgotten`). */
    suspend fun disconnect(teamId: String, botId: String, local: Boolean): String? =
        WhatsappContract.disconnectResult(json("DELETE", bot(teamId, botId), query = if (local) listOf("local" to "true") else emptyList()))

    /** Whether the server announces transcription; any refusal or other shape is no. */
    suspend fun transcriptionOffered(): Boolean = try {
        WhatsappContract.transcriptionOffered(json("GET", "agent/mexerica-transcription/capabilities"))
    } catch (e: CancellationException) { throw e } catch (e: AgentChatApi.Conflict.Other) {
        if (e.status == 404 || e.status == 403) false else throw e
    }

    /** Null on a server without transcription (404): the two switches stay hidden. */
    suspend fun transcription(teamId: String, botId: String): Transcription? = try {
        WhatsappContract.parseTranscription(json("GET", "${bot(teamId, botId)}/transcription"))
    } catch (e: CancellationException) { throw e } catch (e: AgentChatApi.Conflict.Other) {
        if (e.status == 404) null else throw e
    }

    suspend fun setTranscription(teamId: String, botId: String, change: Pair<String, JsonValue>): Transcription =
        WhatsappContract.parseTranscription(json("PUT", "${bot(teamId, botId)}/transcription", JsonValue.obj(change)))
            ?: throw NuphosApi.Failure.InvalidResponse

    private fun parsed(body: JsonValue?) = WhatsappContract.parseNumber(body) ?: throw NuphosApi.Failure.InvalidResponse

    /** Null on a server without the inbox routes (404): the list stays hidden. */
    suspend fun contacts(teamId: String, botId: String, cursor: String?): WhatsappContactPage? = try {
        WhatsappContactsContract.parsePage(json("GET", "${bot(teamId, botId)}/contacts", query = listOfNotNull(cursor?.let { "cursor" to it })))
            ?: throw NuphosApi.Failure.InvalidResponse
    } catch (e: CancellationException) { throw e } catch (e: AgentChatApi.Conflict.Other) {
        if (e.status == 404) null else throw e
    }

    suspend fun markContact(teamId: String, botId: String, contactId: String, marked: Boolean): WhatsappContact =
        WhatsappContactsContract.parseContact(json("PATCH", "${bot(teamId, botId)}/contacts/${segment(contactId)}",
            JsonValue.obj("marked" to JsonValue.Bool(marked)))) ?: throw NuphosApi.Failure.InvalidResponse

    private fun bot(teamId: String, botId: String) = "$ROOT/${segment(teamId)}/bots/${segment(botId)}"

    private fun segment(value: String): String {
        require(value.isNotEmpty() && '/' !in value)
        return value
    }

    companion object {
        const val ROOT = "mexerica-whatsapp"
    }
}
