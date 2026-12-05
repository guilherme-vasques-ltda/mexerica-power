package ai.nuphos.android.mexerica

import ai.nuphos.android.R
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.delay
import java.time.Instant

/**
 * Who and what one card decides for. Any change (another account, team, consent, proposal or question)
 * is another card, with nothing kept from the last one.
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
    /** ChannelScreen's check before an answer: the app still has the account, team and consent this card opened with. */
    fun current(token: String?, teamId: String?, consent: Long, aiAllowed: Boolean): Boolean =
        aiAllowed && token == this.token && teamId == this.teamId && consent == this.consent
}

/** Everything one card holds and does: read the proposal, decide it, follow a running change, check again. */
internal class ChatSettingsFlow(
    val identity: ChatSettingsIdentity,
    private val api: ChatSettingsApi,
    /** Asked at the moment of a decision, before anything is sent. */
    private val allowed: () -> Boolean,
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

    fun decidable(now: Instant = clock()): Boolean =
        busy == null && !checking && !stalled && proposal?.let { ChatSettingsContract.view(it, now).decidable } == true

    suspend fun open() {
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
                    else settle(R.string.mexerica_chat_settings_error_failed, R.string.mexerica_chat_settings_unknown)
                is ChatSettingsDecided.Refused -> ChatSettingsContract.errorText(decided.error).let { settle(it, it) }
                ChatSettingsDecided.Unknown -> settle(R.string.mexerica_chat_settings_error_failed, R.string.mexerica_chat_settings_unknown)
            }
        } finally {
            busy = null
        }
        follow()
    }

    /** Reads the proposal again after a stall or a failed read, and follows it if the change still runs. */
    suspend fun checkAgain() {
        if (busy != null || checking) return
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
     * After a decision the server did not confirm: what the proposal says now wins. A decided one shows only
     * its result; an open one, why the decision was not saved; an unread one keeps the card and the message.
     */
    private suspend fun settle(whenOpen: Int, whenUnread: Int) {
        val again = read()
        when {
            again == null -> { problem = whenUnread; stalled = true }
            again.status == ProposalStatus.Open -> { load = ChatSettingsLoad.Ready(again); problem = whenOpen }
            else -> { load = ChatSettingsLoad.Ready(again); problem = null }
        }
    }

    /** While the change runs, reads it every 3 s; after a failed read or a minute without an end, offers to check again. */
    private suspend fun follow() {
        var reads = 0
        while (proposal?.status == ProposalStatus.Executing && !stalled) {
            if (reads++ == FOLLOW_READS) { stalled = true; problem = R.string.mexerica_chat_settings_unknown; return }
            pause(3_000)
            val next = read() ?: run { stalled = true; problem = R.string.mexerica_chat_settings_unknown; return }
            load = ChatSettingsLoad.Ready(next)
        }
    }

    private suspend fun read(): SettingProposal? =
        (loadSettingProposal(api, identity.proposalId, identity.sessionId) as? ChatSettingsLoad.Ready)?.proposal

    companion object {
        const val FOLLOW_READS = 20
    }
}
