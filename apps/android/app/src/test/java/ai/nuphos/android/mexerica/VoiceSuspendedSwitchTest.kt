package ai.nuphos.android.mexerica

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.BackendOrigin
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.data.SseEvent
import ai.nuphos.android.mexerica.voice.VoiceSuspension
import ai.nuphos.android.mexerica.voice.VoiceSwitch
import ai.nuphos.android.mexerica.voice.VoiceSwitchAnswer
import ai.nuphos.android.mexerica.voice.readVoiceSuspension
import ai.nuphos.android.mexerica.voice.readVoiceSwitch
import ai.nuphos.android.mexerica.voice.voiceSuspensionReadable
import ai.nuphos.android.model.AgentConversationDetail
import ai.nuphos.android.model.PermissionMode
import ai.nuphos.android.session.AiAccess
import ai.nuphos.android.session.ChatSession
import com.sun.net.httpserver.HttpServer
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.setMain
import kotlinx.serialization.json.Json
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.net.InetSocketAddress
import java.util.concurrent.CopyOnWriteArrayList

/**
 * A switch that is on but suspended is drawn on, so that choosing the other mode really turns it off,
 * while the mode in effect, the only one a send carries, stays what `bypass` says.
 */
@OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)
class VoiceSuspendedSwitchTest {
    @Before fun setup() { Dispatchers.setMain(UnconfinedTestDispatcher()); access = true }
    @After fun cleanup() { Dispatchers.resetMain() }

    private val detail = Json { ignoreUnknownKeys = true }.decodeFromString<AgentConversationDetail>(
        """{"agentRuntime":"claude-code","isOwner":true,"canManage":true,"messages":[{"id":"u1","role":"user","parts":[{"type":"text","text":"hi"}]}]}""")

    /** A server that answers the switch's read with [answer] and keeps every write it gets. */
    /** What the server answers a read with from now on; null fails the read. */
    private val answerNow = java.util.concurrent.atomic.AtomicReference<String?>()
    /** Whether the server takes a write. */
    @Volatile private var writesFail = false

    private fun <T> withServer(token: String, answer: String, block: suspend (writes: List<String>) -> T): T {
        val writes = CopyOnWriteArrayList<String>()
        answerNow.set(answer)
        writesFail = false
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply {
            createContext("/agent/auto-mode/bypass") { exchange ->
                val body = exchange.requestBody.readBytes().decodeToString()
                val put = exchange.requestMethod == "PUT"
                val read = answerNow.get()
                val failed = if (put) writesFail else read == null
                val page = (if (failed) """{"error":"server_error"}""" else if (put) { writes += body; "{}" } else read!!).toByteArray()
                exchange.sendResponseHeaders(if (failed) 500 else 200, page.size.toLong())
                exchange.responseBody.use { it.write(page) }
                exchange.close()
            }
            start()
        }
        BackendOrigin.bind(token, "http://127.0.0.1:${server.address.port}")
        AiAccess.activate(token); AiAccess.grant(token)
        VoiceSwitch.note("s1", null)
        return try { runBlocking { block(writes) } } finally { server.stop(0); AiAccess.clear(); VoiceSwitch.note("s1", null) }
    }

    private val suspended = """{"enabled":true,"bypass":false,"suspended":{"by":"voice","waiting":false,"resume":"type"}}"""
    private fun shownOn(answer: String) = VoiceSuspension.shownOn(JsonValue.parse(answer))

    /** Whether the account still lets the conversations made by [loaded] use agents. */
    @Volatile private var access = true

    private suspend fun loaded(token: String, value: AgentConversationDetail = detail, readEvents: ((okhttp3.Request) -> Flow<SseEvent>)? = null) =
        (if (readEvents == null) ChatSession(token, "team", "s1", aiAllowed = { access }, readDetail = { _, _, _ -> value })
        else ChatSession(token, "team", "s1", aiAllowed = { true }, readDetail = { _, _, _ -> value }, readEvents = readEvents)).also { it.load() }

    /** What the notice does on screen: reads the switch and keeps what suspends it, for drawing. */
    private suspend fun noted(token: String) = VoiceSwitch.note("s1", readVoiceSuspension(token, "s1"))

    private fun waitFor(done: () -> Boolean) {
        val until = System.currentTimeMillis() + 5_000
        while (!done() && System.currentTimeMillis() < until) Thread.sleep(20)
    }

    @Test fun theSelectorDrawsTheSwitchOnWhenItIsOnOrSuspendedByVoice() {
        assertTrue(shownOn("""{"enabled":true,"bypass":true}"""))
        assertFalse(shownOn("""{"enabled":true,"bypass":false}"""))
        assertTrue(shownOn(suspended))
        assertTrue(shownOn("""{"enabled":true,"bypass":false,"suspended":{"by":"voice"}}"""))
        assertFalse(shownOn("""{"enabled":true,"bypass":false,"suspended":{"by":"policy","waiting":false}}"""))
        assertFalse(shownOn("""{"enabled":true,"bypass":false,"suspended":true}"""))
        assertFalse(shownOn("""{"enabled":true}"""))
        assertFalse(shownOn("""{"enabled":true,"bypass":"true"}"""))
        assertFalse(VoiceSuspension.shownOn(null))
    }

    @Test fun theModeInEffectIsOnlyWhatBypassSays() {
        assertTrue(withServer("switch-read-on", """{"enabled":true,"bypass":true}""") { AgentChatApi.bypass("switch-read-on", "s1") })
        assertFalse(withServer("switch-read-off", """{"enabled":true,"bypass":false}""") { AgentChatApi.bypass("switch-read-off", "s1") })
        assertFalse("suspended is not in effect", withServer("switch-read-held", suspended) { AgentChatApi.bypass("switch-read-held", "s1") })
        assertFalse(withServer("switch-read-other", """{"enabled":true,"bypass":false,"suspended":{"by":"policy","waiting":true}}""") { AgentChatApi.bypass("switch-read-other", "s1") })
    }

    @Test fun aSuspendedSwitchIsDrawnOnWhileTheModeInEffectStaysAutomatic() {
        withServer("switch-drawn", suspended) { _ ->
            val session = loaded("switch-drawn")
            assertEquals("before anything is noted", PermissionMode.Auto, session.permissionMode)
            assertEquals(PermissionMode.Auto, VoiceSwitch.shown(session))
            noted("switch-drawn")
            assertEquals(VoiceSuspension(waiting = false, resume = VoiceSuspension.Resume.Type), VoiceSwitch.suspension("s1"))
            assertEquals(PermissionMode.Bypass, VoiceSwitch.shown(session))
            assertEquals("with it noted, what is in effect does not move", PermissionMode.Auto, session.permissionMode)
            session.disposeForConsent()
        }
    }

    /** The app's only send that carries the mode: the first one of an empty conversation. */
    private fun firstSendMode(token: String, note: Boolean): String? = withServer(token, suspended) { _ ->
        val sent = CopyOnWriteArrayList<String>()
        val empty = detail.copy(messages = emptyList())
        val session = loaded(token, empty) { request ->
            sent += okio.Buffer().also { request.body?.writeTo(it) }.readUtf8()
            flow { awaitCancellation() }
        }
        if (note) noted(token)
        assertEquals(if (note) PermissionMode.Bypass else PermissionMode.Auto, VoiceSwitch.shown(session))
        assertTrue(session.send("open the report"))
        waitFor { sent.isNotEmpty() }
        session.disposeForConsent()
        JsonValue.parse(sent.first())!!["permissionMode"]?.stringValue
    }

    @Test fun aSendFromASuspendedConversationNeverAsksForFullAccess() {
        assertEquals("auto", firstSendMode("switch-send-plain", note = false))
        assertEquals("with the suspension kept for drawing", "auto", firstSendMode("switch-send-noted", note = true))
    }

    @Test fun choosingAutomaticWhileSuspendedSendsTheWriteThatTurnsItOff() {
        withServer("switch-held", suspended) { writes ->
            val session = loaded("switch-held")
            noted("switch-held")
            assertTrue(session.canManage)
            assertEquals(PermissionMode.Bypass, VoiceSwitch.shown(session))
            // Picking Full Access, already drawn on, sends nothing and gives nothing.
            VoiceSwitch.choose(session, PermissionMode.Bypass, "switch-held")
            assertEquals(emptyList<String>(), writes.toList())
            assertEquals(PermissionMode.Auto, session.permissionMode)
            VoiceSwitch.choose(session, PermissionMode.Auto, "switch-held")
            assertEquals(1, writes.size)
            val sent = JsonValue.parse(writes.single())!!
            assertEquals(false, sent["bypass"]?.boolValue)
            assertEquals("s1", sent["sessionId"]?.stringValue)
            assertEquals("the app sends only what it always sent", setOf("sessionId", "bypass"), sent.objectValue!!.keys)
            assertEquals(PermissionMode.Auto, VoiceSwitch.shown(session))
            assertEquals(PermissionMode.Auto, session.permissionMode)
            assertNull(VoiceSwitch.suspension("s1"))
            session.disposeForConsent()
        }
    }

    @Test fun aSavedConversationStillEmptyCanBeTurnedOffWhileSuspended() {
        withServer("switch-empty", suspended) { writes ->
            val session = loaded("switch-empty", detail.copy(messages = emptyList()))
            assertTrue("empty, as a new one is", session.isNew)
            assertTrue("but the server has it, so its switch is read", voiceSuspensionReadable(session, "switch-empty"))
            noted("switch-empty")
            assertEquals(PermissionMode.Bypass, VoiceSwitch.shown(session))
            VoiceSwitch.choose(session, PermissionMode.Bypass, "switch-empty")
            assertEquals(emptyList<String>(), writes.toList())
            VoiceSwitch.choose(session, PermissionMode.Auto, "switch-empty")
            assertEquals(false, JsonValue.parse(writes.single())!!["bypass"]?.boolValue)
            assertNull("the notice goes", VoiceSwitch.suspension("s1"))
            assertEquals(PermissionMode.Auto, VoiceSwitch.shown(session))
            session.disposeForConsent()
        }
    }

    @Test fun aConversationMadeHereAndNeverSentBehavesAsBefore() {
        withServer("switch-fresh", suspended) { writes ->
            val session = ChatSession.fresh("switch-fresh", "team")
            assertTrue(session.isNew)
            assertFalse("the server does not have it: its switch is never read", voiceSuspensionReadable(session, "switch-fresh"))
            assertNull(VoiceSwitch.suspension(session.sessionId))
            // The pick stays in the app and goes with the first send, as it always did.
            VoiceSwitch.choose(session, PermissionMode.Bypass, "switch-fresh")
            assertEquals(PermissionMode.Bypass, session.permissionMode)
            VoiceSwitch.choose(session, PermissionMode.Auto, "switch-fresh")
            assertEquals(PermissionMode.Auto, session.permissionMode)
            Thread.sleep(200)
            assertEquals(emptyList<String>(), writes.toList())
            session.disposeForConsent()
        }
    }

    /** The error an ordinary conversation shows when the server refuses a change of mode. */
    private fun withPlainFailure(): String? = withServer("switch-plain-fail", """{"enabled":true,"bypass":false}""") { _ ->
        val session = loaded("switch-plain-fail")
        writesFail = true
        session.updatePermissionMode(PermissionMode.Bypass)
        waitFor { session.error != null }
        assertEquals("the pick is undone", PermissionMode.Auto, session.permissionMode)
        session.error.also { session.disposeForConsent() }
    }

    @Test fun aSuspensionThatLeftAtTheServerNoLongerHoldsThePick() {
        // Lifted with the stored switch still on: it is in effect again, and can be turned off.
        withServer("switch-lifted-on", suspended) { writes ->
            val session = loaded("switch-lifted-on")
            noted("switch-lifted-on")
            assertEquals(PermissionMode.Bypass, VoiceSwitch.shown(session))
            answerNow.set("""{"enabled":true,"bypass":true}""")
            VoiceSwitch.choose(session, PermissionMode.Bypass, "switch-lifted-on")
            assertNull("the notice goes", VoiceSwitch.suspension("s1"))
            assertEquals(PermissionMode.Bypass, session.permissionMode)
            Thread.sleep(200)
            assertEquals("already on at the server", emptyList<String>(), writes.toList())
            VoiceSwitch.choose(session, PermissionMode.Auto, "switch-lifted-on")
            waitFor { writes.isNotEmpty() }
            assertEquals(false, JsonValue.parse(writes.single())!!["bypass"]?.boolValue)
            assertEquals(PermissionMode.Auto, session.permissionMode)
            session.disposeForConsent()
        }
        // Lifted with the switch turned off elsewhere: picking Full Access works again and sends it.
        withServer("switch-lifted-off", suspended) { writes ->
            val session = loaded("switch-lifted-off")
            noted("switch-lifted-off")
            answerNow.set("""{"enabled":true,"bypass":false}""")
            VoiceSwitch.choose(session, PermissionMode.Bypass, "switch-lifted-off")
            waitFor { writes.isNotEmpty() }
            assertEquals(true, JsonValue.parse(writes.single())!!["bypass"]?.boolValue)
            assertNull(VoiceSwitch.suspension("s1"))
            assertEquals(PermissionMode.Bypass, session.permissionMode)
            assertEquals(PermissionMode.Bypass, VoiceSwitch.shown(session))
            session.disposeForConsent()
        }
    }

    @Test fun aSavedConversationStillEmptyWhoseSuspensionLeftIsTurnedOffAtTheServer() {
        withServer("switch-empty-lifted", suspended) { writes ->
            val session = loaded("switch-empty-lifted", detail.copy(messages = emptyList()))
            assertTrue(session.isNew)
            noted("switch-empty-lifted")
            answerNow.set("""{"enabled":true,"bypass":true}""")
            VoiceSwitch.choose(session, PermissionMode.Auto, "switch-empty-lifted")
            assertEquals("the write that turns it off", listOf(false), writes.map { JsonValue.parse(it)!!["bypass"]?.boolValue })
            assertEquals(PermissionMode.Auto, session.permissionMode)
            assertNull(VoiceSwitch.suspension("s1"))
            assertNull(session.error)
            session.disposeForConsent()
        }
        // And the other way: lifted with the switch off, Full Access is sent.
        withServer("switch-empty-lifted-off", suspended) { writes ->
            val session = loaded("switch-empty-lifted-off", detail.copy(messages = emptyList()))
            noted("switch-empty-lifted-off")
            answerNow.set("""{"enabled":true,"bypass":false}""")
            VoiceSwitch.choose(session, PermissionMode.Bypass, "switch-empty-lifted-off")
            assertEquals(listOf(true), writes.map { JsonValue.parse(it)!!["bypass"]?.boolValue })
            assertEquals(PermissionMode.Bypass, session.permissionMode)
            // Picking what is already in effect sends nothing.
            VoiceSwitch.note("s1", VoiceSuspension(waiting = false))
            answerNow.set("""{"enabled":true,"bypass":true}""")
            VoiceSwitch.choose(session, PermissionMode.Bypass, "switch-empty-lifted-off")
            assertEquals(1, writes.size)
            session.disposeForConsent()
        }
    }

    @Test fun aWriteThatFailsAfterTheSuspensionLeftShowsTheErrorAndKeepsWhatTheServerSaid() {
        withServer("switch-empty-lifted-fail", suspended) { writes ->
            val session = loaded("switch-empty-lifted-fail", detail.copy(messages = emptyList()))
            noted("switch-empty-lifted-fail")
            answerNow.set("""{"enabled":true,"bypass":true}""")
            writesFail = true
            VoiceSwitch.choose(session, PermissionMode.Auto, "switch-empty-lifted-fail")
            assertEquals(emptyList<String>(), writes.toList())
            assertEquals("still on, as the server said", PermissionMode.Bypass, session.permissionMode)
            assertEquals(PermissionMode.Bypass, VoiceSwitch.shown(session))
            assertTrue("an error shows", !session.error.isNullOrBlank())
            session.disposeForConsent()
        }
    }

    /** The switch's read, with the account's access going away before the answer is back. */
    private val readLosingAccess: suspend (String, String) -> VoiceSwitchAnswer = { token, id -> access = false; readVoiceSwitch(token, id) }

    @Test fun withoutAccessFullAccessIsNotTurnedOnAfterTheSuspensionLeft() {
        withServer("switch-no-access", suspended) { writes ->
            val session = loaded("switch-no-access", detail.copy(messages = emptyList()))
            noted("switch-no-access")
            access = false
            answerNow.set("""{"enabled":true,"bypass":false}""")
            VoiceSwitch.choose(session, PermissionMode.Bypass, "switch-no-access")
            Thread.sleep(100)
            assertEquals(emptyList<String>(), writes.toList())
            assertEquals(PermissionMode.Auto, session.permissionMode)
            session.disposeForConsent()
        }
    }

    @Test fun accessLostWhileTheSwitchIsReadAgainDoesNotTurnFullAccessOn() {
        withServer("switch-access-lost", suspended) { writes ->
            val session = loaded("switch-access-lost", detail.copy(messages = emptyList()))
            noted("switch-access-lost")
            answerNow.set("""{"enabled":true,"bypass":false}""")
            VoiceSwitch.choose(session, PermissionMode.Bypass, "switch-access-lost", read = readLosingAccess)
            Thread.sleep(100)
            assertFalse("the read took the access away", access)
            assertEquals("nothing turns it on", emptyList<String>(), writes.toList())
            assertEquals("what the server said", PermissionMode.Auto, session.permissionMode)
            assertEquals(PermissionMode.Auto, VoiceSwitch.shown(session))
            assertNull("the suspension it read as gone is gone", VoiceSwitch.suspension("s1"))
            assertNull("in silence, as a change of mode without access is", session.error)
            session.disposeForConsent()
        }
    }

    @Test fun accessLostWhileTheSwitchIsReadAgainStillTurnsItOff() {
        // Still suspended.
        withServer("switch-off-held", suspended) { writes ->
            val session = loaded("switch-off-held")
            noted("switch-off-held")
            VoiceSwitch.choose(session, PermissionMode.Auto, "switch-off-held", read = readLosingAccess)
            assertFalse(access)
            assertEquals(listOf(false), writes.map { JsonValue.parse(it)!!["bypass"]?.boolValue })
            assertNull(VoiceSwitch.suspension("s1"))
            assertEquals(PermissionMode.Auto, session.permissionMode)
            session.disposeForConsent()
        }
        access = true
        // The suspension left, with the switch on again.
        withServer("switch-off-lifted", suspended) { writes ->
            val session = loaded("switch-off-lifted", detail.copy(messages = emptyList()))
            noted("switch-off-lifted")
            answerNow.set("""{"enabled":true,"bypass":true}""")
            VoiceSwitch.choose(session, PermissionMode.Auto, "switch-off-lifted", read = readLosingAccess)
            assertFalse(access)
            assertEquals(listOf(false), writes.map { JsonValue.parse(it)!!["bypass"]?.boolValue })
            assertEquals(PermissionMode.Auto, session.permissionMode)
            assertEquals(PermissionMode.Auto, VoiceSwitch.shown(session))
            session.disposeForConsent()
        }
    }

    @Test fun withAccessKeptThroughTheReadFullAccessIsTurnedOnAsBefore() {
        withServer("switch-access-kept", suspended) { writes ->
            val session = loaded("switch-access-kept", detail.copy(messages = emptyList()))
            noted("switch-access-kept")
            answerNow.set("""{"enabled":true,"bypass":false}""")
            VoiceSwitch.choose(session, PermissionMode.Bypass, "switch-access-kept", read = { token, id -> readVoiceSwitch(token, id) })
            assertTrue(access)
            assertEquals(listOf(true), writes.map { JsonValue.parse(it)!!["bypass"]?.boolValue })
            assertEquals(PermissionMode.Bypass, session.permissionMode)
            session.disposeForConsent()
        }
    }

    @Test fun anAnswerWithoutAValidStateCountsAsStillSuspended() {
        listOf("{}", """{"enabled":true}""", """{"enabled":true,"bypass":"false"}""", """{"enabled":true,"bypass":null}""",
            """{"enabled":true,"bypass":false,"suspended":true}""", """{"enabled":true,"bypass":true,"suspended":{}}""",
            """{"enabled":true,"bypass":true,"suspended":"voice"}""", """{"enabled":true,"bypass":true,"suspended":{"by":7}}""",
            """{"enabled":true,"bypass":true,"suspended":[{"by":"voice"}]}""",
            // Held by something this app does not know: nothing it kept changes.
            """{"enabled":true,"bypass":false,"suspended":{"by":"policy","waiting":false}}""",
        ).forEachIndexed { at, incomplete ->
            val token = "switch-incomplete-$at"
            withServer(token, suspended) { writes ->
                val session = loaded(token)
                noted(token)
                answerNow.set(incomplete)
                VoiceSwitch.choose(session, PermissionMode.Bypass, token)
                Thread.sleep(100)
                assertEquals(incomplete, emptyList<String>(), writes.toList())
                assertEquals(incomplete, PermissionMode.Auto, session.permissionMode)
                assertEquals(incomplete, VoiceSuspension(waiting = false, resume = VoiceSuspension.Resume.Type), VoiceSwitch.suspension("s1"))
                assertEquals(incomplete, PermissionMode.Bypass, VoiceSwitch.shown(session))
                session.disposeForConsent()
            }
        }
    }

    @Test fun theNoticeKeepsWhatItHadWhenARereadDoesNotTell() {
        withServer("switch-refresh", suspended) { _ ->
            VoiceSwitch.refresh("s1", "switch-refresh")
            val kept = VoiceSuspension(waiting = false, resume = VoiceSuspension.Resume.Type)
            assertEquals(kept, VoiceSwitch.suspension("s1"))
            listOf(null, "{}", "[]", "<html></html>", """{"bypass":true,"suspended":{}}""", """{"bypass":false,"suspended":{"by":"policy"}}""").forEach {
                answerNow.set(it)
                VoiceSwitch.refresh("s1", "switch-refresh")
                assertEquals(it, kept, VoiceSwitch.suspension("s1"))
            }
            answerNow.set("""{"enabled":true,"bypass":true,"suspended":null}""")
            VoiceSwitch.refresh("s1", "switch-refresh")
            assertNull("a whole answer without it clears it", VoiceSwitch.suspension("s1"))
            // With nothing kept, an answer that does not tell shows nothing.
            answerNow.set("{}")
            VoiceSwitch.refresh("s1", "switch-refresh")
            assertNull(VoiceSwitch.suspension("s1"))
        }
    }

    @Test fun aSuspensionTheServerConfirmsStillHoldsFullAccess() {
        withServer("switch-confirmed", suspended) { writes ->
            val session = loaded("switch-confirmed")
            noted("switch-confirmed")
            // The server now says work is still running there: the pick reads it and the notice follows.
            answerNow.set("""{"enabled":true,"bypass":false,"suspended":{"by":"voice","waiting":true,"resume":"type"}}""")
            VoiceSwitch.choose(session, PermissionMode.Bypass, "switch-confirmed")
            Thread.sleep(200)
            assertEquals("nothing is sent while it is suspended", emptyList<String>(), writes.toList())
            assertEquals(PermissionMode.Auto, session.permissionMode)
            assertEquals(PermissionMode.Bypass, VoiceSwitch.shown(session))
            assertEquals(VoiceSuspension(waiting = true, resume = VoiceSuspension.Resume.Type), VoiceSwitch.suspension("s1"))
            session.disposeForConsent()
        }
    }

    @Test fun aReadThatFailsCountsAsStillSuspended() {
        listOf(null, "<html>not the switch</html>", "[]").forEach { broken ->
            withServer("switch-unread-" + (broken?.length ?: 0), suspended) { writes ->
                val token = "switch-unread-" + (broken?.length ?: 0)
                val session = loaded(token)
                noted(token)
                answerNow.set(broken)
                VoiceSwitch.choose(session, PermissionMode.Bypass, token)
                Thread.sleep(200)
                assertEquals(emptyList<String>(), writes.toList())
                assertEquals(PermissionMode.Auto, session.permissionMode)
                assertEquals(PermissionMode.Bypass, VoiceSwitch.shown(session))
                assertEquals("what was kept stays", VoiceSuspension(waiting = false, resume = VoiceSuspension.Resume.Type), VoiceSwitch.suspension("s1"))
                // Turning it off still goes, as before.
                VoiceSwitch.choose(session, PermissionMode.Auto, token)
                assertEquals(false, JsonValue.parse(writes.single())!!["bypass"]?.boolValue)
                assertNull(VoiceSwitch.suspension("s1"))
                session.disposeForConsent()
            }
        }
    }

    @Test fun aWriteThatFailsLeavesTheSwitchDrawnOnAndAReaderCannotTurnItOff() {
        val shown = withServer("switch-fail", suspended) { writes ->
            val session = loaded("switch-fail")
            noted("switch-fail")
            assertNull(session.error)
            writesFail = true
            VoiceSwitch.choose(session, PermissionMode.Auto, "switch-fail")
            assertEquals(emptyList<String>(), writes.toList())
            assertEquals(PermissionMode.Bypass, VoiceSwitch.shown(session))
            assertEquals("the notice stays", VoiceSuspension(waiting = false, resume = VoiceSuspension.Resume.Type), VoiceSwitch.suspension("s1"))
            assertEquals(PermissionMode.Auto, session.permissionMode)
            assertTrue("an error shows", !session.error.isNullOrBlank())
            writesFail = false
            val reader = loaded("switch-fail", detail.copy(isOwner = false, canManage = false, readOnly = true))
            assertFalse(reader.canManage)
            assertEquals("a reader still sees why", PermissionMode.Bypass, VoiceSwitch.shown(reader))
            VoiceSwitch.choose(reader, PermissionMode.Auto, "switch-fail")
            assertEquals(emptyList<String>(), writes.toList())
            session.error.also { session.disposeForConsent(); reader.disposeForConsent() }
        }
        // The error a failed change of mode shows on an ordinary conversation, by the same means.
        assertEquals(withPlainFailure(), shown)
    }

    @Test fun aConversationThatIsNotSuspendedBehavesAsBefore() {
        listOf("switch-old" to """{"enabled":true,"bypass":false}""",
            "switch-unknown" to """{"enabled":true,"bypass":false,"suspended":{"by":"policy","waiting":false}}""").forEach { (token, answer) ->
            withServer(token, answer) { writes ->
                val session = loaded(token)
                noted(token)
                assertNull(token, VoiceSwitch.suspension("s1"))
                assertEquals(token, PermissionMode.Auto, VoiceSwitch.shown(session))
                VoiceSwitch.choose(session, PermissionMode.Auto, token)
                Thread.sleep(200)
                assertEquals(token, emptyList<String>(), writes.toList())
                // Turning it on goes through the session, as it always did.
                VoiceSwitch.choose(session, PermissionMode.Bypass, token)
                waitFor { writes.isNotEmpty() }
                assertEquals(token, true, JsonValue.parse(writes.single())!!["bypass"]?.boolValue)
                assertEquals(token, PermissionMode.Bypass, session.permissionMode)
                session.disposeForConsent()
            }
        }
        withServer("switch-on", """{"enabled":true,"bypass":true}""") { writes ->
            val session = loaded("switch-on")
            noted("switch-on")
            assertEquals(PermissionMode.Bypass, session.permissionMode)
            assertEquals(PermissionMode.Bypass, VoiceSwitch.shown(session))
            VoiceSwitch.choose(session, PermissionMode.Auto, "switch-on")
            waitFor { writes.isNotEmpty() }
            assertEquals(false, JsonValue.parse(writes.single())!!["bypass"]?.boolValue)
            session.disposeForConsent()
        }
    }
}
