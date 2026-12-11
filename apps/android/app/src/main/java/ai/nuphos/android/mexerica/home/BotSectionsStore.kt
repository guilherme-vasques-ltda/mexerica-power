package ai.nuphos.android.mexerica.home

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/** What the Bots page tells after a change: what happened, and how to take it back. */
sealed interface SectionsFeedback {
    data class Moved(val title: String, val sectionName: String?, val undo: SectionOp) : SectionsFeedback
    data class Deleted(val sectionName: String, val undo: SectionOp) : SectionsFeedback
    /** The save failed; the screen went back to what it was. */
    data object Failed : SectionsFeedback
    /** Another device kept changing them; the latest copy is shown. */
    data object Reloaded : SectionsFeedback
}

/**
 * One person's Sessions for one workspace, saved optimistically (MEP-413): the screen changes at once, each
 * change is saved in order against the last revision, a 409 re-applies the same change over the latest copy
 * once, and a failure rolls that change back. Nothing is kept on the device.
 */
class BotSectionsStore(private val source: MexericaHomeSource, private val scope: CoroutineScope) {
    private var confirmed by mutableStateOf<BotSectionsState?>(null)
    private var pending by mutableStateOf<List<SectionOp>>(emptyList())
    private val saves = Mutex()

    var feedback by mutableStateOf<SectionsFeedback?>(null)
    var loadFailed by mutableStateOf(false)
        private set

    val loaded: Boolean get() = confirmed != null
    /** The confirmed copy with every change still being saved on top. */
    val sections: List<BotSection> get() = pending.fold(confirmed?.sections.orEmpty()) { acc, op -> op.apply(acc) }

    suspend fun load() {
        try {
            confirmed = source.sections()
            loadFailed = false
        } catch (e: CancellationException) { throw e } catch (e: Exception) {
            loadFailed = confirmed == null
        }
    }

    fun change(op: SectionOp, feedback: SectionsFeedback? = null) {
        if (confirmed == null) return
        pending = pending + op
        this.feedback = feedback
        scope.launch { save(op) }
    }

    internal suspend fun save(op: SectionOp) = saves.withLock {
        try {
            val base = confirmed ?: return@withLock
            confirmed = try {
                source.saveSections(base.revision, op.apply(base.sections))
            } catch (e: SectionsChanged) {
                val latest = source.sections()
                try {
                    source.saveSections(latest.revision, op.apply(latest.sections))
                } catch (again: SectionsChanged) {
                    confirmed = source.sections()
                    feedback = SectionsFeedback.Reloaded
                    return@withLock
                }
            }
        } catch (e: CancellationException) { throw e } catch (e: Exception) {
            feedback = SectionsFeedback.Failed
        } finally {
            pending = pending.toMutableList().apply { remove(op) }
        }
    }
}
