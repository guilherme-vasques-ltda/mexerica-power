package ai.nuphos.android.mexerica.berga.notices

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.data.OnboardingLanguage
import ai.nuphos.android.mexerica.clock.ClockPreference
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import java.net.URLEncoder
import java.util.Locale
import kotlinx.coroutines.CancellationException

internal typealias BergaNoticesSend = suspend (method: String, body: JsonValue?) -> String

/** Berga's notices for one person and team: what the server lists, and one change at a time. */
@Stable
internal class BergaNoticesModel(private val send: BergaNoticesSend) {
    constructor(token: String, teamId: String) : this({ method, body ->
        AgentChatApi.send(method, "teams/${URLEncoder.encode(teamId, "UTF-8")}/berga/brief", token, view(Locale.getDefault(), ClockPreference.uses24Hours), body)
    })

    enum class Failure { Save, RulesFull }

    /** Null until the server answers; an older one has no such route and the section stays hidden. */
    var notices by mutableStateOf<BergaNotices?>(null)
        private set
    var loadFailed by mutableStateOf(false)
        private set
    var saving by mutableStateOf(false)
        private set
    var failure by mutableStateOf<Failure?>(null)
        private set
    /** The rule the last answer made, until the person goes on or undoes it. */
    var created by mutableStateOf<LearnedRule?>(null)
        private set
    var agendaDraft by mutableStateOf<MeetingAgendaDraft?>(null)
        private set
    private var generation = 0

    /** A failed read keeps what is shown. */
    suspend fun refresh() {
        if (!saving) read()
    }

    private suspend fun read() {
        val mine = ++generation
        try {
            val next = BergaNotices.parse(JsonValue.parse(send("GET", null)))
            if (mine != generation) return
            notices = next
            loadFailed = false
        } catch (error: CancellationException) {
            throw error
        } catch (error: Exception) {
            if (mine != generation) return
            val missing = (error as? AgentChatApi.Conflict.Other)?.status in MISSING
            if (missing) notices = null
            loadFailed = !missing
        }
    }

    suspend fun dismiss(notice: BergaNotice) = change("dismissId", JsonValue.Str(notice.id), told(notice))

    /** Opening the summary restarts its pace; the server needs nothing from the other notices. */
    suspend fun opened(notice: BergaNotice) {
        if (notice.isSummary) change("openedId", JsonValue.Str(notice.id), told(notice))
    }

    suspend fun answer(notice: BergaNotice, answer: NoticeAnswer) {
        if (answer in notice.answers) change("answer", JsonValue.obj("id" to JsonValue.Str(notice.id), "answer" to JsonValue.Str(answer.raw)))
    }

    suspend fun undo(rule: LearnedRule) = change("undoRule", JsonValue.Str(rule.id))

    /** The summary every day, even unread, or back to its own pace. */
    suspend fun keepDaily(on: Boolean) = change("preferences", JsonValue.obj("keepDaily" to JsonValue.Bool(on)))

    suspend fun openAgenda(offer: MeetingAgendaOffer) = change("meetingAgenda", JsonValue.obj(
        "id" to JsonValue.Str(offer.id), "intent" to JsonValue.Str(if (offer.ready) "open" else "prepare"),
    ))

    suspend fun saveAgenda(draft: MeetingAgendaDraft, body: String) = change("meetingAgenda", JsonValue.obj(
        "id" to JsonValue.Str(draft.id), "intent" to JsonValue.Str("save"),
        "revision" to JsonValue.Number(draft.revision.toDouble()), "body" to JsonValue.Str(body),
    ))

    fun closeAgenda() { agendaDraft = null }

    private fun told(notice: BergaNotice): Pair<String, JsonValue>? =
        notices?.told(notice.id)?.let { ids -> "told" to JsonValue.Arr(ids.map { JsonValue.Str(it) }) }

    private suspend fun change(key: String, value: JsonValue, extra: Pair<String, JsonValue>? = null) {
        if (saving) return
        generation++
        saving = true
        failure = null
        created = null
        try {
            val response = JsonValue.parse(send("PUT", JsonValue.obj(*listOfNotNull(key to value, extra).toTypedArray())))
            val next = BergaNotices.parse(response)
            if (key == "meetingAgenda") {
                val draft = MeetingAgendaDraft.parse(response?.get("meetingAgendaDraft"))
                agendaDraft = draft.takeUnless { value["intent"]?.stringValue == "save" && draft.conflict == null }
            }
            notices = next
            created = next.created
        } catch (error: CancellationException) {
            throw error
        } catch (error: Exception) {
            val refused = error as? AgentChatApi.Conflict.Other
            when {
                // It already left, here or on another device: show what is there now.
                refused?.status == 404 -> {
                    read()
                    if (key == "meetingAgenda") failure = Failure.Save
                }
                refused?.code == "berga_rules_full" -> failure = Failure.RulesFull
                else -> failure = Failure.Save
            }
        } finally {
            saving = false
        }
    }

    companion object {
        private val MISSING = setOf(403, 404)

        /** The server writes the notices, so each request says the app's language and how it shows times. */
        fun view(locale: Locale, uses24Hours: Boolean) =
            listOf("lang" to OnboardingLanguage.code(locale), "clock" to if (uses24Hours) "24h" else "12h")
    }
}
