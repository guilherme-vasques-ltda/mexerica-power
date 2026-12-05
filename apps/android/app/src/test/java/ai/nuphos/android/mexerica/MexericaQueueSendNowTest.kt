package ai.nuphos.android.mexerica

import androidx.compose.runtime.MutableState
import ai.nuphos.android.data.*
import ai.nuphos.android.model.*
import ai.nuphos.android.session.ChatSession
import ai.nuphos.android.session.RuntimeObservation
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.setMain
import kotlinx.coroutines.withTimeout
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test

/** "Send now" steers text alone, so it is offered only for a message whose whole content this app holds (MEP-162). */
@OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)
class MexericaQueueSendNowTest {
    @Before fun reset() { MexericaQueue.clearCache(); Dispatchers.setMain(Dispatchers.Unconfined) }
    @After fun clean() { MexericaQueue.clearCache(); Dispatchers.resetMain() }

    private fun item(id: String, text: String) = AgentChatApi.QueuedMessage(id, true, text)

    @Test fun onlyAShortTextQueuedHereOffersSendNow() {
        val queue = MexericaQueue("synthetic-token", "team", "chat", http = { _, _, _ -> "{}" })
        val cut = "x".repeat(MexericaQueue.QUEUED_TEXT_LIMIT)
        queue.noteQueued("short", attachments = false)
        queue.noteQueued("photo", attachments = true)
        queue.noteQueued("long", attachments = false)
        queue.noteQueued("fileOnly", attachments = false)
        assertTrue(queue.canSendNow(item("short", "Next")))
        assertFalse("with an attachment", queue.canSendNow(item("photo", "With a photo")))
        assertFalse("cut short by the queue", queue.canSendNow(item("long", cut)))
        assertFalse("from another device, or from before the app reopened", queue.canSendNow(item("elsewhere", "From another device")))
        assertFalse("no text to hand over", queue.canSendNow(item("fileOnly", "")))
        assertTrue(queue.canSendNow(item("short", "y".repeat(MexericaQueue.QUEUED_TEXT_LIMIT - 1))))
    }

    @Suppress("UNCHECKED_CAST")
    private fun state(session: ChatSession, name: String, value: Any?) {
        (ChatSession::class.java.getDeclaredField("$name\$delegate").also { it.isAccessible = true }.get(session) as MutableState<Any?>).value = value
    }

    // A send the server answers with 202 is noted with its message id, the id the queue lists it under.
    @Test fun aTextSendTheServerQueuesIsNoted() = runBlocking {
        val posts = mutableListOf<String>()
        val observation = """{"schemaVersion":2,"phase":"running","actions":{"send":false,"reply":false,"steer":false}}"""
        val detail = AgentConversationDetail(agentRuntime = "openab", isOwner = true, runtimeState = JsonValue.parse(observation))
        val chat = ChatSession("synthetic-token", "team", aiAllowed = { true }, readDetail = { _, _, _ -> detail }, readEvents = { request ->
            synchronized(posts) { posts += okio.Buffer().also { request.body!!.writeTo(it) }.readUtf8() }
            flow<SseEvent> { throw SseClient.Failure.Queued }
        })
        try {
            state(chat, "loaded", true); state(chat, "agentRuntime", "openab")
            state(chat, "runtimeObservation", RuntimeObservation(JsonValue.parse(observation)!!, RuntimeObservation.now()))
            chat.mexericaQueue.capabilities = MexericaQueueCapabilities(queueFirst = true)
            assertTrue(chat.send("Depois disso"))
            withTimeout(5_000) { while (chat.queuedSends == 0) delay(10) }
            val id = JsonValue.parse(posts.single())!!["messages"]!!.arrayValue!!.last()["id"]!!.stringValue!!
            assertTrue(chat.mexericaQueue.canSendNow(item(id, "Depois disso")))
            assertFalse(chat.mexericaQueue.canSendNow(item("elsewhere", "Depois disso")))
        } finally { chat.disposeForConsent() }
    }
}
