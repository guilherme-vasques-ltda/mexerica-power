package ai.nuphos.android.mexerica.home

import ai.nuphos.android.data.JsonValue
import java.time.Instant

/** What the server announces on /mexerica-home/capabilities (MEP-413). A missing key means the feature is off. */
data class MexericaHomeCapabilities(val botSections: Boolean = false, val automationCalendar: Boolean = false) {
    companion object {
        /** An older server (404, network error): the plain Bots list, no Sessions, no Agenda. */
        val None = MexericaHomeCapabilities()
    }
}

/** One person's Session: a named folder of Bots rows, in on-screen order. */
data class BotSection(val id: String, val name: String, val collapsed: Boolean, val sessionIds: List<String>)

data class BotSectionsState(val sections: List<BotSection>, val revision: Long)

/** A scheduled automation as the Agenda reads it. */
data class CalendarAutomation(
    val id: String,
    val name: String,
    val enabled: Boolean,
    val canManage: Boolean,
    val targetSessionId: String?,
    val scheduleDescription: String?,
    val cronExpression: String?,
    val timeZone: String?,
    val source: String? = null,
)

enum class RunState { Upcoming, Past, Missed, Failed }

data class CalendarRun(val automationId: String, val at: Instant, val state: RunState)

data class AutomationRuns(val truncated: Boolean, val automations: List<CalendarAutomation>, val runs: List<CalendarRun>)

/** The wire shapes of /teams/:teamId/mexerica-home, parsed strictly enough that a bad row is skipped, never guessed. */
object MexericaHomeContract {
    const val SECTIONS_CHANGED = "bot_sections_changed"
    const val MAX_NAME = 40
    const val MAX_SECTIONS = 50
    const val MAX_BOTS = 500
    const val MAX_SESSION_ID = 64
    private val sectionId = Regex("^[A-Za-z0-9_-]{1,64}$")

    /** A Bots row id as the server keeps it; Sessions only filter rows the app already has, never load one. */
    fun validSessionId(id: String): Boolean = id.isNotEmpty() && id.length <= MAX_SESSION_ID

    fun parseCapabilities(json: JsonValue?): MexericaHomeCapabilities {
        fun on(key: String) = (json?.get(key)?.numberValue ?: 0.0) >= 1.0 || json?.get(key)?.boolValue == true
        return MexericaHomeCapabilities(botSections = on("botSections"), automationCalendar = on("automationCalendar"))
    }

    fun parseSections(json: JsonValue?): BotSectionsState? {
        val rows = json?.get("sections")?.arrayValue ?: return null
        val revision = json["revision"]?.numberValue?.toLong() ?: return null
        val sections = rows.mapNotNull { row ->
            val id = row["id"]?.stringValue?.takeIf(sectionId::matches) ?: return@mapNotNull null
            val name = row["name"]?.stringValue?.trim()?.takeIf { it.isNotEmpty() } ?: return@mapNotNull null
            BotSection(id, name, row["collapsed"]?.boolValue == true,
                row["sessionIds"]?.arrayValue.orEmpty().mapNotNull { it.stringValue?.takeIf(::validSessionId) }.distinct())
        }
        return BotSectionsState(sections, revision)
    }

    fun encodeSections(expectedRevision: Long, sections: List<BotSection>): JsonValue = JsonValue.obj(
        "expectedRevision" to JsonValue.Number(expectedRevision.toDouble()),
        "sections" to JsonValue.Arr(sections.map { section ->
            JsonValue.obj(
                "id" to JsonValue.Str(section.id),
                "name" to JsonValue.Str(section.name.trim()),
                "collapsed" to JsonValue.Bool(section.collapsed),
                "sessionIds" to JsonValue.Arr(section.sessionIds.filter(::validSessionId).take(MAX_BOTS).map { JsonValue.Str(it) }),
            )
        }),
    )

    fun parseRuns(json: JsonValue?): AutomationRuns {
        val automations = json?.get("automations")?.arrayValue.orEmpty().mapNotNull { row ->
            val id = row["id"]?.stringValue ?: return@mapNotNull null
            CalendarAutomation(
                id = id,
                name = row["name"]?.stringValue.orEmpty(),
                enabled = row["enabled"]?.boolValue == true,
                canManage = row["canManage"]?.boolValue == true,
                targetSessionId = row["targetSessionId"]?.stringValue,
                scheduleDescription = row["scheduleDescription"]?.stringValue,
                cronExpression = row["cronExpression"]?.stringValue,
                timeZone = row["timeZone"]?.stringValue,
                source = row["source"]?.stringValue,
            )
        }
        val runs = json?.get("runs")?.arrayValue.orEmpty().mapNotNull { row ->
            val id = row["automationId"]?.stringValue ?: return@mapNotNull null
            val at = row["at"]?.stringValue?.let { runCatching { Instant.parse(it) }.getOrNull() } ?: return@mapNotNull null
            val state = when (row["state"]?.stringValue) {
                "upcoming" -> RunState.Upcoming
                "past" -> RunState.Past
                "missed" -> RunState.Missed
                "failed" -> RunState.Failed
                else -> return@mapNotNull null
            }
            CalendarRun(id, at, state)
        }.sortedBy { it.at }
        return AutomationRuns(json?.get("truncated")?.boolValue == true, automations, runs)
    }
}
