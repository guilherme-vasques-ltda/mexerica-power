package ai.nuphos.android.mexerica

import ai.nuphos.android.R
import ai.nuphos.android.data.JsonValue
import java.time.Instant
import java.time.OffsetDateTime
import java.time.format.DateTimeParseException

/** Where a proposal stands, as the server names it. */
enum class ProposalStatus(val wire: String) {
    Open("open"), Executing("executing"), Done("done"), Failed("failed"), Refused("refused"), Expired("expired");

    companion object {
        fun of(wire: String?): ProposalStatus? = entries.firstOrNull { it.wire == wire }
    }
}

/** A settings change a Bot proposed, every value written by the server, never by the Bot. */
data class SettingProposal(
    val id: String,
    val sessionId: String,
    val setting: String,
    val label: String,
    val target: String,
    val before: String,
    val after: String,
    val status: ProposalStatus,
    val expiresAt: Instant,
)

/** Why a decision was not saved, from the server's code. */
enum class ChatSettingsDecisionError { NotAllowed, NotFound, Decided, Busy, NotOpen, Changed, Expired, Failed }

/** What the card shows for a proposal at a moment: its state, its line and whether it can be decided. */
data class ChatSettingsView(val status: ProposalStatus, val decidable: Boolean, val outcome: Int?)

/** The rules Desktop's `chat-settings/contract.ts` applies, for the Android settings card (MEP-141). */
object ChatSettingsContract {
    /** The first card version this app draws: the server shows before and after and runs the change. */
    const val VERSION = 1

    private val ID = Regex("^[0-9a-f]{24}$")

    /** What `/mexerica-settings/capabilities` announces; anything else is no card. */
    fun parseCapabilities(body: JsonValue?): Int {
        val version = body?.get("chatSettings")?.numberValue ?: return 0
        return if (version > 0 && version == Math.floor(version) && version <= Int.MAX_VALUE) version.toInt() else 0
    }

    fun ready(version: Int?): Boolean = (version ?: 0) >= VERSION

    /**
     * The proposal a question asks to draw, read as the server writes it: a `preference` question whose
     * `mexericaSettings` holds only `proposalId`. Anything else is the plain question.
     */
    fun parseCard(category: String?, card: JsonValue?): String? {
        if (category != "preference") return null
        val fields = card?.objectValue ?: return null
        if (fields.keys != setOf("proposalId")) return null
        return fields["proposalId"]?.stringValue?.takeIf(ID::matches)
    }

    /** A proposal as `GET /mexerica-settings/proposals/:id` answers it; any other shape throws. */
    fun parseProposal(body: JsonValue?): SettingProposal {
        fun text(key: String, max: Int): String {
            val value = body?.get(key)?.stringValue
            if (value == null || value.length > max) throw InvalidProposal(key)
            return value
        }
        val id = text("id", 24)
        if (!ID.matches(id)) throw InvalidProposal("id")
        val expires = text("expiresAt", 40)
        return SettingProposal(
            id = id,
            sessionId = text("sessionId", 200),
            setting = text("setting", 100),
            label = text("label", 200),
            target = text("target", 200),
            before = text("before", 8000),
            after = text("after", 8000),
            status = ProposalStatus.of(body?.get("status")?.stringValue) ?: throw InvalidProposal("status"),
            expiresAt = instant(expires) ?: throw InvalidProposal("expiresAt"),
        )
    }

    class InvalidProposal(field: String) : IllegalArgumentException("Invalid settings proposal: $field")

    /** A deadline the app can show: one a date cannot hold (beyond year 9999, before 1970) is no proposal. */
    private fun instant(value: String): Instant? = try {
        Instant.parse(value)
    } catch (_: DateTimeParseException) {
        try { OffsetDateTime.parse(value).toInstant() } catch (_: DateTimeParseException) { null }
    }?.takeIf { !it.isBefore(Instant.EPOCH) && it.isBefore(LATEST) }

    private val LATEST = java.time.LocalDate.of(10000, 1, 1).atStartOfDay(java.time.ZoneOffset.UTC).toInstant()

    /** An open proposal past its deadline is expired, whatever the server last said. */
    fun view(proposal: SettingProposal, now: Instant): ChatSettingsView {
        val status = if (proposal.status == ProposalStatus.Open && !proposal.expiresAt.isAfter(now)) ProposalStatus.Expired else proposal.status
        return ChatSettingsView(status, status == ProposalStatus.Open, outcome(status))
    }

    private fun outcome(status: ProposalStatus): Int? = when (status) {
        ProposalStatus.Open -> null
        ProposalStatus.Executing -> R.string.mexerica_chat_settings_executing
        ProposalStatus.Done -> R.string.mexerica_chat_settings_done
        ProposalStatus.Failed -> R.string.mexerica_chat_settings_failed
        ProposalStatus.Refused -> R.string.mexerica_chat_settings_refused
        ProposalStatus.Expired -> R.string.mexerica_chat_settings_expired
    }

    fun decisionError(code: String?, status: Int?): ChatSettingsDecisionError = when (code) {
        "session_required", "chat_settings_not_member" -> ChatSettingsDecisionError.NotAllowed
        "not_found" -> ChatSettingsDecisionError.NotFound
        "chat_settings_decided" -> ChatSettingsDecisionError.Decided
        "chat_settings_busy" -> ChatSettingsDecisionError.Busy
        "chat_settings_not_open" -> ChatSettingsDecisionError.NotOpen
        "chat_settings_changed" -> ChatSettingsDecisionError.Changed
        "chat_settings_expired" -> ChatSettingsDecisionError.Expired
        else -> when (status) {
            403 -> ChatSettingsDecisionError.NotAllowed
            404 -> ChatSettingsDecisionError.NotFound
            410 -> ChatSettingsDecisionError.Expired
            else -> ChatSettingsDecisionError.Failed
        }
    }

    fun errorText(error: ChatSettingsDecisionError): Int = when (error) {
        ChatSettingsDecisionError.NotAllowed -> R.string.mexerica_chat_settings_error_not_allowed
        ChatSettingsDecisionError.NotFound -> R.string.mexerica_chat_settings_error_not_found
        ChatSettingsDecisionError.Decided -> R.string.mexerica_chat_settings_error_decided
        ChatSettingsDecisionError.Busy -> R.string.mexerica_chat_settings_error_busy
        ChatSettingsDecisionError.NotOpen -> R.string.mexerica_chat_settings_error_not_open
        ChatSettingsDecisionError.Changed -> R.string.mexerica_chat_settings_error_changed
        ChatSettingsDecisionError.Expired -> R.string.mexerica_chat_settings_expired
        ChatSettingsDecisionError.Failed -> R.string.mexerica_chat_settings_error_failed
    }

    /** The item's name in the app's language; a setting this app does not know keeps the server's label. */
    fun settingLabel(setting: String): Int? = when (setting) {
        "bot.name" -> R.string.mexerica_chat_settings_bot_name
        "bot.avatar" -> R.string.mexerica_chat_settings_bot_avatar
        "bot.model_config" -> R.string.mexerica_chat_settings_bot_model_config
        else -> null
    }

    /**
     * What the chat shows while a Bot uses a settings tool: never the raw name, whatever prefix the runtime gives it
     * (`mcp__<server>__<tool>`, `<server>: <tool>`, `select:` with this one tool).
     */
    fun toolLabel(toolName: String): Int? = when (
        ToolLabels.items(toolName.trim()).singleOrNull()?.substringAfterLast("__")?.substringAfterLast(": ")?.trim()?.lowercase()
    ) {
        "mexerica_settings_read" -> R.string.mexerica_chat_settings_tool_read
        "mexerica_settings_propose" -> R.string.mexerica_chat_settings_tool_propose
        else -> null
    }

    /** Fields of a settings tool's result written for the agent alone: what to do next and prose about a setting. */
    private val AGENT_ONLY = setOf("next", "about", "where", "unavailable", "instruction", "instructions", "hint")

    /**
     * A tool's result as its details show it. For the two settings tools, without the fields meant for the agent alone
     * ([AGENT_ONLY]), also inside the JSON text of an MCP result; the setting's values stay. Any other tool's result is its own data.
     */
    fun shownOutput(toolName: String, output: JsonValue?): JsonValue? = if (output == null || toolLabel(toolName) == null) output else forPerson(output)

    private fun forPerson(value: JsonValue): JsonValue = when (value) {
        is JsonValue.Obj -> JsonValue.Obj(value.value.filterKeys { it !in AGENT_ONLY }.mapValues { forPerson(it.value) })
        is JsonValue.Arr -> JsonValue.Arr(value.value.map(::forPerson))
        is JsonValue.Str -> value.value.trim().takeIf { it.startsWith("{") || it.startsWith("[") }?.let(JsonValue::parse)
            ?.takeIf { it is JsonValue.Obj || it is JsonValue.Arr }?.let(::forPerson) ?: value
        else -> value
    }
}
