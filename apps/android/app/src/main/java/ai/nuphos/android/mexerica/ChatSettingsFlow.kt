package ai.nuphos.android.mexerica

import ai.nuphos.android.R
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.time.Instant

/**
 * Who and what one card decides for: [teamId] is the team the question came from, as its screen knows it.
 * Any change (another account, team, consent, proposal or question) is another card, with nothing kept from the last one.
 */
internal data class ChatSettingsIdentity(
    val token: String,
    val teamId: String?,
    val consent: Long,
    val proposalId: String,
    val questionId: String,
    val sessionId: String,
    val requestId: String,
) {
    /**
     * ChannelScreen's check before an answer: the team selected now is the question's own team, and the app still has
     * the account and consent this card opened with. No team on either side never matches.
     */
    fun current(token: String?, selectedTeamId: String?, consent: Long, aiAllowed: Boolean): Boolean =
        aiAllowed && token == this.token && this.teamId != null && selectedTeamId == this.teamId && consent == this.consent
}

/** Everything one card holds and does: read the proposal, decide it, follow a running change, check again. */
internal class ChatSettingsFlow(
    val identity: ChatSettingsIdentity,
    private val api: ChatSettingsApi,
    /** Asked at the moment of a decision, before anything is sent. */
    private val allowed: () -> Boolean,
    /**
     * Whether the screen still shows the question's own team, account and sign-in. Asked before every read and every
     * decision, and before the proposal is shown: outside it, the card reads nothing and shows no target.
     */
    private val inContext: () -> Boolean,
    private val clock: () -> Instant = Instant::now,
    private val pause: suspend (Long) -> Unit = { delay(it) },
) {
    var load by mutableStateOf<ChatSettingsLoad>(ChatSettingsLoad.Loading)
        private set
    /** The decision being sent: true to authorize, false to keep. */
    var busy by mutableStateOf<Boolean?>(null)
        private set
    var checking by mutableStateOf(false)
        private set
    var problem by mutableStateOf<Int?>(null)
        private set
    /** The result is not known yet: the card offers to check again instead of waiting forever. */
    var stalled by mutableStateOf(false)
        private set

    val proposal: SettingProposal? get() = (load as? ChatSettingsLoad.Ready)?.proposal

    private val running = mutableSetOf<Job>()
    var closed = false
        private set

    /** Runs a step of this card in [scope], until [close]. */
    @Synchronized fun start(scope: CoroutineScope, step: suspend ChatSettingsFlow.() -> Unit): Job? {
        if (closed) return null
        val job = scope.launch { step() }
        running += job
        job.invokeOnCompletion { synchronized(this) { running -= job } }
        return job
    }

    /** The card was left or became another: what it still runs stops, and it sends nothing more. */
    @Synchronized fun close() {
        closed = true
        running.toList().forEach { it.cancel() }
        running.clear()
    }

    /** Whether the proposal may be shown now: an open card in its own team, account and sign-in. */
    fun shown(): Boolean = !closed && inContext()

    /** The question as the card heads with it, only while [shown]: outside its team the card shows none of its text. */
    fun heading(question: String): String? = question.takeIf { shown() }

    fun decidable(now: Instant = clock()): Boolean =
        shown() && busy == null && !checking && !stalled && proposal?.let { ChatSettingsContract.view(it, now).decidable } == true

    suspend fun open() {
        if (!shown()) return
        if (load == ChatSettingsLoad.Loading) load = loadSettingProposal(api, identity.proposalId, identity.sessionId)
        follow()
    }

    suspend fun decide(approve: Boolean) {
        if (!decidable() || !allowed()) return
        busy = approve
        problem = null
        try {
            when (val decided = api.decide(identity.proposalId, approve, identity.sessionId, identity.requestId)) {
                is ChatSettingsDecided.Saved ->
                    if (decided.proposal.id == identity.proposalId && decided.proposal.sessionId == identity.sessionId) load = ChatSettingsLoad.Ready(decided.proposal)
                    else unconfirmed()
                is ChatSettingsDecided.Refused -> refused(ChatSettingsContract.errorText(decided.error))
                ChatSettingsDecided.Unknown -> unconfirmed()
            }
        } finally {
            busy = null
        }
        follow()
    }

    /** Reads the proposal again after a stall or a failed read, and follows it if the change still runs. */
    suspend fun checkAgain() {
        if (!shown() || busy != null || checking) return
        checking = true
        try {
            val again = read()
            if (again == null) { stalled = true; problem = R.string.mexerica_chat_settings_unknown; return }
            stalled = false
            problem = null
            load = ChatSettingsLoad.Ready(again)
        } finally {
            checking = false
        }
        follow()
    }

    /**
     * The server refused the decision: the reason stays, whatever the proposal says now, unless it reads done.
     * An unread proposal keeps the card, the reason and a way to check again.
     */
    private suspend fun refused(reason: Int) {
        val again = read()
        if (again == null) stalled = true else load = ChatSettingsLoad.Ready(again)
        problem = if (again?.status == ProposalStatus.Done) null else reason
    }

    /**
     * No answer told what happened (offline, a timeout, a 202): the proposal read again tells. Decided, it shows
     * only its result; still open or unread, nothing is known, so nothing is sent again until it is checked.
     */
    private suspend fun unconfirmed() {
        val again = read()
        again?.let { load = ChatSettingsLoad.Ready(it) }
        if (again == null || again.status == ProposalStatus.Open) {
            problem = R.string.mexerica_chat_settings_unknown
            stalled = true
        } else problem = null
    }

    /** While the change runs, reads it every 3 s; after a failed read or a minute without an end, offers to check again. */
    private suspend fun follow() {
        var reads = 0
        while (proposal?.status == ProposalStatus.Executing && !stalled && shown()) {
            if (reads++ == FOLLOW_READS) { stalled = true; problem = R.string.mexerica_chat_settings_unknown; return }
            pause(3_000)
            if (!shown()) return
            val next = read() ?: run { stalled = true; problem = R.string.mexerica_chat_settings_unknown; return }
            load = ChatSettingsLoad.Ready(next)
        }
    }

    private suspend fun read(): SettingProposal? = if (!shown()) null else
        (loadSettingProposal(api, identity.proposalId, identity.sessionId) as? ChatSettingsLoad.Ready)?.proposal

    companion object {
        const val FOLLOW_READS = 20
    }
}
