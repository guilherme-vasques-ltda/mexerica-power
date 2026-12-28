package ai.nuphos.android.mexerica.replyfailure

import android.app.Application
import android.os.Looper
import ai.nuphos.android.data.BackendOrigin
import ai.nuphos.android.data.Http
import ai.nuphos.android.mexerica.approvaldefault.ApprovalDefault
import ai.nuphos.android.model.PermissionMode
import ai.nuphos.android.model.Team
import ai.nuphos.android.session.AgentStore
import ai.nuphos.android.session.AiAccess
import ai.nuphos.android.session.ChannelSession
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.atomic.AtomicInteger
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.runBlocking
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** What opening a chat asks the server before its messages, with the app's own store, chats and requests over a synthetic server. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36], application = Application::class)
class ReplyFailureOpenChatTest {
    // A server of its own for every test: what the app learned from one never reaches the next.
    private val number = numbers.incrementAndGet()
    private val token = "synthetic-$number"
    private val requests = CopyOnWriteArrayList<String>()
    private lateinit var client: OkHttpClient
    @Volatile private var capabilities = """{"channelReplyFailures":true,"catastropheGuard":1}"""
    @Volatile private var code = 200

    @Before fun before() {
        client = Http.client
        Http.client = OkHttpClient.Builder().addInterceptor { chain ->
            val url = chain.request().url
            val asked = url.encodedPath == "/agent/bots/capabilities"
            requests += "${url.host} ${url.encodedPath} ${url.queryParameter("replyFailures") ?: "-"}"
            Thread.sleep(20)
            Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(if (asked) code else 200).message("fixture")
                .body((if (asked) capabilities else """{"messages":[],"agents":[]}""").toResponseBody(Http.jsonMedia)).build()
        }.build()
        BackendOrigin.bind(token, "https://server-$number.example.test")
        AiAccess.activate(token)
        AiAccess.grant(token)
    }

    @After fun after() {
        AiAccess.clear()
        Http.client = client
    }

    private fun chat(id: String, token: String = this.token) =
        ChannelSession("team", id, "Chat", ChannelSession.Api(token, "team", id))

    /** The questions about the server and the reads of messages, in the order they went out. */
    private fun sent(from: Int = 0) = requests.drop(from).mapNotNull {
        val (_, path, asks) = it.split(" ")
        when {
            path == "/agent/bots/capabilities" -> "capabilities"
            path.matches(Regex("/agent/conversations/chat-[a-z]+")) -> "${path.substringAfterLast('/')} $asks"
            else -> null
        }
    }

    private fun home(): AgentStore = AgentStore(token, RuntimeEnvironment.getApplication()).also { store ->
        store.acceptMemberships(listOf(Team("team", "Team")), "team")
        until { store.approvalDefault.guarded }
    }

    private fun until(condition: () -> Boolean) {
        val end = System.nanoTime() + 10_000_000_000
        while (!condition()) { shadowOf(Looper.getMainLooper()).idle(); Thread.sleep(1); check(System.nanoTime() < end) { requests.toString() } }
    }

    @Test fun homeAlreadyKnowsSoTheFirstChatGoesStraightToItsMessages() = runBlocking {
        val store = home()
        val from = requests.size
        assertTrue(store.channelSession("chat-a")!!.refresh())
        assertEquals(listOf("chat-a include"), sent(from))
        store.disposeForConsent()
    }

    @Test fun twoChatsAskTheServerOnce() = runBlocking {
        for (id in listOf("chat-a", "chat-b")) assertTrue(chat(id).refresh())
        assertEquals(listOf("capabilities", "chat-a include", "chat-b include"), sent())
    }

    @Test fun twoChatsOpenedTogetherWaitForTheOneAnswer() = runBlocking {
        listOf("chat-a", "chat-b").map { id -> async { chat(id).refresh() } }.awaitAll()
        assertEquals("capabilities", sent().first())
        assertEquals(listOf("capabilities", "chat-a include", "chat-b include"), sent().sorted())
    }

    @Test fun anotherServerIsAskedForItself() = runBlocking {
        chat("chat-a").refresh()
        val other = "$token-other"
        BackendOrigin.bind(other, "https://other-$number.example.test")
        capabilities = "{}"
        chat("chat-b", other).refresh()
        // The same server under another sign-in is the same server.
        val again = "$token-again"
        BackendOrigin.bind(again, "https://server-$number.example.test")
        chat("chat-c", again).refresh()
        assertEquals(listOf("capabilities", "chat-a include", "capabilities", "chat-b -", "chat-c include"), sent())
    }

    @Test fun aFullAccessTurnStillAsksTheServerWhateverIsKept() = runBlocking {
        val store = home()
        store.approvalDefault.dismissNotice()
        chat("chat-a").refresh()
        assertEquals(PermissionMode.Bypass, store.approvalDefault.confirm())
        var from = requests.size
        // The server no longer checks destructive commands: only a new answer can say so.
        capabilities = """{"channelReplyFailures":true}"""
        assertEquals(PermissionMode.Auto, store.approvalDefault.confirm())
        assertEquals(1, requests.drop(from).count { it.contains(ApprovalDefault.CAPABILITIES_PATH) })
        from = requests.size
        code = 500
        assertEquals("no answer asks first", PermissionMode.Auto, store.approvalDefault.confirm())
        assertEquals(listOf("capabilities"), sent(from))
        store.disposeForConsent()
    }

    private companion object { val numbers = AtomicInteger() }
}
