package ai.nuphos.android.mexerica

import ai.nuphos.android.data.AgentChatApi
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue

/** One drag of a queued message: the order shown while it moves, and the one reorder it asks for when it ends. */
@Stable
internal class MexericaQueueDrag {
    var order by mutableStateOf<List<String>?>(null)
    var draggingId by mutableStateOf<String?>(null)
        private set
    var offset by mutableFloatStateOf(0f)
        private set

    fun start(id: String, items: List<AgentChatApi.QueuedMessage>) {
        draggingId = id
        offset = 0f
        order = MexericaQueue.arranged(items, order).map { it.id }
    }

    /** Moves the dragged message past a neighbour once it covers half of that neighbour's height. */
    fun drag(dy: Float, heights: Map<String, Float>) {
        val id = draggingId ?: return
        offset += dy
        val ids = order ?: return
        val at = ids.indexOf(id)
        val next = ids.getOrNull(at + 1)?.let { heights[it] }
        val previous = ids.getOrNull(at - 1)?.let { heights[it] }
        if (next != null && offset > next / 2) { order = MexericaQueue.moved(ids, at, at + 1); offset -= next }
        else if (previous != null && offset < -previous / 2) { order = MexericaQueue.moved(ids, at, at - 1); offset += previous }
    }

    /** The order to send, or null when the drag left it as the server has it. */
    fun end(serverOrder: List<String>): List<String>? {
        draggingId = null
        offset = 0f
        val ids = order
        if (ids == null || ids == serverOrder) { order = null; return null }
        return ids
    }

    fun cancel() {
        draggingId = null
        offset = 0f
        order = null
    }
}
