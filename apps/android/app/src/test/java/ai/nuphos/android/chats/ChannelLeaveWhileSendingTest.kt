package ai.nuphos.android.chats

import ai.nuphos.android.NuphosApplication
import ai.nuphos.android.R
import ai.nuphos.android.data.Http
import ai.nuphos.android.data.NuphosApi
import ai.nuphos.android.data.ShareDraftStore
import ai.nuphos.android.data.TokenStore
import ai.nuphos.android.data.TransferDownloadGroup
import ai.nuphos.android.model.AgentConversationDetail
import ai.nuphos.android.model.ChannelAgent
import ai.nuphos.android.model.ComposerAttachment
import ai.nuphos.android.model.ComposerSubmission
import ai.nuphos.android.model.NuphosUser
import ai.nuphos.android.model.Team
import ai.nuphos.android.session.AgentStore
import ai.nuphos.android.session.AiAccess
import ai.nuphos.android.session.AuthSession
import ai.nuphos.android.session.ChannelSession
import ai.nuphos.android.session.IncomingShares
import ai.nuphos.android.ui.LocalAgentStore
import ai.nuphos.android.ui.LocalAuthSession
import ai.nuphos.android.ui.chats.ChannelScreen
import ai.nuphos.android.ui.theme.NuphosTheme
import android.app.Application
import android.content.Context
import android.content.ContextWrapper
import android.content.res.Configuration
import android.os.Looper
import androidx.compose.material3.Text
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.key
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import androidx.navigation.NavHostController
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import androidx.test.core.app.ApplicationProvider
import java.io.File
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** The real chat screen and composer over a fake chat: a message on its way survives leaving the screen. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36], application = Application::class, qualifiers = "en-rUS-w411dp-h891dp-port-xhdpi")
class ChannelLeaveWhileSendingTest {
    @get:Rule val compose = createComposeRule()
    private val context: Context = ApplicationProvider.getApplicationContext()
    private val teamA = Team("aaaaaaaaaaaaaaaaaaaaaaaa", "Fixture A")
    private val teamB = Team("bbbbbbbbbbbbbbbbbbbbbbbb", "Fixture B")
    private val chat = FakeChat()
    private lateinit var previous: OkHttpClient
    private lateinit var app: NuphosApplication
    private lateinit var auth: AuthSession
    private lateinit var store: AgentStore
    private lateinit var session: ChannelSession
    private lateinit var nav: NavHostController

    private class FakeChat : ChannelSession.Transport {
        val upload = CompletableDeferred<Unit>()
        var online = CompletableDeferred(true)
        val uploads = mutableListOf<List<String>>()
        val posts = mutableListOf<Pair<String, String?>>()
        var failPost = false
        override suspend fun detail(tail: Int): AgentConversationDetail = Http.json.decodeFromString(
            """{"kind":"channel","title":"Release","transcriptUpdatedAt":"t1","messageCount":1,"activitySeq":1,"messages":[{"id":"m1","role":"user","metadata":{"version":1,"sender":{"type":"user","id":"d","displayName":"D"},"sentAt":"2026-11-03T09:20:00Z"},"parts":[{"type":"text","text":"hi"}]}]}""")
        override suspend fun agents() = emptyList<ChannelAgent>()
        override suspend fun attachment(groupId: String): TransferDownloadGroup = error("Not read here")
        override suspend fun upload(attachments: List<ComposerAttachment>): String {
            uploads += attachments.map { it.name }
            upload.await()
            return "64b5f1c2e4b0a1d2c3e4f5a9"
        }
        override suspend fun post(text: String, id: String, upload: String?, replyTo: String?) {
            if (failPost) throw NuphosApi.Failure.Http(500, "Synthetic post failure")
            posts += text to upload
        }
        override suspend fun runtimeOnline(runtimeId: String, wake: Boolean) = online.await()
        override suspend fun pending() = emptyList<ai.nuphos.android.model.AgentConversation>()
        override suspend fun answer(sessionId: String, requestId: String, answer: ai.nuphos.android.data.JsonValue) = Unit
    }

    @Before fun before() {
        previous = Http.client
        Http.client = OkHttpClient.Builder().addInterceptor { chain ->
            Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(200).message("fixture")
                .body("{}".toResponseBody(Http.jsonMedia)).build()
        }.build()
        AiAccess.activate(TOKEN)
        AiAccess.grant(TOKEN)
        // An app object that is never started stands in for the app's own, holding only its drafts.
        app = NuphosApplication()
        ContextWrapper::class.java.getDeclaredMethod("attachBaseContext", Context::class.java)
            .apply { isAccessible = true }.invoke(app, context)
        val shares = IncomingShares(ShareDraftStore(File(context.noBackupFilesDir, "leave-while-sending")))
        NuphosApplication::class.java.getDeclaredField("incomingShares").apply { isAccessible = true }.set(app, shares)
        auth = AuthSession(ApplicationProvider.getApplicationContext<Application>(), TokenStore(context))
        auth.adoptSynthetic(TOKEN, NuphosUser(id = "me", email = "me@example.test", name = "Me"))
        store = AgentStore(TOKEN, context)
        store.acceptMemberships(listOf(teamA, teamB), teamA.id)
        session = ChannelSession(teamA.id, CHAT, "Release", chat)
        @Suppress("UNCHECKED_CAST")
        val kept = AgentStore::class.java.getDeclaredField("channelSessions").apply { isAccessible = true }
            .get(store) as MutableMap<Pair<String, String>, ChannelSession>
        kept[teamA.id to CHAT] = session
        compose.setContent {
            val outer = LocalContext.current
            val shell = remember(outer) { object : ContextWrapper(outer) { override fun getApplicationContext() = app } }
            NuphosTheme(darkTheme = false) {
                CompositionLocalProvider(LocalContext provides shell, LocalAgentStore provides store, LocalAuthSession provides auth) {
                    // A turned screen can lay the app out anew: the chat is built again with it.
                    key(LocalConfiguration.current.orientation) {
                        nav = rememberNavController()
                        NavHost(nav, "chat") {
                            composable("home") { Text("Home page") }
                            composable("chat") { ChannelScreen(CHAT, onBack = {}, onLink = {}) }
                            composable("task") { Text("Task page") }
                        }
                    }
                }
            }
        }
        until { shares.ready.value }
        val bound = CoroutineScope(Dispatchers.IO).launch { shares.bindAccount("me") }
        until { bound.isCompleted && session.loaded && compose.onAllNodesWithText("hi").fetchSemanticsNodes().isNotEmpty() }
    }

    @After fun after() {
        chat.upload.cancel()
        compose.runOnIdle { store.disposeForConsent() }
        Http.client = previous
        AiAccess.revoke()
    }

    /** Also runs what the app posted to its main thread, which the test clock leaves waiting. */
    private fun until(condition: () -> Boolean) = compose.waitUntil(10_000) {
        shadowOf(Looper.getMainLooper()).idle()
        condition()
    }

    private fun sendWithPhoto(text: String = "Ship it") {
        val before = chat.uploads.size
        val photo = ComposerAttachment(name = "crash.png", kind = ComposerAttachment.Kind.Image(byteArrayOf(1)))
        compose.runOnIdle { session.shared = ComposerSubmission(text, listOf(photo)) }
        until { session.shared == null }
        compose.onNodeWithContentDescription("Send").assertIsEnabled().performClick()
        until { chat.uploads.size > before }
    }

    private fun waitForText(text: String) =
        until { compose.onAllNodesWithText(text).fetchSemanticsNodes().isNotEmpty() }

    private fun openTask() { compose.runOnIdle { nav.navigate("task") }; waitForText("Task page") }

    private fun leave() {
        compose.runOnIdle { nav.navigate("home") { popUpTo("chat") { inclusive = true } } }
        waitForText("Home page")
    }

    private fun finishUpload() { compose.runOnIdle { chat.upload.complete(Unit) } }

    private fun assertPosted() {
        until { chat.posts.isNotEmpty() }
        compose.waitForIdle()
        assertEquals(listOf<Pair<String, String?>>("Ship it" to "64b5f1c2e4b0a1d2c3e4f5a9"), chat.posts)
        assertEquals(1, chat.uploads.size)
        assertNull(session.unsent)
    }

    @Test fun goingBackKeepsSending() {
        sendWithPhoto()
        leave()
        assertEquals("Still on its way after Back", 1, session.sending.size)
        finishUpload()
        assertPosted()
    }

    @Test fun aTaskOpenedOverTheChatKeepsSending() {
        sendWithPhoto()
        openTask()
        finishUpload()
        assertPosted()
        compose.runOnIdle { nav.popBackStack() }
        waitForText("hi")
    }

    @Test fun turningTheScreenKeepsSending() {
        sendWithPhoto()
        compose.runOnIdle { RuntimeEnvironment.setQualifiers("+w891dp-h411dp-land") }
        until { context.resources.configuration.orientation == Configuration.ORIENTATION_LANDSCAPE }
        compose.waitForIdle()
        finishUpload()
        assertPosted()
    }

    @Test fun aFailureWhileAwayGivesTheMessageBackToSendAgain() {
        chat.failPost = true
        sendWithPhoto()
        openTask()
        finishUpload()
        until { session.unsent != null }
        compose.runOnIdle { nav.popBackStack() }
        waitForText(context.getString(R.string.chats_send_failed_title))
        compose.onNodeWithText(context.getString(R.string.chats_ok)).performClick()
        // Text and photo are back in the composer, and Send tries again.
        until { session.unsent == null }
        compose.onNode(hasSetTextAction()).assertExists()
        waitForText("Ship it")
        chat.failPost = false
        compose.onNodeWithContentDescription("Send").assertIsEnabled().performClick()
        until { chat.posts.isNotEmpty() }
        assertEquals(listOf<Pair<String, String?>>("Ship it" to "64b5f1c2e4b0a1d2c3e4f5a9"), chat.posts)
        assertEquals(listOf(listOf("crash.png"), listOf("crash.png")), chat.uploads)
    }

    @Test fun severalFailuresWhileAwayAllComeBack() {
        chat.failPost = true
        sendWithPhoto("First")
        sendWithPhoto("Second")
        openTask()
        finishUpload()
        until { session.sending.isEmpty() }
        assertEquals("First\n\nSecond", session.unsent?.text)
        assertEquals(2, session.unsent?.attachments?.size)
    }

    @Test fun aPostWaitingForTheComputerGoesOutAfterBack() {
        chat.online = CompletableDeferred()
        compose.runOnIdle {
            assertTrue(session.send(ComposerSubmission("Ship it"), "me", "Me", null, store.workScope, waking = ChannelSession.BoxWake("local_rt")))
        }
        until { session.wakingPostId != null }
        leave()
        assertTrue(chat.posts.isEmpty())
        compose.runOnIdle { chat.online.complete(true) }
        until { chat.posts.isNotEmpty() }
        assertEquals(listOf<Pair<String, String?>>("Ship it" to null), chat.posts)
    }

    @Test fun openingManyChatsKeepsTheOneStillSending() {
        sendWithPhoto()
        openTask()
        compose.runOnIdle {
            repeat(30) { store.channelSession("other-$it") }
            assertSame(session, store.channelSession(CHAT))
        }
    }

    @Test fun anotherWorkspaceNeverTakesTheMessage() {
        sendWithPhoto()
        compose.runOnIdle { store.select(teamB) }
        compose.waitForIdle()
        finishUpload()
        // It still goes to the chat and workspace it was written in, and only there.
        assertPosted()
        assertEquals(teamA.id, session.teamId)
        compose.runOnIdle {
            assertTrue("The other workspace has its own chat", store.channelSession(CHAT) !== session)
            assertTrue(store.channelSession(CHAT)!!.sending.isEmpty())
        }
    }

    @Test fun aFailureIsKeptForItsOwnWorkspace() {
        chat.failPost = true
        sendWithPhoto()
        compose.runOnIdle { store.select(teamB) }
        finishUpload()
        until { session.unsent != null }
        compose.runOnIdle {
            assertNull(store.channelSession(CHAT)!!.unsent)
            store.select(teamA)
            assertEquals("Ship it", store.channelSession(CHAT)!!.unsent?.text)
        }
    }

    @Test fun signingOutStopsTheMessage() {
        sendWithPhoto()
        leave()
        compose.runOnIdle { AiAccess.revoke(); store.disposeForConsent() }
        finishUpload()
        compose.waitForIdle()
        assertTrue("Nothing goes out for an account that left", chat.posts.isEmpty())
        assertTrue(session.sending.isEmpty())
        assertNull(session.unsent)
    }

    private companion object {
        const val TOKEN = "fixture-leave-while-sending"
        const val CHAT = "chat-release"
    }
}
