package ai.nuphos.android.mexerica

import androidx.compose.runtime.MutableState
import ai.nuphos.android.R
import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.session.ChatSession
import ai.nuphos.android.session.RuntimeObservation
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test

@OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)
class MexericaQueueTest {
    private val calls = mutableListOf<Triple<String, String, String?>>()
    private var now = 0L

    private fun queue(answer: (String, String) -> String) = MexericaQueue("synthetic-token", "team", "chat",
        http = { method, path, body -> calls += Triple(method, path, body?.compact); answer(method, path) }, clock = { now })

    private fun server(capabilities: String, answer: () -> String) = queue { _, path -> if (path.endsWith("capabilities")) capabilities else answer() }

    @Before fun reset() { MexericaQueue.clearCache(); Dispatchers.setMain(Dispatchers.Unconfined) }
    @After fun clean() { MexericaQueue.clearCache(); Dispatchers.resetMain() }

    // Contract: an older server says nothing about the queue; the app keeps today's behaviour.
    @Test fun missingOrStrangeCapabilitiesAreAllOff() {
        for (body in listOf(null, "", "not json", "[]", "null", "{}", """{"queueFirst":"yes"}""", """{"queuePause":true}""", """{"queueEdit":true}""", """{"error":{"code":"not_found"}}""")) {
            assertEquals(body, MexericaQueueCapabilities.OFF, MexericaQueueCapabilities.decode(body))
            assertFalse(MexericaQueueCapabilities.decode(body).any)
        }
    }

    @Test fun announcedCapabilitiesAreRead() {
        assertEquals(MexericaQueueCapabilities(true, true),
            MexericaQueueCapabilities.decode("""{"queueFirst":true,"queueReorder":true,"queueEdit":true}"""))
        assertEquals(MexericaQueueCapabilities(queueReorder = true), MexericaQueueCapabilities.decode("""{"queueReorder":true}"""))
    }

    @Test fun a404FromAnOlderServerIsAllOffAndCached() = runTest {
        val old = queue { _, _ -> throw AgentChatApi.conflict(404, """{"error":{"code":"not_found","message":"Not found"}}""") }
        old.ensureCapabilities(); old.ensureCapabilities()
        assertEquals(MexericaQueueCapabilities.OFF, old.capabilities)
        assertEquals(1, calls.count { it.second.endsWith("capabilities") })
    }

    @Test fun aNetworkErrorIsAllOffAndAskedAgainLater() = runTest {
        var fail = true
        val q = queue { _, _ -> if (fail) throw java.io.IOException("offline") else """{"queueFirst":true}""" }
        q.ensureCapabilities()
        assertEquals(MexericaQueueCapabilities.OFF, q.capabilities)
        fail = false
        q.ensureCapabilities()
        assertTrue(q.queueFirst)
    }

    @Test fun capabilitiesAreKeptForFiveMinutes() = runTest {
        val q = server("""{"queueFirst":true}""") { "{}" }
        q.ensureCapabilities(); now += MexericaQueue.TTL_MILLIS - 1; q.ensureCapabilities()
        assertEquals(1, calls.count { it.second.endsWith("capabilities") })
        now += 1; q.ensureCapabilities()
        assertEquals(2, calls.count { it.second.endsWith("capabilities") })
    }

    @Test fun readIsTheUpstreamQueueRead() = runTest {
        val q = server("{}") { """{"messages":[{"id":"a","mine":true,"text":"one"}],"paused":true}""" }
        assertEquals(AgentChatApi.Queue(listOf(AgentChatApi.QueuedMessage("a", true, "one"))), q.read())
        assertEquals("GET" to "agent/conversations/chat/queue", calls.last().first to calls.last().second)
    }

    @Suppress("UNCHECKED_CAST")
    private fun state(session: ChatSession, name: String, value: Any?) {
        (ChatSession::class.java.getDeclaredField("$name\$delegate").also { it.isAccessible = true }.get(session) as MutableState<Any?>).value = value
    }

    private fun steerableTurn(): ChatSession = ChatSession("synthetic-token", "team", aiAllowed = { true }).also {
        state(it, "loaded", true); state(it, "agentRuntime", "openab"); state(it, "canRespondToRun", true)
        state(it, "runtimeObservation", RuntimeObservation(JsonValue.parse(
            """{"schemaVersion":2,"phase":"running","actions":{"send":false,"reply":false,"steer":true}}""")!!, RuntimeObservation.now()))
    }

    // Without queue-first, a message sent during a turn is steered in, as upstream.
    @Test fun withoutQueueFirstSendingDuringATurnSteers() {
        val chat = steerableTurn()
        assertTrue(chat.canEnqueueSteering)
        assertTrue(chat.canSteer)
        assertFalse(chat.sendQueues)
    }

    // With queue-first, it goes to the server queue; steering stays available as "Send now".
    @Test fun withQueueFirstSendingDuringATurnQueues() {
        val chat = steerableTurn()
        chat.mexericaQueue.capabilities = MexericaQueueCapabilities(queueFirst = true)
        assertFalse(chat.canEnqueueSteering)
        assertTrue(chat.canSteer)
        assertTrue(chat.sendQueues)
        assertTrue(chat.canSubmit)
    }
}
