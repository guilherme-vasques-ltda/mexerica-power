package ai.nuphos.android.mexerica.whatsapp

import ai.nuphos.android.data.JsonValue

/** What the server offers, read from `GET /mexerica-whatsapp/capabilities`; absent on a server without WhatsApp. */
data class WhatsappCapabilities(
    val riskNoticeVersion: Int,
    val pairing: List<String>,
    val wake: List<String>,
    val power: List<String>,
    val sendModes: List<String>,
    val intervalMin: Int,
    val intervalMax: Int,
    val retentionDays: List<Int>,
    val localDisconnect: Boolean,
    /** The inbox routes (`/contacts`) exist on this server. */
    val inbox: Boolean = false,
    /** The bridge and the message content live on the bot's own computer. */
    val host: Boolean = false,
)

data class WhatsappSettings(
    val wake: String,
    val intervalMinutes: Int,
    val power: String,
    val sendMode: String,
    val retentionDays: Int?,
    /** False only when the server says the owner picked none yet, so none is applied. */
    val retentionChosen: Boolean = true,
)

/** Why the bot's last WhatsApp turn did not run; only on a server that reports it. */
data class TurnRefusal(val reason: String, val at: String?)

/** The bot's number as the app sees it: never the full number, the session or a QR. */
data class WhatsappNumber(
    val state: String,
    val maskedNumber: String?,
    val pairedAt: String?,
    val settings: WhatsappSettings,
    val riskAccepted: Boolean,
    val turnRefusal: TurnRefusal?,
)

data class Transcription(val audio: Boolean, val video: Boolean, val contacts: String, val ready: Boolean, val pending: Boolean)

/** The rules the WhatsApp screen of a bot applies to the server's answers (MEP-174). */
object WhatsappContract {
    /** The risk notice this app has a translation for; a newer one asks for a newer app before pairing. */
    const val RISK_NOTICE_VERSION = 1

    /** How a disconnect ended when something kept on the bot's computer was not deleted. */
    const val CONTENT_LEFT = "content-left"
    val STATES = listOf("off", "pairing", "connected", "reconnecting", "needs-reconnect")
    val WAKE = listOf("on-demand", "each-message", "interval")
    val POWER = listOf("view", "reply-direct", "reply-groups")
    val SEND_MODES = listOf("ask", "auto")
    val REFUSALS = listOf(
        "bot_gone", "runtime_unpinned", "runtime_unavailable", "runtime_device",
        "runtime_not_claude", "runtime_transport", "runtime_signed_out", "runtime_outdated",
    )
    val TRANSCRIPTION_CONTACTS = listOf("marked", "all")
    private val INTERVALS = listOf(15, 30, 60, 180, 360, 720, 1440)
    private val PHONE = Regex("^\\d{8,15}$")

    fun disconnectResult(body: JsonValue?): String? =
        if (body?.get("contentLeft")?.boolValue == true) CONTENT_LEFT else body?.get("result")?.stringValue

    /** Null for anything but version 1 with code pairing: the screen then stays hidden, as on an older server. */
    fun parseCapabilities(body: JsonValue?): WhatsappCapabilities? {
        val json = body as? JsonValue.Obj ?: return null
        if (json["version"]?.numberValue != 1.0) return null
        val pairing = strings(json["pairing"])
        if ("code" !in pairing) return null
        val interval = json["intervalMinutes"]
        return WhatsappCapabilities(
            riskNoticeVersion = json["riskNoticeVersion"]?.numberValue?.toInt() ?: return null,
            pairing = pairing,
            wake = strings(json["wake"]).filter { it in WAKE },
            power = strings(json["power"]).filter { it in POWER },
            sendModes = strings(json["sendModes"]).filter { it in SEND_MODES },
            intervalMin = interval?.get("min")?.numberValue?.toInt() ?: 15,
            intervalMax = interval?.get("max")?.numberValue?.toInt() ?: 1440,
            retentionDays = json["inbox"]?.get("retentionDays")?.arrayValue.orEmpty().mapNotNull { it.numberValue?.toInt() },
            localDisconnect = json["disconnect"]?.get("local")?.boolValue == true,
            inbox = json["inbox"] is JsonValue.Obj,
            host = json["host"]?.boolValue == true,
        )
    }

    fun parseNumber(body: JsonValue?): WhatsappNumber? {
        val json = body as? JsonValue.Obj ?: return null
        val state = json["state"]?.stringValue ?: return null
        val settings = json["settings"]
        return WhatsappNumber(
            state = state,
            maskedNumber = json["maskedNumber"]?.stringValue,
            pairedAt = json["pairedAt"]?.stringValue,
            settings = WhatsappSettings(
                wake = settings?.get("wake")?.stringValue ?: "on-demand",
                intervalMinutes = settings?.get("intervalMinutes")?.numberValue?.toInt() ?: 60,
                power = settings?.get("power")?.stringValue ?: "view",
                sendMode = settings?.get("sendMode")?.stringValue ?: "ask",
                retentionDays = settings?.get("retentionDays")?.numberValue?.toInt(),
                retentionChosen = settings?.get("retentionChosen")?.boolValue != false,
            ),
            riskAccepted = json["riskAccepted"]?.boolValue == true,
            turnRefusal = json["turnRefusal"]?.let { refusal ->
                refusal["reason"]?.stringValue?.let { TurnRefusal(it, refusal["at"]?.stringValue) }
            },
        )
    }

    fun parseTranscription(body: JsonValue?): Transcription? {
        val json = body as? JsonValue.Obj ?: return null
        val settings = json["transcription"] as? JsonValue.Obj ?: return null
        return Transcription(
            audio = settings["audio"]?.boolValue == true,
            video = settings["video"]?.boolValue == true,
            contacts = settings["contacts"]?.stringValue?.takeIf { it in TRANSCRIPTION_CONTACTS } ?: "marked",
            ready = json["ready"]?.boolValue == true,
            pending = json["pending"]?.boolValue == true,
        )
    }

    /** `GET /agent/mexerica-transcription/capabilities`: `{}` on a server with it off or from before it. */
    fun transcriptionOffered(body: JsonValue?): Boolean =
        body?.get("transcription")?.get("version")?.numberValue == 1.0

    fun parseCode(body: JsonValue?): String? = body?.get("code")?.stringValue?.takeIf { it.isNotBlank() }

    /** Pairing can start only once the notice this app shows is the one the server asks for. */
    fun canShowNotice(capabilities: WhatsappCapabilities) = capabilities.riskNoticeVersion == RISK_NOTICE_VERSION

    fun linked(state: String) = state == "connected" || state == "reconnecting"

    /** Digits only, with the country code, as the server takes it. */
    fun phoneDigits(typed: String): String? = typed.filter(Char::isDigit).takeIf(PHONE::matches)

    /** Shown in groups of four, as WhatsApp shows it: "ABCD-EFGH". */
    fun formatCode(code: String) = code.filterNot { it == '-' || it.isWhitespace() }.chunked(4).joinToString("-")

    fun intervals(capabilities: WhatsappCapabilities, current: Int) =
        (INTERVALS.filter { it in capabilities.intervalMin..capabilities.intervalMax } + current).distinct().sorted()

    private fun strings(value: JsonValue?) = value?.arrayValue.orEmpty().mapNotNull { it.stringValue }
}
