package ai.nuphos.android.mexerica

import ai.nuphos.android.data.AgentChatApi
import kotlinx.coroutines.test.runTest
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test

/** One long-press drag of a queued message, as the strip drives it (MEP-162). */
class MexericaQueueDragTest {
    private val posts = mutableListOf<String?>()
    private val items = listOf("a", "b", "c").map { AgentChatApi.QueuedMessage(it, true, it) }
    private val heights = mapOf("a" to 40f, "b" to 40f, "c" to 40f)
    private val queue = MexericaQueue("synthetic-token", "team", "chat", http = { method, path, body ->
        if (method == "POST") posts += body?.compact
        if (path.endsWith("capabilities")) """{"queueReorder":true}""" else """{"ok":true,"ids":["b","c","a"]}"""
    })

    @Before fun reset() = MexericaQueue.clearCache()
    @After fun clean() = MexericaQueue.clearCache()

    // A gesture that carries the first message past two rows sends one order, once, at the end.
    @Test fun aDragAcrossTwoRowsSendsOneReorder() = runTest {
        queue.ensureCapabilities()
        val drag = MexericaQueueDrag()
        drag.start("a", items)
        repeat(20) { drag.drag(5f, heights) }
        assertEquals(listOf("b", "c", "a"), drag.order)
        assertEquals("a", drag.draggingId)
        assertTrue(posts.isEmpty())
        val ids = drag.end(items.map { it.id })
        assertNull(drag.draggingId)
        drag.order = queue.reorder(ids!!)
        assertEquals(listOf("""{"ids":["b","c","a"]}"""), posts)
        assertEquals(listOf("b", "c", "a"), drag.order)
    }

    @Test fun aDragBackToWhereItStartedSendsNothing() {
        val drag = MexericaQueueDrag()
        drag.start("a", items)
        repeat(10) { drag.drag(5f, heights) }
        repeat(10) { drag.drag(-5f, heights) }
        assertNull(drag.end(items.map { it.id }))
        assertNull(drag.order)
    }

    @Test fun aCancelledDragPutsTheOrderBack() {
        val drag = MexericaQueueDrag()
        drag.start("a", items)
        repeat(20) { drag.drag(5f, heights) }
        drag.cancel()
        assertNull(drag.order)
        assertNull(drag.draggingId)
    }
}
