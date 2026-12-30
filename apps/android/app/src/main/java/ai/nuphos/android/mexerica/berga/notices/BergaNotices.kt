package ai.nuphos.android.mexerica.berga.notices

import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.mexerica.berga.BergaContract
import java.time.Instant

/** What the person says about a notice: show it when it happens, keep it for the daily summary, or not at all. */
enum class NoticeAnswer(val raw: String) { Earlier("earlier"), Later("later"), Never("never") }

/** One private notice from Berga. */
data class BergaNotice(
    val id: String,
    val title: String,
    val detail: String,
    val sessionId: String?,
    val at: Instant?,
    val urgent: Boolean,
    /** The answers this notice takes; an older server sends none. */
    val answers: List<NoticeAnswer>,
    /** A summary that is, or is about to be, less than daily. */
    val offersDaily: Boolean,
    val meetingAgenda: MeetingAgendaOffer?,
) {
    val isSummary: Boolean get() = id.startsWith("digest.")
}

/** A rule born from two equal answers. */
data class LearnedRule(val id: String, val kind: Kind, val name: String?, val answer: NoticeAnswer, val silenced: Int) {
    enum class Kind(val raw: String) { Mail("mail"), Meeting("meeting"), PullUnblocked("git_recovered") }
}

/** How often the summary comes; [daily] is the person's choice of every day. */
data class SummaryPace(val daily: Boolean, val everyDays: Int)

/** `/teams/:teamId/berga/brief`, as Desktop's `parse-brief.ts` reads it. */
data class BergaNotices(
    val items: List<BergaNotice>,
    /** Kept for the daily summary. */
    val later: List<BergaNotice>,
    /** Null on a server that does not learn from answers. */
    val learned: List<LearnedRule>?,
    /** The rule the last answer completed. */
    val created: LearnedRule?,
    /** Null with the summary off, or on a server that cannot keep it daily. */
    val pace: SummaryPace?,
) {
    /** The kept notices the summary on screen told about, for a server that learns. */
    fun told(id: String): List<String>? = later.map { it.id }.takeIf { learned != null && id.startsWith("digest.") }

    companion object {
        fun parse(json: JsonValue?): BergaNotices {
            val items = checkNotNull(json?.get("items")?.arrayValue) { "Invalid brief" }
            val learned = json["learned"]?.arrayValue?.mapNotNull(::rule)
            val created = json["ruleCreated"]?.stringValue
            return BergaNotices(
                items = items.mapNotNull(::notice).sortedByDescending { it.urgent },
                later = json["later"]?.arrayValue.orEmpty().mapNotNull(::notice),
                learned = learned,
                created = learned?.firstOrNull { it.id == created },
                pace = pace(json),
            )
        }

        private fun pace(json: JsonValue): SummaryPace? {
            val preferences = json["preferences"]
            val daily = preferences?.get("keepDaily")?.boolValue ?: return null
            if (preferences["digest"]?.boolValue == false) return null
            return SummaryPace(daily, json["cadence"]?.get("everyDays")?.numberValue?.toInt() ?: 1)
        }

        private fun JsonValue.text(key: String): String? = this[key]?.stringValue?.takeIf { it.isNotBlank() }

        private fun notice(raw: JsonValue): BergaNotice? {
            val said = raw["answers"]?.arrayValue.orEmpty().mapNotNull { it.stringValue }
            return BergaNotice(
                id = raw.text("id") ?: return null,
                title = raw.text("title").orEmpty(),
                detail = raw.text("detail").orEmpty(),
                sessionId = raw.text("sessionId")?.takeIf(BergaContract::validId),
                at = raw.text("at")?.let { runCatching { Instant.parse(it) }.getOrNull() },
                urgent = raw["urgent"]?.boolValue == true,
                answers = NoticeAnswer.entries.filter { it.raw in said },
                offersDaily = raw["keepDaily"]?.boolValue == true,
                meetingAgenda = if (raw["kind"]?.stringValue == "meeting") MeetingAgendaOffer.parse(raw["meetingAgenda"]) else null,
            )
        }

        private fun rule(raw: JsonValue): LearnedRule? {
            val kind = LearnedRule.Kind.entries.firstOrNull { it.raw == raw["kind"]?.stringValue } ?: return null
            val answer = NoticeAnswer.entries.firstOrNull { it.raw == raw["answer"]?.stringValue } ?: return null
            return LearnedRule(raw.text("id") ?: return null, kind, raw.text("name"), answer,
                silenced = raw["silenced"]?.numberValue?.toInt()?.coerceAtLeast(0) ?: 0)
        }
    }
}
