package ai.nuphos.android.mexerica

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.session.ServerQueueStore
import androidx.compose.foundation.layout.Column
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performTouchInput
import androidx.test.ext.junit.runners.AndroidJUnit4
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

/** The strip itself: a real long-press drag over two rows reaches the server once (MEP-162). */
@RunWith(AndroidJUnit4::class)
class MexericaQueueDragDeviceTest {
    @get:Rule val compose = createComposeRule()

    @Test fun aDragAcrossTwoRowsSendsOneReorder() {
        val posts = mutableListOf<String?>()
        var served = listOf("a", "b", "c")
        val mexerica = MexericaQueue("synthetic-token", "team", "chat", http = { method, _, body ->
            if (method == "POST") { posts += body?.compact; served = listOf("b", "c", "a") }
            """{"ok":true,"ids":["b","c","a"]}"""
        })
        mexerica.capabilities = MexericaQueueCapabilities(queueReorder = true)
        val queue = ServerQueueStore(current = { true }, writable = { true }, canSteer = { false },
            read = { AgentChatApi.Queue(served.map { AgentChatApi.QueuedMessage(it, true, "message $it") }) },
            remove = { error("not used") }, steer = { error("not used") })
        runBlocking { queue.refresh() }
        compose.setContent { Column { MexericaQueuedMessages(queue, mexerica, writable = true, canSteer = false, onRecall = { false }) } }

        compose.onNodeWithTag("server-queued:a").performTouchInput {
            down(topCenter + androidx.compose.ui.geometry.Offset(0f, 12f))
            advanceEventTime(viewConfiguration.longPressTimeoutMillis + 100)
            repeat(40) { moveBy(androidx.compose.ui.geometry.Offset(0f, height / 8f)); advanceEventTime(16) }
            up()
        }
        compose.waitUntil(5_000) { posts.isNotEmpty() && queue.items.map { it.id } == listOf("b", "c", "a") }
        compose.waitForIdle()
        assertEquals(listOf("""{"ids":["b","c","a"]}"""), posts)
    }
}
