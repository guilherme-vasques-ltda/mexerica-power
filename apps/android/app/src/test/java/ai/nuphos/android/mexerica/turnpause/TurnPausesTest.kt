package ai.nuphos.android.mexerica.turnpause

import ai.nuphos.android.R
import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.Http
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.session.ChannelSession
import ai.nuphos.android.session.ChatSession
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import kotlinx.coroutines.withTimeout
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** Contract (MEP-1787, MEP-52): the paused turn with a new server, one without the chats' pauses, and one without the feature. */
@OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36], application = android.app.Application::class)
class TurnPausesTest {
    private val full = """{"turnPause":{"version":1,"continue":true,"cancel":true,"reassign":true,"chats":true}}"""
    private val noChats = """{"turnPause":{"version":1,"continue":true,"cancel":true,"reassign":true}}"""
    private val fields = """"status":"paused","code":"repeat","count":12,"tool":"secret_tool","pausedAt":"2026-12-22T10:00:00Z","expiresAt":"2026-12-23T10:00:00Z","candidates":[{"sessionId":"bot-b","title":"Rafa"}]"""
    private val one = """{"pause":{"id":"p1",$fields}}"""
    private val two = """{"pauses":[{"id":"p1",$fields,"sessionId":"bot-a","botName":"Nina","canDecide":true},{"id":"p2",$fields,"sessionId":"bot-c","botName":"Lia","canDecide":false}]}"""

    private data class Call(val method: String, val path: String, val query: List<Pair<String, String>>, val body: String?)
    private val calls = mutableListOf<Call>()
    private var now = 0L
    private lateinit var client: OkHttpClient

    @Before fun reset() { client = Http.client; TurnPauses.clearCache(); Dispatchers.setMain(Dispatchers.Unconfined) }
    @After fun clean() { Http.client = client; TurnPauses.clearCache(); Dispatchers.resetMain() }

    private fun pauses(chat: Boolean = false, answer: suspend (Call) -> String) = TurnPauses("synthetic-token", "team", "conv", chat,
        http = { method, path, query, body -> Call(method, path, query, body?.compact).let { calls += it; answer(it) } }, clock = { now })

    private fun server(capabilities: String, chat: Boolean = false, list: () -> String) = pauses(chat) { if (it.path.endsWith("capabilities")) capabilities else list() }

    private fun refused(status: Int): Nothing = throw AgentChatApi.conflict(status, """{"error":{"code":"turn_pause","message":"x"}}""")

    @Test fun onlyAnAnnouncedVersionTurnsThePartsOn() {
        assertEquals(TurnPauseCapabilities(true, true, true, true), TurnPauseCapabilities.decode(full))
        assertEquals(TurnPauseCapabilities(true, true, true, false), TurnPauseCapabilities.decode(noChats))
        for (body in listOf(null, "", "not json", "[]", "null", "{}", """{"turnPause":true}""", """{"turnPause":{"continue":true,"cancel":true}}""",
            """{"turnPause":{"version":0,"continue":true,"cancel":true}}""", """{"turnPause":{"version":"1","continue":true}}"""))
            assertEquals(body, TurnPauseCapabilities.OFF, TurnPauseCapabilities.decode(body))
        val words = TurnPauseCapabilities.decode("""{"turnPause":{"version":1,"continue":"true","cancel":1}}""")
        assertFalse(words.offered)
    }

    @Test fun aConversationsPauseIsReadWithoutItsTool() = runTest {
        val pauses = server(full) { one }
        assertTrue(pauses.refresh())
        assertEquals(TurnPause("p1", "conv", R.string.mexerica_turn_pause_repeat, 12, listOf(PauseCandidate("bot-b", "Rafa"))), pauses.list.single())
        assertFalse(pauses.list.toString().contains("secret_tool"))
        assertEquals(Call("GET", "agent/conversations/conv/mexerica-turn-pause", listOf("teamId" to "team"), null), calls.last())
    }

    @Test fun strangePausesAreNoPause() {
        for (body in listOf("", "[]", "{}", """{"pause":null}""", """{"pause":{"id":"p1"}}""", one.replace("repeat", "brand_new"),
            one.replace("\"paused\"", "\"settled\""), one.replace("12", "\"12\"")))
            assertEquals(body, emptyList<TurnPause>(), TurnPause.ofConversation(body, "conv"))
        for (body in listOf("", "{}", """{"pauses":null}""", """{"pauses":[null,1,{"id":"p1",$fields}]}"""))
            assertEquals(body, emptyList<TurnPause>(), TurnPause.ofChat(body))
    }

    @Test fun aChatsPausesNameTheirBotAndWhoMayDecide() = runTest {
        val pauses = server(full, chat = true) { two }
        pauses.refresh()
        assertEquals("agent/conversations/conv/mexerica-turn-pauses", calls.last().path)
        assertEquals(listOf(Triple("bot-a", "Nina", true), Triple("bot-c", "Lia", false)), pauses.list.map { Triple(it.sessionId, it.botName, it.canDecide) })
        // Who may decide is said out loud, or nobody here may.
        assertFalse(TurnPause.ofChat(two.replace("\"canDecide\":true", "\"canDecide\":\"yes\"")).first().canDecide)
    }

    @Test fun aServerWithoutTheChatsPausesIsAskedOnlyForAConversations() = runTest {
        val chat = server(noChats, chat = true) { two }
        assertTrue(chat.refresh())
        assertTrue(chat.list.isEmpty())
        assertEquals(1, calls.size)
        val conversation = server(noChats) { one }
        conversation.refresh()
        assertEquals(1, conversation.list.size)
    }

    @Test fun anOlderServerIsAskedOnceInFiveMinutesAndAFailureAgain() = runTest {
        val old = pauses { refused(404) }
        old.refresh(); old.refresh()
        assertEquals(1, calls.size)
        assertTrue(old.list.isEmpty())
        now += TurnPauses.TTL_MILLIS
        old.refresh()
        assertEquals(2, calls.size)

        TurnPauses.clearCache()
        var up = false
        val flaky = pauses { if (!up) throw java.io.IOException("offline") else if (it.path.endsWith("capabilities")) full else one }
        flaky.refresh()
        assertFalse(flaky.capabilities.offered)
        up = true
        flaky.refresh()
        assertEquals(1, flaky.list.size)
    }

    @Test fun aFailedReadKeepsTheCardAndAGoneConversationDropsIt() = runTest {
        var status = 0
        val pauses = pauses { if (it.path.endsWith("capabilities")) full else if (status == 0) one else refused(status) }
        pauses.refresh()
        status = 500
        assertFalse(pauses.refresh())
        assertEquals(1, pauses.list.size)
        status = 404
        assertTrue(pauses.refresh())
        assertTrue(pauses.list.isEmpty())
    }

    @Test fun eachDecisionGoesOnceToTheBotsOwnConversation() = runTest {
        var open = two
        val pauses = pauses(chat = true) {
            if (it.path.endsWith("capabilities")) full else if (it.method == "GET") open else { open = """{"pauses":[]}"""; """{"ok":true,"status":"continued","already":false}""" }
        }
        for ((action, target, notice) in listOf(
            Triple(PauseAction.Continue, null, null),
            Triple(PauseAction.Cancel, null, PauseNotice("p1", R.string.mexerica_turn_pause_cancelled)),
            Triple(PauseAction.Reassign, PauseCandidate("bot-b", "Rafa"), PauseNotice("p1", R.string.mexerica_turn_pause_reassigned, "Rafa")),
        )) {
            open = two
            pauses.refresh()
            calls.clear()
            pauses.answer(pauses.list.first(), action, target)
            assertEquals(Call("POST", "agent/conversations/bot-a/mexerica-turn-pause/p1/${action.path}", listOf("teamId" to "team"),
                if (target == null) "{}" else """{"targetSessionId":"bot-b"}"""), calls.first())
            assertEquals("read again", "GET", calls.last().method)
            assertTrue(pauses.list.isEmpty())
            assertEquals(notice, pauses.notice)
            assertTrue(pauses.working.isEmpty())
        }
    }

    @Test fun aRefusalIsSaidInWordsAndTheServerIsReadAgain() = runTest {
        for ((status, text) in listOf(409 to R.string.mexerica_turn_pause_settled, 410 to R.string.mexerica_turn_pause_expired,
            404 to R.string.mexerica_turn_pause_gone, 403 to R.string.mexerica_turn_pause_refused)) {
            var open = one
            val pauses = pauses { if (it.path.endsWith("capabilities")) full else if (it.method == "GET") open else { open = """{"pause":null}"""; refused(status) } }
            pauses.refresh()
            pauses.answer(pauses.list.single(), PauseAction.Continue)
            assertEquals("$status", PauseNotice("p1", text, failed = true), pauses.notice)
            assertTrue("$status", pauses.list.isEmpty())
        }
    }

    @Test fun anAnswerThatDidNotGoOutKeepsTheCardToTryAgain() = runTest {
        for (failure in listOf<() -> Nothing>({ refused(500) }, { throw java.io.IOException("offline") })) {
            val pauses = pauses { if (it.path.endsWith("capabilities")) full else if (it.method == "GET") one else failure() }
            pauses.refresh()
            pauses.answer(pauses.list.single(), PauseAction.Continue)
            assertEquals(PauseNotice("p1", R.string.mexerica_turn_pause_failed, failed = true), pauses.notice)
            assertEquals(1, pauses.list.size)
            assertTrue(pauses.working.isEmpty())
        }
    }

    @Test fun aSecondTapWhileTheFirstTravelsIsNotSentNorOneByWhoMayNotDecide() = runTest {
        val held = CompletableDeferred<Unit>()
        val pauses = pauses(chat = true) { if (it.path.endsWith("capabilities")) full else if (it.method == "GET") two else { held.await(); """{"ok":true}""" } }
        pauses.refresh()
        val (mine, others) = pauses.list
        val first = launch { pauses.answer(mine, PauseAction.Continue) }
        testScheduler.runCurrent()
        assertEquals(mapOf("p1" to PauseAction.Continue), pauses.working)
        pauses.answer(mine, PauseAction.Cancel)
        pauses.answer(others, PauseAction.Continue)
        held.complete(Unit); first.join()
        assertEquals(1, calls.count { it.method == "POST" })
    }

    @Test fun anOlderReadNeverReplacesANewerOne() = runTest {
        val held = CompletableDeferred<Unit>()
        var reads = 0
        val pauses = pauses { if (it.path.endsWith("capabilities")) full else if (++reads == 1) { held.await(); one } else """{"pause":null}""" }
        val slow = launch { pauses.refresh() }
        testScheduler.runCurrent()
        pauses.refresh()
        held.complete(Unit); slow.join()
        assertTrue(pauses.list.isEmpty())
    }

    /** Both posts say this app can show the card, with a literal true, and the live frame only asks for a read. */
    @Test fun aConversationsSendAnnouncesTheCardAndItsFrameAsksForARead() = runBlocking {
        val posts = mutableListOf<String>()
        val chat = ChatSession("synthetic-token", "team", aiAllowed = { true }, readEvents = { request ->
            posts += okio.Buffer().also { request.body!!.writeTo(it) }.readUtf8()
            flow {
                for (frame in listOf("""{"type":"atlas-turn-guard","guard":"slow"}""", """{"type":"atlas-turn-guard","guard":"paused","pauseId":"p1"}""", """{"type":"atlas-turn-paused","reason":"other"}"""))
                    emit(ai.nuphos.android.data.SseEvent(data = frame))
                awaitCancellation()
            }
        })
        try {
            @Suppress("UNCHECKED_CAST")
            (ChatSession::class.java.getDeclaredField("loaded\$delegate").also { it.isAccessible = true }.get(chat) as androidx.compose.runtime.MutableState<Any?>).value = true
            ChatSession::class.java.getDeclaredMethod("sendPrepared", ai.nuphos.android.model.ComposerSubmission::class.java, ai.nuphos.android.model.ChatPart::class.java)
                .also { it.isAccessible = true }.invoke(chat, ai.nuphos.android.model.ComposerSubmission("oi"), null)
            withTimeout(5_000) { while (chat.turnPauses.signals == 0) delay(10) }
            assertEquals(true, JsonValue.parse(posts.single())?.get("clientCapabilities")?.get("turnPause")?.boolValue)
            assertEquals(1, chat.turnPauses.signals)
            assertEquals("the frame draws no empty reply", 1, chat.messages.size)
        } finally { chat.disposeForConsent() }
    }

    @Test fun aChatsPostAndANotificationReplyAnnounceTheCard() = runBlocking {
        val posts = mutableMapOf<String, JsonValue?>()
        Http.client = OkHttpClient.Builder().addInterceptor { chain ->
            val request = chain.request()
            posts[request.url.encodedPath] = JsonValue.parse(okio.Buffer().also { request.body!!.writeTo(it) }.readUtf8())
            Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(200).message("fixture").body("{}".toResponseBody(Http.jsonMedia)).build()
        }.build()
        ChannelSession.Api("synthetic-token", "team", "chat-a").post("oi", "m1", null, null)
        AgentChatApi.reply("synthetic-token", "team", "conv", "oi")
        assertEquals(setOf("/agent/conversations/chat-a/channel-messages", "/agent/chat"), posts.keys)
        posts.forEach { (path, body) -> assertEquals(path, """{"turnPause":true}""", body?.get("clientCapabilities")?.compact) }
        assertNull(posts.getValue("/agent/conversations/chat-a/channel-messages")?.get("replyTo"))
    }
}
