package ai.nuphos.android.mexerica.listchanges

import ai.nuphos.android.session.ChannelSession
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.delay
import kotlinx.coroutines.withTimeoutOrNull

/**
 * How long the lists wait before they are read again. While the server says what changes, a quiet
 * account is read only now and then; a change is read at once, and closely for a while after it.
 * Without that stream, or while something runs, the lists are read as often as ever.
 */
internal class ListChanges(
    private val now: () -> Long = { System.nanoTime() / 1_000_000 },
    private val changes: suspend (opened: () -> Unit, changed: (String) -> Unit) -> Boolean,
) {
    @Volatile private var connected = false
    @Volatile private var changedAt = now()
    private val wakes = Channel<Unit>(Channel.CONFLATED)

    /** Until cancelled, or the server has no such stream. */
    suspend fun follow() = ChannelSession.followChanges(down = { heard(up = false) }) {
        changes({ heard(up = true) }) { heard() }
    }

    private fun heard(up: Boolean = connected) {
        connected = up
        changedAt = now()
        wakes.trySend(Unit)
    }

    suspend fun pause(busy: () -> Boolean) {
        delay(QUICK_MS)
        // A change heard until here is read now: it is less than [WARM_MS] old.
        wakes.tryReceive()
        if (!connected || busy() || now() - changedAt < WARM_MS) return
        withTimeoutOrNull(SLOW_MS - QUICK_MS) { wakes.receive() }
    }

    companion object {
        const val QUICK_MS = 3_000L
        /** Under the 12 s a runtime's word counts as fresh. */
        const val SLOW_MS = 10_000L
        const val WARM_MS = 15_000L
    }
}
