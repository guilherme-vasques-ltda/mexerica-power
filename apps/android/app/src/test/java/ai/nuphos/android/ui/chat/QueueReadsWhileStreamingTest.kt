package ai.nuphos.android.ui.chat

import ai.nuphos.android.NuphosApplication
import ai.nuphos.android.data.Http
import ai.nuphos.android.data.TokenStore
import ai.nuphos.android.mexerica.MexericaQueue
import ai.nuphos.android.model.NuphosUser
import ai.nuphos.android.model.Team
import ai.nuphos.android.model.Words
import ai.nuphos.android.notifications.LocalNotifications
import ai.nuphos.android.notifications.PushNotifications
import ai.nuphos.android.session.AgentStore
import ai.nuphos.android.session.AiAccess
import ai.nuphos.android.session.AuthSession
import ai.nuphos.android.session.ChatSession
import ai.nuphos.android.session.IncomingShares
import ai.nuphos.android.ui.LocalAgentStore
import ai.nuphos.android.ui.LocalAuthSession
import ai.nuphos.android.ui.theme.NuphosTheme
import android.app.Application
import android.content.Context
import android.content.ContextWrapper
import android.os.Looper
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.navigation.compose.rememberNavController
import androidx.test.core.app.ApplicationProvider
import java.util.concurrent.atomic.AtomicInteger
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.BufferedSource
import okio.Pipe
import okio.buffer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** The real Task screen following a reply: when it reads the queue of waiting messages. It counts requests on the screen's own clock. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36], application = Application::class, qualifiers = "en-rUS-w411dp-h891dp-port-xhdpi")
class QueueReadsWhileStreamingTest {
    @get:Rule val compose = createComposeRule()
    private val context: Context = ApplicationProvider.getApplicationContext()
    private val team = Team("aaaaaaaaaaaaaaaaaaaaaaaa", "Fixture")
    private val previous = Http.client to Http.chatClient
    private val pipe = Pipe(1L shl 20)
    private val reply = pipe.sink.buffer()
    private val started = AtomicInteger()
    private val answered = AtomicInteger()
    @Volatile private var waiting = listOf("first", "second")
    @Volatile private var running = true
    private lateinit var store: AgentStore
    private lateinit var session: ChatSession

    private fun conversation() = """{"title":"Release","agentRuntime":"claude-code","isOwner":true,"canRespondToRun":true,"messageCount":2,""" +
        """"transcriptUpdatedAt":"t$running",${if (running) """"activeRun":{"streamId":"run"},""" else ""}""" +
        """"messages":[{"id":"u1","role":"user","parts":[{"type":"text","text":"hi"}]},{"id":"a1","role":"assistant","parts":[{"type":"text","text":"hello"}]}]}"""

    @Before fun open() {
        val client = OkHttpClient.Builder().addInterceptor { chain ->
            val path = chain.request().url.encodedPath
            val queue = path.endsWith("/queue")
            if (queue) started.incrementAndGet()
            val body = when {
                path == "/agent/chat" -> stream()
                queue -> json("""{"messages":[${waiting.joinToString(",") { """{"id":"$it","mine":true,"text":"$it"}""" }}]}""")
                path.endsWith("/conversations/task") -> json(conversation())
                else -> json("{}")
            }
            Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(200).message("fixture")
                .header("Content-Type", body.contentType().toString()).body(body).build().also { if (queue) answered.incrementAndGet() }
        }.build()
        Http.client = client
        Http.chatClient = client
        MexericaQueue.clearCache()
        AiAccess.activate(TOKEN)
        AiAccess.grant(TOKEN)
        val auth = AuthSession(ApplicationProvider.getApplicationContext<Application>(), TokenStore(context))
        auth.adoptSynthetic(TOKEN, NuphosUser(id = "me", email = "me@example.test", name = "Me"))
        store = AgentStore(TOKEN, context)
        store.acceptMemberships(listOf(team), team.id)
        session = store.session("task", "Release")
        val app = app(auth)
        compose.mainClock.autoAdvance = false
        compose.setContent {
            val outer = LocalContext.current
            val shell = remember(outer) {
                Words.context = outer
                object : ContextWrapper(outer) { override fun getApplicationContext() = app }
            }
            NuphosTheme(darkTheme = false) {
                CompositionLocalProvider(LocalContext provides shell, LocalAgentStore provides store, LocalAuthSession provides auth) {
                    ConversationScreen("task", fresh = false, onBack = {}, nav = rememberNavController())
                }
            }
        }
        until("the queue is shown") { frame(); session.loaded && shown() == waiting }
        say("""{"type":"start","messageId":"live"}""")
        say("""{"type":"text-start","id":"t"}""")
        until("the reply is followed") { frame(); session.isStreaming && session.messages.last().id != "a1" }
        settle()
    }

    @After fun close() {
        runCatching { reply.close() }
        compose.runOnIdle { store.disposeForConsent() }
        Http.client = previous.first
        Http.chatClient = previous.second
        Words.context = null
        AiAccess.revoke()
    }

    /** An app object that is never started, with what the screen reads from it. */
    private fun app(auth: AuthSession): NuphosApplication {
        val app = NuphosApplication()
        ContextWrapper::class.java.getDeclaredMethod("attachBaseContext", Context::class.java).apply { isAccessible = true }.invoke(app, context)
        fun set(name: String, value: Any) = NuphosApplication::class.java.getDeclaredField(name).also { it.isAccessible = true }.set(app, value)
        set("tokenStore", TokenStore(context))
        set("authSession", auth)
        set("incomingShares", IncomingShares())
        set("localNotifications", LocalNotifications(app, { "me" }, { true }))
        set("pushNotifications", PushNotifications(app))
        return app
    }

    private fun json(text: String): ResponseBody = text.toResponseBody(Http.jsonMedia)
    private fun stream(): ResponseBody {
        val source = pipe.source.buffer()
        return object : ResponseBody() {
            override fun contentType() = "text/event-stream".toMediaType()
            override fun contentLength() = -1L
            override fun source(): BufferedSource = source
        }
    }

    private fun say(frame: String) { reply.writeUtf8("data: $frame\n\n"); reply.flush() }
    private fun shown() = session.serverQueue.items.map { it.id }
    private fun frame(ms: Long = 16) = compose.mainClock.advanceTimeBy(ms)

    /** Lets the network and the main thread work; the screen's clock moves only when [condition] moves it. */
    private fun until(what: String, condition: () -> Boolean) {
        val deadline = System.nanoTime() + 20_000_000_000
        while (true) {
            shadowOf(Looper.getMainLooper()).idle()
            if (condition()) return
            check(System.nanoTime() < deadline) { "Timed out waiting until $what" }
            Thread.sleep(2)
        }
    }

    /** One frame, and every queue read it started answered. */
    private fun settle() {
        repeat(3) {
            frame()
            until("the queue reads are answered") { started.get() == answered.get() }
        }
    }

    private fun word(n: Int) {
        say("""{"type":"text-delta","id":"t","delta":"word$n "}""")
        until("word $n is on screen") { "word$n " in session.messages.last().text }
        settle()
    }

    @Test fun aGrowingReplyReadsTheQueueOnItsIntervalAndNotForEachWord() {
        val before = started.get()
        repeat(20) { word(it) } // under a second on the screen's clock
        assertTrue("20 words read the queue ${started.get() - before} times", started.get() - before <= 1)
        val quiet = started.get()
        repeat(3) { frame(3_000); settle() }
        assertEquals("the queue is still read every 3 s", 3, started.get() - quiet)
    }

    @Test fun aMessageSteeredIntoTheReplyLeavesTheQueueAtOnce() {
        word(1)
        waiting = listOf("second")
        say("""{"type":"data-steering","data":{"id":"s1","text":"first"}}""")
        until("the steered message is in the reply") { session.messages.last().parts.size > 1 }
        settle()
        assertEquals(listOf("second"), shown())
    }

    @Test fun theEndOfTheReplyReadsTheQueueAtOnce() {
        word(1)
        waiting = emptyList()
        running = false
        say("""{"type":"atlas-turn-complete"}""")
        say("""{"type":"atlas-stream-done"}""")
        until("the reply ended") { !session.isStreaming }
        settle()
        assertEquals(emptyList<String>(), shown())
    }

    private companion object { const val TOKEN = "queue-reads-fixture" }
}
