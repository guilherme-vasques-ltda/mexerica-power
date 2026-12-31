package ai.nuphos.android.mexerica.offline

import ai.nuphos.android.data.AttachmentTransfers
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.data.SseEvent
import ai.nuphos.android.model.*
import ai.nuphos.android.session.ChatSession
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.setMain
import kotlinx.coroutines.withTimeout
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.IOException

/** MEP-725: Send in a chat, with the connection down or dropping before the server answers. */
@OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)
class OfflineChatTest {
    @get:Rule val folder = TemporaryFolder()
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Unconfined)
    private val posts = mutableListOf<JsonValue>()
    private val direct = mutableListOf<String>()
    private var support = OfflineSupport(sendOnce = true, resumeUploads = true)
    private var account: OfflineAccount? = OfflineAccount("origin|ana", "token")
    private lateinit var hub: OfflineHub

    private val server = object : OfflineServer {
        override fun account() = account
        override suspend fun support(account: OfflineAccount, teamId: String) = support
        override suspend fun upload(account: OfflineAccount, attachments: List<ComposerAttachment>, send: KeptSend, allowed: () -> Boolean,
            opened: (AttachmentTransfers.Intent?) -> Unit, percent: (Int) -> Unit) =
            AttachmentTransfers.Ready("group", "files", JsonValue.obj("type" to JsonValue.Str("data-attachment")))
        override suspend fun post(account: OfflineAccount, send: KeptSend, body: JsonValue): SendAnswer { posts += body; return SendAnswer(202) }
    }

    @Before fun setup() { Dispatchers.setMain(Dispatchers.Unconfined) }
    @After fun clean() { OfflineSends.hub = null; scope.cancel(); Dispatchers.resetMain() }

    private fun open(online: Boolean) {
        hub = OfflineHub(OfflineOutbox(folder.root), server, scope, online, Dispatchers.Unconfined)
        OfflineSends.hub = hub
        hub.start(emptyList())
        hub.inUse("token", "team")
    }

    private fun chat(events: (okhttp3.Request) -> Flow<SseEvent> = { flow { throw AssertionError("nothing goes out") } }) =
        ChatSession("token", "team", "chat", aiAllowed = { true }, readBypass = { _, _ -> false },
            readDetail = { _, _, _ -> AgentConversationDetail(agentRuntime = "openab", isOwner = true, messages = emptyList()) },
            readEvents = { request ->
                direct += okio.Buffer().also { request.body!!.writeTo(it) }.readUtf8()
                events(request)
            }, writeTranscript = { _, _, _, _, _, _ -> null })

    private suspend fun until(what: String, met: () -> Boolean) = try { withTimeout(5_000) { while (!met()) delay(10) } }
        catch (_: kotlinx.coroutines.TimeoutCancellationException) { fail(what) }

    @Test fun refusedSteeringMovesTheWholeLineToTheExistingOutbox() = runBlocking {
        open(online = true)
        val refusal = kotlinx.coroutines.CompletableDeferred<Unit>()
        var attempts = 0
        val chat = ChatSession("token", "team", "chat", aiAllowed = { true }, readBypass = { _, _ -> false },
            readDetail = { _, _, _ -> AgentConversationDetail(agentRuntime = "openab", isOwner = true, canRespondToRun = true,
                runtimeState = JsonValue.parse("""{"schemaVersion":2,"actions":{"reply":false,"send":false,"steer":true}}""")) },
            steerRuntime = { _, _, _, _ ->
                attempts++
                refusal.await()
                throw ai.nuphos.android.data.AgentChatApi.Conflict.Other("runtime_steering_unavailable", "Unavailable", 409)
            })
        try {
            chat.load()
            until("can steer") { chat.offline!!.supported && chat.canEnqueueSteering && chat.loaded }
            assertTrue(chat.send("first"))
            until("steering") { attempts == 1 }
            assertTrue(chat.send("second"))
            hub.connection(false)
            refusal.complete(Unit)
            until("saved") { chat.queued.isEmpty() && chat.offline!!.sends.size == 2 }
            val saved = chat.offline!!.sends
            assertEquals(listOf("first", "second"), saved.map { it.text })
            assertFalse(chat.steeringRetryRequired)
            hub.connection(true)
            until("sent") { posts.size == 2 && chat.offline!!.sends.isEmpty() }
            assertEquals(1, attempts)
            assertEquals(saved.map { it.id }, posts.map { it["messages"]!!.get(0)!!["id"]!!.stringValue })
            assertTrue(posts.all { it["sendOnce"]?.boolValue == true })
        } finally { chat.disposeForConsent() }
    }

    @Test fun withoutAConnectionTheMessageWaitsHereAndGoesOnceItIsBack() = runBlocking {
        open(online = false)
        val chat = chat().also { it.load() }
        try {
            val file = ComposerAttachment(name = "notes.txt", kind = ComposerAttachment.Kind.File("notes".toByteArray(), "text/plain"))
            assertTrue(chat.canSubmit)
            assertTrue(chat.send(ComposerSubmission("first", listOf(file))))
            assertTrue(chat.send(ComposerSubmission("second")))
            until("both are kept") { chat.offline!!.sends.size == 2 }
            assertEquals(listOf("first", "second"), chat.offline!!.sends.map { it.text })
            assertEquals(listOf("notes.txt"), chat.offline!!.sends.first().files.map { it.name })
            assertTrue("not in the transcript yet", chat.messages.isEmpty())
            val ids = chat.offline!!.sends.map { it.id }
            hub.connection(true)
            until("both went") { posts.size == 2 && chat.offline!!.sends.isEmpty() }
            assertEquals(ids, posts.map { it["messages"]!!.get(0)!!["id"]!!.stringValue })
            assertEquals("the turn never takes the message's id", ids.map { "$it-turn" }, posts.map { it["streamId"]!!.stringValue })
            assertTrue(posts.all { it["sendOnce"]?.boolValue == true && it["id"]?.stringValue == "chat" && it["teamId"]?.stringValue == "team" })
            assertNotNull("the first one creates the conversation", posts[0]["permissionMode"]?.stringValue)
            assertNull(posts[1]["permissionMode"]?.stringValue)
            assertEquals(2, chat.offline!!.delivered)
            assertTrue(direct.isEmpty())
        } finally { chat.disposeForConsent() }
    }

    @Test fun aSendWhoseAnswerIsLostGoesAgainWithTheSameId() = runBlocking {
        open(online = true)
        val chat = chat { flow { throw IOException("reset") } }.also { it.load() }
        try {
            assertTrue(chat.send(ComposerSubmission("hello")))
            until("it went again") { posts.isNotEmpty() && chat.offline!!.sends.isEmpty() }
            val first = JsonValue.parse(direct.single())!!
            assertNull("the usual send stays as it is", first["sendOnce"])
            assertEquals(first["messages"]!!.arrayValue!!.last()["id"]!!.stringValue, posts.single()["messages"]!!.get(0)!!["id"]!!.stringValue)
            assertEquals(first["streamId"]!!.stringValue, posts.single()["streamId"]!!.stringValue)
            assertNull(chat.error)
            assertFalse(chat.isStreaming)
        } finally { chat.disposeForConsent() }
    }

    @Test fun anOlderServerKeepsTodaysBehaviour() = runBlocking {
        support = OfflineSupport()
        open(online = true)
        val chat = chat { flow { throw IOException("reset") } }.also { it.load() }
        try {
            hub.connection(false)
            assertFalse(chat.offline!!.keeps(true))
            assertTrue(chat.send(ComposerSubmission("hello")))
            until("the usual send ran") { direct.isNotEmpty() }
            delay(50)
            assertTrue(posts.isEmpty() && chat.offline!!.sends.isEmpty())
        } finally { chat.disposeForConsent() }
    }

    @Test fun aConversationKeepsAtMostTwentyMessages() = runBlocking {
        open(online = false)
        val chat = chat().also { it.load() }
        try {
            repeat(OfflineChat.MAX_SENDS) { assertTrue(chat.send(ComposerSubmission("m$it"))) }
            until("all are kept") { chat.offline!!.sends.size == OfflineChat.MAX_SENDS }
            assertFalse("the text stays in the composer", chat.send(ComposerSubmission("one more")))
        } finally { chat.disposeForConsent() }
    }

    @Test fun tryNowSendsAnOldMessageAndCancelErasesOne() = runBlocking {
        val outbox = OfflineOutbox(folder.root)
        val body = JsonValue.obj("messages" to JsonValue.arr(JsonValue.obj("id" to JsonValue.Str("old"))))
        outbox.update("origin|ana") { it.copy(sends = listOf(
            KeptSend("old", "team", "chat", "old", body, since = 0),
            KeptSend("other", "team", "chat-2", "other", body, since = 0, first = true),
        )) }
        open(online = true)
        val chat = OfflineSends.chat("token", "team", "chat")!!
        until("too old to go by itself") { chat.sends.singleOrNull()?.state == KeptState.Failed }
        assertTrue(posts.isEmpty())
        assertEquals(listOf("chat-2"), OfflineSends.newChats("token", "team").map { it.sessionId })
        OfflineSends.newChats("token", "team").single().cancel("other")
        chat.tryNow("old")
        until("it went") { chat.sends.isEmpty() }
        assertEquals(1, posts.size)
        assertTrue(OfflineSends.newChats("token", "team").isEmpty())
    }

    @Test fun anotherAccountOrTeamSeesNothing() = runBlocking {
        open(online = false)
        val chat = chat().also { it.load() }
        assertTrue(chat.send(ComposerSubmission("mine")))
        until("kept") { chat.offline!!.sends.size == 1 }
        chat.disposeForConsent()
        assertTrue(OfflineSends.chat("token", "team-2", "chat")!!.sends.isEmpty())
        account = OfflineAccount("origin|bia", "token-bia")
        hub.inUse("token-bia", "team")
        hub.connection(true)
        delay(50)
        assertTrue(OfflineSends.chat("token-bia", "team", "chat")!!.sends.isEmpty())
        assertTrue(posts.isEmpty())
        OfflineSends.forget("origin|ana")
        assertTrue(OfflineOutbox(folder.root).read("origin|ana").sends.isEmpty())
    }
}
