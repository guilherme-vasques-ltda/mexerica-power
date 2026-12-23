package ai.nuphos.android.mexerica.actalone

import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import java.time.Instant
import java.time.temporal.ChronoUnit
import kotlinx.coroutines.CancellationException

/** One action's undo, shared by the chat line and the changes list. */
@Stable
class UndoModel(private val id: String, private val kind: AloneKind, private val source: ActAloneSource) {
    enum class Phase { Loading, Done, Busy, Undone, Changed, Failed, Gone }
    enum class Asking { Offered, Busy, Saved, Failed }

    var phase by mutableStateOf(Phase.Loading)
        private set
    /** Set once the person undoes it here: the moment to ask first about that kind. */
    var asking by mutableStateOf<Asking?>(null)
        private set

    /** The server's list already says it can be undone, so there is nothing to read. */
    fun offer() {
        if (phase == Phase.Loading) phase = Phase.Done
    }

    /** Reads whether it can still be undone; without an answer the line stands without a button. */
    suspend fun load() {
        if (phase != Phase.Loading) return
        val read = attempt { source.state(id) } ?: return
        if (phase == Phase.Loading) phase = read.phase()
    }

    /** True when it was undone, so the caller reads again what changed. */
    suspend fun undo(): Boolean {
        if (phase != Phase.Done && phase != Phase.Failed) return false
        phase = Phase.Busy
        try {
            phase = attempt { source.undo(id) }?.phase() ?: Phase.Failed
        } finally {
            if (phase == Phase.Busy) phase = Phase.Failed
        }
        if (phase != Phase.Undone) return false
        asking = Asking.Offered
        return true
    }

    suspend fun askFirst() {
        if (asking != Asking.Offered && asking != Asking.Failed) return
        asking = Asking.Busy
        try {
            asking = if (attempt { source.askFirst(kind, true) } != null) Asking.Saved else Asking.Failed
        } finally {
            if (asking == Asking.Busy) asking = Asking.Failed
        }
    }

    private fun ActionState.phase() = when (this) {
        ActionState.Done -> Phase.Done
        ActionState.Undone -> Phase.Undone
        ActionState.Changed -> Phase.Changed
        ActionState.Gone -> Phase.Gone
    }

    companion object {
        private const val KEPT = 200
        private val kept = object : LinkedHashMap<List<String>, UndoModel>(16, 0.75f, true) {
            override fun removeEldestEntry(eldest: MutableMap.MutableEntry<List<String>, UndoModel>) = size > KEPT
        }

        /** The same action keeps one state while the app runs, whichever list shows it; per account and team. */
        fun shared(token: String, teamId: String, id: String, kind: AloneKind, known: Boolean = false): UndoModel =
            kept.getOrPut(listOf(token, teamId, id)) { UndoModel(id, kind, ActAloneApi(token, teamId)) }.also { if (known) it.offer() }
    }
}

/** The person's choices: everything off, or asking first by kind. Changes only once the server confirms. */
@Stable
class AloneSettingsModel(private val source: ActAloneSource) {
    var offered by mutableStateOf(false)
        private set
    var settings by mutableStateOf<AloneSettings?>(null)
        private set
    var loadFailed by mutableStateOf(false)
        private set
    var saving by mutableStateOf(false)
        private set
    var saveFailed by mutableStateOf(false)
        private set

    suspend fun load() {
        if (!offered) offered = attempt { source.offered() } == true
        if (!offered) return
        loadFailed = false
        val read = attempt { source.settings() }
        if (read != null) settings = read else loadFailed = settings == null
    }

    suspend fun turnOff(off: Boolean) = save { source.turnOff(off) }

    suspend fun askFirst(kind: AloneKind, ask: Boolean) = save { source.askFirst(kind, ask) }

    private suspend fun save(change: suspend () -> AloneSettings) {
        if (saving) return
        saving = true
        saveFailed = false
        try {
            val saved = attempt(change)
            if (saved != null) settings = saved else saveFailed = true
        } finally {
            saving = false
        }
    }
}

/** What was changed in the last 30 days, newest first. */
@Stable
class AloneChangesModel(private val source: ActAloneSource, private val now: () -> Instant = Instant::now) {
    var entries by mutableStateOf<List<AloneEntry>?>(null)
        private set
    var loading by mutableStateOf(false)
        private set
    var failed by mutableStateOf(false)
        private set
    private var since: Instant? = null
    private var cursor: String? = null
    val hasMore: Boolean get() = entries != null && cursor != null

    suspend fun load() {
        if (loading) return
        loading = true
        failed = false
        try {
            val from = since ?: now().minus(DAYS, ChronoUnit.DAYS).truncatedTo(ChronoUnit.MILLIS).also { since = it }
            val page = attempt { source.changes(from, cursor) }
            if (page == null) failed = true
            else {
                entries = (entries.orEmpty() + page.entries).distinctBy { it.id }
                cursor = page.nextCursor
            }
        } finally {
            loading = false
        }
    }

    private companion object {
        const val DAYS = 30L
    }
}

private suspend fun <T : Any> attempt(call: suspend () -> T): T? = try {
    call()
} catch (e: CancellationException) {
    throw e
} catch (_: Exception) {
    null
}
