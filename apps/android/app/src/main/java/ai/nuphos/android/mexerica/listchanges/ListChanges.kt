package ai.nuphos.android.mexerica.listchanges

import ai.nuphos.android.session.ChannelSession
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.withTimeoutOrNull

/**
 * How long the lists, and what an open chat shows beside its posts, wait before they are read again. While the server says what changes, a quiet
 * account is read only now and then; a change is read at once, and closely for a while after it.
 * Without that stream, or while something runs, the lists are read as often as ever.
 */
internal class ListChanges(
    private val now: () -> Long = { System.nanoTime() / 1_000_000 },
    private val changes: suspend (opened: () -> Unit, changed: (String) -> Unit) -> Boolean = { _, _ -> false },
) {
    @Volatile private var connected = false
    @Volatile private var changedAt = now()
    /** Counts what was heard: several reads may wait at once. */
    private val news = MutableStateFlow(0)

    /** Until cancelled, or the server has no such stream. */
    suspend fun follow() = ChannelSession.followChanges(down = { heard(up = false) }) {
        changes({ heard(up = true) }) { heard() }
    }

    /** Also called by a chat, which follows the stream itself. */
    fun heard(up: Boolean = connected) {
        connected = up
        changedAt = now()
        news.update { it + 1 }
    }

    suspend fun pause(quickMs: Long = QUICK_MS, slowMs: Long = SLOW_MS, busy: () -> Boolean) {
        delay(quickMs)
        // A change heard until here is read now: it is less than [WARM_MS] old.
        val known = news.value
        if (!connected || busy() || now() - changedAt < WARM_MS) return
        withTimeoutOrNull(slowMs - quickMs) { news.first { it != known } }
    }

    companion object {
        /** For what an agent is doing: read 12 s ago or more, it shows as reconnecting. */
        const val RUNTIME_MS = 8_000L
        const val QUICK_MS = 3_000L
        /** Under the 12 s a runtime's word counts as fresh. */
        const val SLOW_MS = 10_000L
        const val WARM_MS = 15_000L
    }
}
