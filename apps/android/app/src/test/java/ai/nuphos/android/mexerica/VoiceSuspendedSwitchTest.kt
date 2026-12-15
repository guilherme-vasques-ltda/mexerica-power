package ai.nuphos.android.mexerica

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.BackendOrigin
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.mexerica.voice.VoiceSuspension
import ai.nuphos.android.model.AgentConversationDetail
import ai.nuphos.android.model.PermissionMode
import ai.nuphos.android.session.AiAccess
import ai.nuphos.android.session.ChatSession
import com.sun.net.httpserver.HttpServer
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.setMain
import kotlinx.serialization.json.Json
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.net.InetSocketAddress
import java.util.concurrent.CopyOnWriteArrayList

/** A switch that is on but suspended shows as on, so that choosing the other mode really turns it off. */
@OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)
class VoiceSuspendedSwitchTest {
    @Before fun setup() { Dispatchers.setMain(UnconfinedTestDispatcher()) }
    @After fun cleanup() { Dispatchers.resetMain() }

    private val detail = Json { ignoreUnknownKeys = true }.decodeFromString<AgentConversationDetail>(
        """{"agentRuntime":"claude-code","isOwner":true,"canManage":true,"messages":[{"id":"u1","role":"user","parts":[{"type":"text","text":"hi"}]}]}""")

    /** A server that answers the switch's read with [answer] and keeps every write it gets. */
    private fun <T> withServer(token: String, answer: String, block: suspend (writes: List<String>) -> T): T {
        val writes = CopyOnWriteArrayList<String>()
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply {
            createContext("/agent/auto-mode/bypass") { exchange ->
                val body = exchange.requestBody.readBytes().decodeToString()
                val page = (if (exchange.requestMethod == "PUT") { writes += body; "{}" } else answer).toByteArray()
                exchange.sendResponseHeaders(200, page.size.toLong())
                exchange.responseBody.use { it.write(page) }
                exchange.close()
            }
            start()
        }
        BackendOrigin.bind(token, "http://127.0.0.1:${server.address.port}")
        AiAccess.activate(token); AiAccess.grant(token)
        return try { runBlocking { block(writes) } } finally { server.stop(0); AiAccess.clear() }
    }

    private fun on(answer: String) = VoiceSuspension.switchOn(JsonValue.parse(answer))

    @Test fun theSwitchIsOnWhenItIsOnOrSuspendedByVoice() {
        assertTrue(on("""{"enabled":true,"bypass":true}"""))
        assertFalse(on("""{"enabled":true,"bypass":false}"""))
        assertTrue(on("""{"enabled":true,"bypass":false,"suspended":{"by":"voice","waiting":false,"resume":"type"}}"""))
        assertTrue(on("""{"enabled":true,"bypass":false,"suspended":{"by":"voice"}}"""))
        assertFalse(on("""{"enabled":true,"bypass":false,"suspended":{"by":"policy","waiting":false}}"""))
        assertFalse(on("""{"enabled":true,"bypass":false,"suspended":true}"""))
        assertFalse(on("""{"enabled":true}"""))
        assertFalse(on("""{"enabled":true,"bypass":"true"}"""))
        assertFalse(VoiceSuspension.switchOn(null))
    }

    @Test fun theAppReadsTheSameStateFromTheServer() {
        assertTrue(withServer("switch-read-on", """{"enabled":true,"bypass":true}""") { AgentChatApi.bypass("switch-read-on", "s1") })
        assertFalse(withServer("switch-read-off", """{"enabled":true,"bypass":false}""") { AgentChatApi.bypass("switch-read-off", "s1") })
        assertTrue(withServer("switch-read-held", """{"enabled":true,"bypass":false,"suspended":{"by":"voice","waiting":true}}""") { AgentChatApi.bypass("switch-read-held", "s1") })
        assertFalse(withServer("switch-read-other", """{"enabled":true,"bypass":false,"suspended":{"by":"policy","waiting":true}}""") { AgentChatApi.bypass("switch-read-other", "s1") })
    }

    private suspend fun loaded(token: String) = ChatSession(token, "team", "s1", aiAllowed = { true }, readDetail = { _, _, _ -> detail }).also { it.load() }

    private fun waitFor(done: () -> Boolean) {
        val until = System.currentTimeMillis() + 5_000
        while (!done() && System.currentTimeMillis() < until) Thread.sleep(20)
    }

    @Test fun choosingAutomaticWhileSuspendedSendsTheWriteThatTurnsItOff() {
        withServer("switch-held", """{"enabled":true,"bypass":false,"suspended":{"by":"voice","waiting":false,"resume":"type"}}""") { writes ->
            val session = loaded("switch-held")
            assertTrue(session.canManage)
            assertEquals(PermissionMode.Bypass, session.permissionMode)
            session.updatePermissionMode(PermissionMode.Auto)
            waitFor { writes.isNotEmpty() }
            assertEquals(1, writes.size)
            val sent = JsonValue.parse(writes.single())!!
            assertEquals(false, sent["bypass"]?.boolValue)
            assertEquals("s1", sent["sessionId"]?.stringValue)
            assertEquals("the app sends only what it always sent", setOf("sessionId", "bypass"), sent.objectValue!!.keys)
            assertEquals(PermissionMode.Auto, session.permissionMode)
            session.disposeForConsent()
        }
    }

    @Test fun anOlderServerOrAnUnknownHolderLeavesAutomaticAsItWas() {
        listOf("switch-old" to """{"enabled":true,"bypass":false}""",
            "switch-unknown" to """{"enabled":true,"bypass":false,"suspended":{"by":"policy","waiting":false}}""").forEach { (token, answer) ->
            withServer(token, answer) { writes ->
                val session = loaded(token)
                assertEquals(token, PermissionMode.Auto, session.permissionMode)
                session.updatePermissionMode(PermissionMode.Auto)
                Thread.sleep(200)
                assertEquals(token, emptyList<String>(), writes.toList())
                session.disposeForConsent()
            }
        }
    }
}
