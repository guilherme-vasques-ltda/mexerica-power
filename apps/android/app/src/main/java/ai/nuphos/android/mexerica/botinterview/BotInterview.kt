package ai.nuphos.android.mexerica.botinterview

import ai.nuphos.android.R
import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.ConversationActions
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.data.NuphosApi
import ai.nuphos.android.mexerica.approvaldefault.ApprovalDefault
import androidx.annotation.StringRes
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CancellationException
import java.util.UUID

data class InterviewCase(val title: String, val prompt: String, val watch: String)

enum class InterviewStatus(val wire: String) { Running("running"), Answered("answered"), Failed("failed"), Cancelled("cancelled") }

enum class InterviewFailure(val wire: String, @StringRes val text: Int) {
    Unsupported("unsupported", R.string.mexerica_bot_interview_failure_unsupported),
    Offline("offline", R.string.mexerica_bot_interview_failure_offline),
    SignIn("sign_in", R.string.mexerica_bot_interview_failure_sign_in),
    Timeout("timeout", R.string.mexerica_bot_interview_failure_timeout),
    NoAnswer("no_answer", R.string.mexerica_bot_interview_failure_no_answer),
}

enum class InterviewVerdict(val wire: String) { Passed("passed"), Improve("improve") }

data class Interview(
    val id: String,
    val case: InterviewCase,
    val status: InterviewStatus,
    val answer: String?,
    val failure: InterviewFailure?,
    val verdict: InterviewVerdict?,
    val note: String?,
    /** False once the Bot's instructions are no longer the ones that answered. */
    val current: Boolean,
)

/** [supported] is false when this Bot's AI has no session without tools. */
data class InterviewList(val supported: Boolean, val items: List<Interview>)

data class InterviewAdjustment(val instructions: String, val proposed: String)

object BotInterviewContract {
    const val TEXT_MAX = 4000

    /** Only `botInterview: 1` counts: an older server offers nothing. */
    fun offered(body: String): Boolean = JsonValue.parse(body)?.get("botInterview")?.numberValue == 1.0

    /** An answer this app cannot read is an error, never an empty list. */
    fun list(body: String): InterviewList {
        val json = JsonValue.parse(body)
        return InterviewList(json?.get("supported")?.boolValue == true, items(json).mapNotNull(::interview))
    }

    fun item(body: String): Interview = JsonValue.parse(body)?.get("item")?.let(::interview) ?: throw NuphosApi.Failure.InvalidResponse

    fun suggestions(body: String): List<InterviewCase> = items(JsonValue.parse(body)).mapNotNull(::case)

    fun adjustment(body: String): InterviewAdjustment {
        val json = JsonValue.parse(body)
        return InterviewAdjustment(
            json?.get("instructions")?.stringValue ?: throw NuphosApi.Failure.InvalidResponse,
            json["proposed"]?.stringValue ?: throw NuphosApi.Failure.InvalidResponse,
        )
    }

    private fun items(json: JsonValue?) = (json?.get("items") as? JsonValue.Arr ?: throw NuphosApi.Failure.InvalidResponse).value

    private fun case(json: JsonValue): InterviewCase? = InterviewCase(
        json["title"]?.stringValue ?: return null,
        json["prompt"]?.stringValue ?: return null,
        json["watch"]?.stringValue.orEmpty(),
    )

    private fun interview(json: JsonValue): Interview? = Interview(
        id = json["id"]?.stringValue ?: return null,
        case = case(json) ?: return null,
        status = InterviewStatus.entries.firstOrNull { it.wire == json["status"]?.stringValue } ?: return null,
        answer = json["answer"]?.stringValue,
        failure = InterviewFailure.entries.firstOrNull { it.wire == json["failure"]?.stringValue },
        verdict = InterviewVerdict.entries.firstOrNull { it.wire == json["verdict"]?.stringValue },
        note = json["note"]?.stringValue,
        current = json["current"]?.boolValue == true,
    )
}

/** The routes under `/interviews` of a Bot, for its owner only (MEP-1793). */
class BotInterviewApi(
    private val team: String,
    botId: String,
    private val http: suspend (method: String, path: String, query: List<Pair<String, String>>, body: JsonValue?, seconds: Long) -> String,
) {
    constructor(token: String, team: String, botId: String) :
        this(team, botId, { method, path, query, body, seconds -> AgentChatApi.send(method, path, token, query, body, timeoutSeconds = seconds) })

    private val root = "agent/conversations/${ConversationActions.segment(botId)}/interviews"

    private suspend fun post(path: String, vararg body: Pair<String, JsonValue>, seconds: Long = 20) =
        http("POST", root + path, emptyList(), JsonValue.obj(*body, "teamId" to JsonValue.Str(team)), seconds)

    suspend fun offered(): Boolean = BotInterviewContract.offered(http("GET", ApprovalDefault.CAPABILITIES_PATH, emptyList(), null, 20))

    suspend fun list(): InterviewList = BotInterviewContract.list(http("GET", root, listOf("teamId" to team), null, 20))

    suspend fun suggest(locale: String): List<InterviewCase> =
        BotInterviewContract.suggestions(post("/suggest", "locale" to JsonValue.Str(locale), seconds = WRITING_SECONDS))

    /** [id] names the request: sending it again never runs the case twice. */
    suspend fun start(id: String, case: InterviewCase): Interview = BotInterviewContract.item(post("",
        "id" to JsonValue.Str(id), "title" to JsonValue.Str(case.title), "prompt" to JsonValue.Str(case.prompt), "watch" to JsonValue.Str(case.watch)))

    suspend fun cancel(id: String): Interview = BotInterviewContract.item(post("/$id/cancel"))

    suspend fun pass(id: String): Interview = BotInterviewContract.item(post("/$id/review", "verdict" to JsonValue.Str(InterviewVerdict.Passed.wire)))

    suspend fun adjust(id: String, note: String): InterviewAdjustment =
        BotInterviewContract.adjustment(post("/$id/adjust", "note" to JsonValue.Str(note), seconds = WRITING_SECONDS))

    private companion object {
        /** The server gives the Bot's AI two minutes to write. */
        const val WRITING_SECONDS = 130L
    }
}

/** A Bot's interview on screen. [save] keeps new instructions as any other edit does. */
internal class BotInterviewModel(
    private val api: BotInterviewApi,
    private val newId: () -> String = { UUID.randomUUID().toString() },
    private val save: suspend (String) -> Unit,
) {
    sealed interface Page {
        data object Cases : Page
        data class Write(val draft: InterviewCase?) : Page
        data class Tried(val id: String) : Page
        data class Adjust(val id: String) : Page
    }

    enum class Work { Load, Suggest, Start, Cancel, Review, Adjust, Save }

    var offered by mutableStateOf(false)
        private set
    var list by mutableStateOf<InterviewList?>(null)
        private set
    var drafts by mutableStateOf<List<InterviewCase>>(emptyList())
        private set
    var page by mutableStateOf<Page>(Page.Cases)
        private set
    /** What the person is writing, by suggested case (null for their own) and by tried case: leaving a page keeps it. */
    private var texts by mutableStateOf<Map<InterviewCase?, InterviewCase>>(emptyMap())
    private var notes by mutableStateOf<Map<String, String>>(emptyMap())
    var proposal by mutableStateOf<InterviewAdjustment?>(null)
        private set
    var work by mutableStateOf<Work?>(null)
        private set
    /** What went wrong with the last thing asked. */
    var problem by mutableStateOf<Int?>(null)
        private set

    /** Only one case runs at a time. */
    val running: Boolean get() = list?.items?.any { it.status == InterviewStatus.Running } == true
    val shown: Interview?
        get() = when (val at = page) {
            is Page.Tried -> find(at.id)
            is Page.Adjust -> find(at.id)
            else -> null
        }

    fun text(draft: InterviewCase?): InterviewCase = texts[draft] ?: draft ?: InterviewCase("", "", "")

    fun write(draft: InterviewCase?, text: InterviewCase) {
        texts = texts + (draft to text)
    }

    fun note(item: Interview): String = notes[item.id] ?: item.note.orEmpty()

    fun writeNote(id: String, note: String) {
        notes = notes + (id to note)
    }

    private fun find(id: String) = list?.items?.firstOrNull { it.id == id }

    suspend fun askOffer() {
        offered = try {
            api.offered()
        } catch (e: CancellationException) { throw e } catch (_: Exception) { false }
    }

    suspend fun load() = doing(Work.Load, R.string.mexerica_bot_interview_load_failed) { list = api.list() }

    /** Reads a running case again, in silence: the next round asks anew. */
    suspend fun refresh() {
        try {
            list = api.list()
        } catch (e: CancellationException) { throw e } catch (_: Exception) { return }
    }

    fun go(to: Page) {
        if (work != null) return
        page = to
        proposal = null
        problem = null
    }

    fun back() = go((page as? Page.Adjust)?.let { Page.Tried(it.id) } ?: Page.Cases)

    suspend fun suggest(locale: String) = doing(Work.Suggest, R.string.mexerica_bot_interview_suggest_failed) {
        drafts = (api.suggest(locale) + drafts.filter { it in texts }).distinct()
    }

    suspend fun start(case: InterviewCase, draft: InterviewCase? = null) = doing(Work.Start, R.string.mexerica_bot_interview_start_failed) {
        val item = api.start(newId(), case)
        put(item)
        drafts = drafts.filterNot { it === draft }
        (page as? Page.Write)?.let { texts = texts - it.draft }
        proposal = null
        page = Page.Tried(item.id)
    }

    suspend fun cancel(id: String) = doing(Work.Cancel, R.string.mexerica_bot_interview_cancel_failed) { put(api.cancel(id)) }

    suspend fun pass(id: String) = doing(Work.Review, R.string.mexerica_bot_interview_review_failed) { put(api.pass(id)) }

    suspend fun adjust(id: String, note: String) {
        doing(Work.Adjust, R.string.mexerica_bot_interview_adjust_failed) { proposal = api.adjust(id, note) }
        refresh()
    }

    /** Saves the new text, then runs the same case with it. */
    suspend fun accept() {
        val item = shown ?: return
        val text = proposal?.proposed ?: return
        var saved = false
        doing(Work.Save, R.string.mexerica_bot_interview_save_failed) {
            save(text)
            saved = true
            notes = notes - item.id
        }
        if (saved) start(item.case)
    }

    private fun put(item: Interview) {
        val now = list ?: InterviewList(true, emptyList())
        list = now.copy(items = if (now.items.any { it.id == item.id }) now.items.map { if (it.id == item.id) item else it } else listOf(item) + now.items)
    }

    private suspend fun doing(what: Work, failure: Int, block: suspend () -> Unit) {
        if (work != null) return
        work = what
        problem = null
        try {
            block()
        } catch (e: CancellationException) { throw e } catch (e: Exception) {
            problem = (e as? AgentChatApi.Conflict.Other)?.let { refusal(it.code) } ?: failure
        } finally {
            work = null
        }
    }

    private fun refusal(code: String?): Int? = when (code) {
        "interview_running" -> R.string.mexerica_bot_interview_busy
        "interview_limit" -> R.string.mexerica_bot_interview_limit
        "secret_not_allowed" -> R.string.mexerica_bot_interview_made_up
        else -> InterviewFailure.entries.firstOrNull { "interview_${it.wire}" == code }?.text
    }
}
