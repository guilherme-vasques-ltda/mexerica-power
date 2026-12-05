package ai.nuphos.android.mexerica

import androidx.compose.runtime.MutableState
import ai.nuphos.android.data.*
import ai.nuphos.android.model.*
import ai.nuphos.android.session.ChatSession
import ai.nuphos.android.session.RuntimeObservation
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.awaitCancellation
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

/** Two sends from the same device while the first one's turn still runs (MEP-162). */
@OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)
class MexericaQueueFirstSendTest {
    private val posts = mutableListOf<String>()
    @Volatile private var running = 0

    @Suppress("UNCHECKED_CAST")
    private fun state(session: ChatSession, name: String, value: Any?) {
        (ChatSession::class.java.getDeclaredField("$name\$delegate").also { it.isAccessible = true }.get(session) as MutableState<Any?>).value = value
    }
    private fun field(session: ChatSession, name: String): Any? =
        ChatSession::class.java.getDeclaredField(name).also { it.isAccessible = true }.get(session)
    private fun send(session: ChatSession, text: String) =
        ChatSession::class.java.getDeclaredMethod("sendPrepared", ComposerSubmission::class.java, ChatPart::class.java)
            .also { it.isAccessible = true }.invoke(session, ComposerSubmission(text), null) as Boolean

    @Before fun reset() { MexericaQueue.clearCache(); Dispatchers.setMain(Dispatchers.Unconfined) }
    @After fun clean() { MexericaQueue.clearCache(); Dispatchers.resetMain() }

    // The first POST starts a turn that keeps streaming; a later POST is held in the server queue.
    private fun chat(queueFirst: Boolean): ChatSession {
        val observation = """{"schemaVersion":2,"phase":"running","actions":{"send":false,"reply":false,"steer":false}}"""
        val detail = AgentConversationDetail(agentRuntime = "openab", isOwner = true, runtimeState = JsonValue.parse(observation))
        val chat = ChatSession("synthetic-token", "team", aiAllowed = { true }, readDetail = { _, _, _ -> detail }, readEvents = { request ->
            synchronized(posts) { posts += okio.Buffer().also { request.body!!.writeTo(it) }.readUtf8() }
            if (posts.size == 1) flow {
                emit(SseEvent(data = """{"type":"phase","phase":"running"}"""))
                running += 1
                awaitCancellation()
            } else flow<SseEvent> { throw SseClient.Failure.Queued }
        })
        state(chat, "loaded", true); state(chat, "agentRuntime", "openab")
        state(chat, "runtimeObservation", RuntimeObservation(JsonValue.parse(observation)!!, RuntimeObservation.now()))
        if (queueFirst) chat.mexericaQueue.capabilities = MexericaQueueCapabilities(queueFirst = true)
        return chat
    }

    @Test fun aSecondSendWhileTheFirstTurnRunsGoesToTheServerQueue() = runBlocking {
        val chat = chat(queueFirst = true)
        try {
            assertTrue(send(chat, "primeira"))
            withTimeout(5_000) { while (running == 0) delay(10) }
            assertTrue("the first send was accepted and its turn runs", chat.isStreaming)
            assertTrue("a second send must not be blocked by the first one", chat.canSubmit)

            assertTrue(send(chat, "segunda"))
            withTimeout(5_000) { while (chat.queuedSends == 0) delay(10) }
            assertEquals(2, posts.size)
            assertTrue(posts[0].contains("primeira") && !posts[0].contains("segunda"))
            assertTrue(posts[1].contains("segunda"))
            assertEquals(1, chat.queuedSends)
            val users = chat.messages.filter { it.role == ChatMessage.Role.User }.map { (it.parts.single() as ChatPart.Text).text }
            assertEquals(listOf("primeira"), users)
            assertNull(field(chat, "pendingSubmission"))
            assertNull(chat.error)
            assertFalse(chat.runtimeRecoveryRequired)
        } finally { chat.disposeForConsent() }
    }

    // Without queue-first (an older server), the second send stays held as it is today.
    @Test fun withoutQueueFirstTheSecondSendWaitsAsUpstream() = runBlocking {
        val chat = chat(queueFirst = false)
        try {
            assertTrue(send(chat, "primeira"))
            withTimeout(5_000) { while (running == 0) delay(10) }
            assertFalse(chat.canSubmit)
            assertFalse(send(chat, "segunda"))
            assertEquals(1, posts.size)
        } finally { chat.disposeForConsent() }
    }
}
