package ai.nuphos.android.mexerica.compact

import ai.nuphos.android.NuphosApplication
import ai.nuphos.android.R
import ai.nuphos.android.data.Http
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.data.ShareDraftStore
import ai.nuphos.android.data.TokenStore
import ai.nuphos.android.data.TransferDownloadGroup
import ai.nuphos.android.model.AgentConversation
import ai.nuphos.android.model.AgentConversationDetail
import ai.nuphos.android.model.ChannelAgent
import ai.nuphos.android.model.ComposerAttachment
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
import android.os.Looper
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import androidx.test.core.app.ApplicationProvider
import java.io.File
import java.util.concurrent.CopyOnWriteArrayList
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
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
import org.robolectric.shadows.ShadowToast

/** `/compact` typed and sent in the real chat screen, over a fake chat and a fake server (MEP-1981). */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36], application = Application::class, qualifiers = "en-rUS-w411dp-h891dp-port-xhdpi")
class CompactScreenTest {
    @get:Rule val compose = createComposeRule()
    private val context: Context = ApplicationProvider.getApplicationContext()
    private val team = Team("aaaaaaaaaaaaaaaaaaaaaaaa", "Fixture")
    private val posts = mutableListOf<String>()
    private val compactions = CopyOnWriteArrayList<String>()
    private val bodies = CopyOnWriteArrayList<String>()
    @Volatile private var answer = "compacted"
    private lateinit var previous: OkHttpClient
    private lateinit var store: AgentStore

    private inner class FakeChat : ChannelSession.Transport {
        override suspend fun detail(tail: Int): AgentConversationDetail = Http.json.decodeFromString(
            """{"kind":"channel","title":"Release","transcriptUpdatedAt":"t1","messageCount":1,"activitySeq":1,"messages":[{"id":"m1","role":"user","metadata":{"version":1,"sender":{"type":"user","id":"d","displayName":"D"},"sentAt":"2026-11-03T09:20:00Z"},"parts":[{"type":"text","text":"hi"}]}]}""")
        override suspend fun agents() = emptyList<ChannelAgent>()
        override suspend fun attachment(groupId: String): TransferDownloadGroup = error("Not read here")
        override suspend fun upload(attachments: List<ComposerAttachment>): String = error("Not sent here")
        override suspend fun post(text: String, id: String, upload: String?, replyTo: String?) { posts += text }
        override suspend fun runtimeOnline(runtimeId: String, wake: Boolean) = true
        override suspend fun pending() = emptyList<AgentConversation>()
        override suspend fun answer(sessionId: String, requestId: String, answer: JsonValue) = Unit
    }

    @Before fun before() {
        previous = Http.client
        Http.client = OkHttpClient.Builder().addInterceptor { chain ->
            val url = chain.request().url
            val compaction = url.encodedPath.endsWith("/compact")
            val sent = if (compaction) Buffer().also { chain.request().body?.writeTo(it) }.readUtf8() else ""
            if (compaction) {
                compactions += "${chain.request().method} ${url.encodedPath}?${url.query}"
                bodies += sent
            }
            val result = if ("signed" in sent) "renewed" else answer
            val body = if (compaction) "  {\"results\":[{\"sessionId\":\"b\",\"title\":\"Nina\",\"result\":\"$result\",\"renewal\":\"signed\"}]}" else "{}"
            Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(200).message("fixture")
                .body(body.toResponseBody(Http.jsonMedia)).build()
        }.build()
        AiAccess.activate(TOKEN)
        AiAccess.grant(TOKEN)
        // An app object that is never started stands in for the app's own, holding only its drafts.
        val app = NuphosApplication()
        ContextWrapper::class.java.getDeclaredMethod("attachBaseContext", Context::class.java)
            .apply { isAccessible = true }.invoke(app, context)
        val shares = IncomingShares(ShareDraftStore(File(context.noBackupFilesDir, "compact-screen")))
        NuphosApplication::class.java.getDeclaredField("incomingShares").apply { isAccessible = true }.set(app, shares)
        val auth = AuthSession(ApplicationProvider.getApplicationContext<Application>(), TokenStore(context))
        auth.adoptSynthetic(TOKEN, NuphosUser(id = "me", email = "me@example.test", name = "Me"))
        store = AgentStore(TOKEN, context)
        store.acceptMemberships(listOf(team), team.id)
        val session = ChannelSession(team.id, CHAT, "Release", FakeChat())
        @Suppress("UNCHECKED_CAST")
        val kept = AgentStore::class.java.getDeclaredField("channelSessions").apply { isAccessible = true }
            .get(store) as MutableMap<Pair<String, String>, ChannelSession>
        kept[team.id to CHAT] = session
        compose.setContent {
            val outer = LocalContext.current
            val shell = remember(outer) { object : ContextWrapper(outer) { override fun getApplicationContext() = app } }
            NuphosTheme(darkTheme = false) {
                CompositionLocalProvider(LocalContext provides shell, LocalAgentStore provides store, LocalAuthSession provides auth) {
                    ChannelScreen(CHAT, onBack = {}, onLink = {})
                }
            }
        }
        until { shares.ready.value }
        val bound = CoroutineScope(Dispatchers.IO).launch { shares.bindAccount("me") }
        until { bound.isCompleted && session.loaded && compose.onAllNodesWithText("hi").fetchSemanticsNodes().isNotEmpty() }
    }

    @After fun after() {
        compose.runOnIdle { store.disposeForConsent() }
        Http.client = previous
        AiAccess.revoke()
    }

    /** Also runs what the app posted to its main thread, which the test clock leaves waiting. */
    private fun until(condition: () -> Boolean) = compose.waitUntil(10_000) {
        shadowOf(Looper.getMainLooper()).idle()
        condition()
    }

    private fun typed() = compose.onNode(hasSetTextAction()).fetchSemanticsNode().config.getOrNull(SemanticsProperties.EditableText)?.text.orEmpty()

    private fun say(text: String) {
        compose.onNode(hasSetTextAction()).performClick().performTextInput(text)
        until { typed() == text }
        compose.onNodeWithContentDescription("Send").performClick()
    }

    private fun waitForNotice(text: Int) = until { ShadowToast.getTextOfLatestToast() == context.getString(text) }

    @Test fun theCommandCompactsAndNothingIsPosted() {
        say("/compact")
        waitForNotice(R.string.mexerica_compact_done)
        assertEquals(listOf("POST /agent/conversations/$CHAT/compact?teamId=${team.id}"), compactions)
        assertTrue(posts.isEmpty())
        assertEquals("", typed())
        assertTrue(compose.onAllNodesWithText("/compact").fetchSemanticsNodes().isEmpty())
    }

    @Test fun aNewSessionIsAskedAboutAndOnlyAYesStartsIt() {
        answer = "confirm"
        val title = context.getString(R.string.mexerica_compact_confirm_title)
        fun ask() {
            say("/compact")
            until { compose.onAllNodesWithText(title).fetchSemanticsNodes().isNotEmpty() }
        }
        ask()
        compose.onNodeWithTag("compact-keep").performClick()
        waitForNotice(R.string.mexerica_compact_unchanged)
        assertEquals(listOf("{}"), bodies)
        ask()
        compose.onNodeWithText(context.getString(R.string.mexerica_compact_confirm_body)).assertIsDisplayed()
        compose.onNodeWithTag("compact-confirm").performClick()
        waitForNotice(R.string.mexerica_compact_renewed)
        assertEquals(listOf("{}", "{}", "{\"renew\":[\"signed\"]}"), bodies)
        assertTrue(posts.isEmpty())
        assertTrue(compose.onAllNodesWithText(title).fetchSemanticsNodes().isEmpty())
    }

    @Test fun moreTextStaysInTheComposer() {
        say("/compact keep the plan")
        waitForNotice(R.string.mexerica_compact_alone)
        assertEquals("/compact keep the plan", typed())
        assertTrue(posts.isEmpty() && compactions.isEmpty())
    }

    @Test fun anotherMessageIsPosted() {
        say("ship it")
        until { posts.isNotEmpty() }
        assertEquals(listOf("ship it"), posts)
        assertTrue(compactions.isEmpty())
    }

    private companion object {
        const val TOKEN = "fixture-compact-screen"
        const val CHAT = "chat-release"
    }
}
