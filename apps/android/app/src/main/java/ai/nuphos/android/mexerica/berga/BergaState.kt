package ai.nuphos.android.mexerica.berga

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.mexerica.home.MexericaHome
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay

/**
 * Berga on the Bots list for one person and team: whether the server offers it, what waits on the
 * person, and opening the conversation or answering a proposal. A new team or account makes a new
 * one, so an answer from before the switch never lands on what is shown.
 */
@Stable
class BergaState(private val source: BergaSource?, private val locale: () -> String = { java.util.Locale.getDefault().toLanguageTag() }) {
    sealed interface Failure {
        data object NeedsComputer : Failure
        data object Change : Failure
        data object NoSlot : Failure
        data class Open(val message: String?) : Failure
        data class Answer(val message: String?) : Failure
    }

    enum class Notice { HandoffApproved, BotCreated }

    var enabled by mutableStateOf(false)
        private set
    var waiting by mutableStateOf(BergaWaiting.None)
        private set
    var lastReadFailed by mutableStateOf(false)
        private set
    var needsComputer by mutableStateOf(false)
        private set
    var opening by mutableStateOf(false)
        private set
    /** The proposal being answered, so its buttons wait. */
    var answering by mutableStateOf<String?>(null)
        private set
    var requestsOpen by mutableStateOf(false)
    var changing by mutableStateOf(false)
        private set
    private var generation = 0L
    /** A new specialist asks a confirmation first, as on Desktop. */
    var confirming by mutableStateOf<BergaProposal?>(null)
    var failure by mutableStateOf<Failure?>(null)
    var notice by mutableStateOf<Notice?>(null)

    /** Asks whether the server offers Berga until it does, then reads what waits; a failed read keeps what is shown. */
    suspend fun refresh() {
        if (changing) return
        readWaiting()
    }

    suspend fun loadMore() {
        if (changing || !enabled) return
        readWaiting(waiting.nextCursor ?: return)
    }

    private suspend fun readWaiting(cursor: String? = null) {
        val api = source ?: return
        val read = ++generation
        try {
            if (!enabled) {
                val supported = api.supported()
                if (read != generation) return
                lastReadFailed = false
                enabled = supported
                if (!enabled) return
            }
            val next = api.waiting(cursor)
            if (read != generation) return
            waiting = if (cursor == null) next else waiting.appending(next)
            lastReadFailed = false
        } catch (e: CancellationException) {
            throw e
        } catch (e: AgentChatApi.Conflict.Other) {
            if (read != generation) return
            if (e.status == 404 || e.status == 403) {
                enabled = false
                waiting = BergaWaiting.None
                lastReadFailed = false
            } else {
                waiting = waiting.copy(requests = emptyList())
                lastReadFailed = true
            }
        } catch (_: Exception) {
            if (read != generation) return
            waiting = waiting.copy(requests = emptyList())
            lastReadFailed = true
        }
        if (!waiting.hasContent) requestsOpen = false
    }

    suspend fun change(request: BergaRequest, action: BergaAction) {
        val api = source ?: return
        if (!enabled || changing || request !in waiting.requests || !request.allows(action)) return
        generation++
        changing = true
        try {
            try {
                if (!api.change(request, action)) failure = Failure.NoSlot
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                failure = Failure.Change
            }
            readWaiting()
        } finally {
            changing = false
        }
    }

    /** The conversation's id, or null with [failure] set; a 409 says no computer can run Berga yet. */
    suspend fun open(): String? {
        val api = source ?: return null
        if (opening) return null
        opening = true
        try {
            val sessionId = api.openChat(locale())
            needsComputer = false
            return sessionId
        } catch (e: CancellationException) {
            throw e
        } catch (e: AgentChatApi.Conflict.Other) {
            if (e.status == BergaContract.NEEDS_COMPUTER_STATUS) {
                needsComputer = true
                failure = Failure.NeedsComputer
            } else failure = Failure.Open(e.message)
        } catch (e: Exception) {
            failure = Failure.Open(e.message)
        } finally {
            opening = false
        }
        return null
    }

    suspend fun answer(proposal: BergaProposal, accept: Boolean) {
        val api = source ?: return
        if (answering != null) return
        answering = proposal.id
        confirming = null
        try {
            api.answer(proposal.id, accept)
            waiting = waiting.copy(proposals = waiting.proposals.filter { it.id != proposal.id })
            if (accept) notice = if (proposal.handoff) Notice.HandoffApproved else Notice.BotCreated
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            failure = Failure.Answer(e.message)
        } finally {
            answering = null
        }
        refresh()
    }
}

/** The Bots list's Berga, read while the list is on screen and the app is in front, every 30 seconds as Desktop's tower. */
@Composable
fun rememberBerga(home: MexericaHome?, active: Boolean): BergaState {
    val token = home?.token.orEmpty()
    val teamId = home?.teamId
    val state = remember(token, teamId) {
        BergaState(teamId?.takeIf { token.isNotEmpty() }?.let { BergaApi(token, it) })
    }
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    LaunchedEffect(state, active, lifecycle) {
        if (!active) return@LaunchedEffect
        lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
            while (true) {
                state.refresh()
                delay(POLL_MS)
            }
        }
    }
    return state
}

private const val POLL_MS = 30_000L
