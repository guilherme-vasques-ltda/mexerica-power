package ai.nuphos.android.mexerica.actalone

import ai.nuphos.android.R
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.model.ChatPart
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle

/** What Berga and the Bots do without asking because it can be undone (MEP-1707), as the server names it. */
enum class AloneKind(val raw: String, val label: Int) {
    Note("note", R.string.mexerica_alone_notes),
    Person("person", R.string.mexerica_alone_people),
    BotFace("bot_face", R.string.mexerica_alone_bot_faces),
    Rename("rename", R.string.mexerica_alone_conversation_names),
    Task("task", R.string.mexerica_alone_my_tasks);

    companion object {
        fun from(raw: String?): AloneKind? = entries.firstOrNull { it.raw == raw }

        /** What a server from before My tasks lets the person choose. */
        val BeforeTasks: List<AloneKind> = entries - Task
    }
}

/** A value that was replaced, as the person saw it before and after. */
data class AloneChange(val field: String, val from: String, val to: String)

/** [kinds]: what this server lets the person choose, in the order shown. */
data class AloneSettings(val off: Boolean, val ask: Set<AloneKind>, val kinds: List<AloneKind> = AloneKind.BeforeTasks)

/** One action on the server's record, read from the result of the tool that did it. */
data class ActedItem(
    val id: String,
    val teamId: String,
    val kind: AloneKind,
    val title: String,
    val changes: List<AloneChange>,
    val created: Boolean = false,
)

/** One line of the changes list. [undoId] is null once undone. */
data class AloneEntry(
    val id: String,
    val at: java.time.Instant,
    val title: String,
    val kind: AloneKind?,
    val botId: String?,
    val botName: String?,
    val changes: List<AloneChange>,
    val undoId: String?,
)

data class AlonePage(val entries: List<AloneEntry>, val nextCursor: String?)

/** The wire shapes, parsed as Desktop's `act-alone/acted.ts` and `parse-history.ts` do. */
object ActAloneContract {
    private val TOOL = Regex("(?:^|__|: )(?:rename_conversation|mexerica_settings_propose)$")
    private val SAVED = Regex("(?:^|__|: )personal_(?:(person|note)_(create|update)|task_update)$")
    private val ID = Regex("^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$", RegexOption.IGNORE_CASE)
    private const val MAX_TEXT = 12_000

    /** Only a server that keeps these actions announces it; an older one shows no settings. */
    fun offered(capabilities: JsonValue?): Boolean = capabilities?.get("actAlone")?.numberValue == 1.0

    fun validId(value: String?): Boolean = value != null && ID.matches(value)

    private fun objectOf(value: JsonValue?): JsonValue? {
        val text = value?.stringValue ?: return value?.takeIf { it.objectValue != null }
        if (text.length >= MAX_TEXT) return null
        return runCatching { JsonValue.parse(text) }.getOrNull()?.takeIf { it.objectValue != null }
    }

    /** The tool's own payload, whether it arrived structured, as its one text block or bare. */
    internal fun payloadOf(output: JsonValue?): JsonValue? {
        val outer = objectOf(output)
        val block = objectOf(outer?.get("content")?.arrayValue?.singleOrNull())
        return objectOf(outer?.get("structuredContent"))
            ?: block?.takeIf { it["type"]?.stringValue == "text" }?.let { objectOf(it["text"]) }
            ?: outer
    }

    private fun short(value: JsonValue?): String? = value?.stringValue?.take(200)

    private fun changesOf(value: JsonValue?): List<AloneChange> = value?.arrayValue.orEmpty().take(10).mapNotNull { raw ->
        val row = objectOf(raw)
        AloneChange(
            short(row?.get("field"))?.takeIf { it.isNotEmpty() } ?: return@mapNotNull null,
            short(row?.get("from")) ?: return@mapNotNull null,
            short(row?.get("to")) ?: return@mapNotNull null,
        )
    }

    /** What a finished call did that can be undone; null for one that asked, failed or did nothing. */
    fun acted(part: ChatPart.Tool): ActedItem? {
        if (part.state != ChatPart.Tool.State.OutputAvailable) return null
        val saved = SAVED.find(part.toolName)
        if (saved == null && !TOOL.containsMatchIn(part.toolName)) return null
        val payload = payloadOf(part.output)
        val item = if (saved == null) null else objectOf(payload?.get("created")) ?: objectOf(payload?.get("updated")) ?: objectOf(payload?.get("edited")) ?: return null
        val acted = objectOf((item ?: payload)?.get("acted")) ?: return null
        val id = acted["id"]?.stringValue?.takeIf(::validId) ?: return null
        val teamId = acted["teamId"]?.stringValue?.takeIf { it.isNotEmpty() } ?: return null
        if (saved != null) {
            val title = item?.get("title")?.stringValue?.trim()?.takeIf { it.isNotEmpty() } ?: return null
            val kind = when (saved.groupValues[1]) {
                "person" -> AloneKind.Person
                "note" -> AloneKind.Note
                else -> AloneKind.Task
            }
            return ActedItem(id, teamId, kind, title.take(300), changesOf(item["changes"]), created = saved.groupValues[2] == "create")
        }
        val kind = AloneKind.from(acted["kind"]?.stringValue)?.takeIf { it == AloneKind.Rename || it == AloneKind.BotFace } ?: return null
        val changes = changesOf(acted["changes"]).ifEmpty { return null }
        return ActedItem(id, teamId, kind, short(acted["title"]).orEmpty(), changes)
    }

    fun settings(json: JsonValue?): AloneSettings {
        val off = json?.get("off")?.boolValue
        val ask = json?.get("ask")?.arrayValue
        check(off != null && ask != null) { "Invalid choices" }
        val kinds = json["kinds"]?.arrayValue?.map { it.stringValue }
        return AloneSettings(
            off,
            ask.mapNotNull { AloneKind.from(it.stringValue) }.toSet(),
            if (kinds == null) AloneKind.BeforeTasks else AloneKind.entries.filter { it.raw in kinds },
        )
    }

    fun page(json: JsonValue?): AlonePage {
        val rows = checkNotNull(json?.get("entries")?.arrayValue) { "Invalid history" }
        // An empty list never passes for "nothing happened" when the server could not read it.
        check(json["unavailable"]?.arrayValue.orEmpty().none { it.stringValue == CHANGE }) { "History unavailable" }
        return AlonePage(rows.mapNotNull(::entry), json["nextCursor"]?.stringValue?.takeIf { it.isNotEmpty() })
    }

    private fun entry(row: JsonValue): AloneEntry? {
        if (row["kind"]?.stringValue != CHANGE) return null
        return AloneEntry(
            id = row["id"]?.stringValue?.takeIf { it.isNotEmpty() } ?: return null,
            at = runCatching { java.time.Instant.parse(row["at"]?.stringValue) }.getOrNull() ?: return null,
            title = row["title"]?.stringValue.orEmpty(),
            kind = AloneKind.from(row["subject"]?.stringValue),
            botId = row["botId"]?.stringValue,
            botName = row["botName"]?.stringValue?.takeIf { it.isNotBlank() },
            changes = changesOf(row["changes"]),
            undoId = row["undoId"]?.stringValue?.takeIf(::validId),
        )
    }

    const val CHANGE = "change"
}

/** A task's date as the server keeps it (`2026-12-28 09:00`), said as a date; anything else stays. */
internal fun dueText(value: String): String {
    val day = runCatching { LocalDate.parse(value.substringBefore(' ')) }.getOrNull() ?: return value
    val time = value.substringAfter(' ', "")
    return listOf(DateTimeFormatter.ofLocalizedDate(FormatStyle.MEDIUM).format(day), time).filter { it.isNotEmpty() }.joinToString(", ")
}
