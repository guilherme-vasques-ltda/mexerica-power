// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.chats

import ai.nuphos.android.NuphosApplication
import ai.nuphos.android.data.Http
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.data.NuphosApi
import ai.nuphos.android.data.ShareDraftStore
import ai.nuphos.android.data.TokenStore
import ai.nuphos.android.data.TransferDownloadGroup
import ai.nuphos.android.mexerica.tapGuideLink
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
import ai.nuphos.android.session.ConversationLink
import ai.nuphos.android.session.IncomingShares
import ai.nuphos.android.session.OpenQuestions
import ai.nuphos.android.ui.LocalAgentStore
import ai.nuphos.android.ui.LocalAuthSession
import ai.nuphos.android.ui.chats.BotInboxPanel
import ai.nuphos.android.ui.chats.ChannelScreen
import ai.nuphos.android.ui.inbox.InboxPage
import ai.nuphos.android.ui.theme.NuphosTheme
import android.app.Application
import android.content.Context
import android.content.ContextWrapper
import android.os.Looper
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import androidx.navigation.compose.rememberNavController
import androidx.test.core.app.ApplicationProvider
import java.io.File
import java.util.concurrent.CopyOnWriteArrayList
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
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** A question's words after a refused send, in the Inbox, in the Bot's chat and in its panel: back on an ordinary one only. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36], application = Application::class, qualifiers = "en-rUS-w411dp-h891dp-port-xhdpi")
class UnsentAnswerTest {
    @get:Rule val compose = createComposeRule()
    private lateinit var previous: OkHttpClient
    private lateinit var store: AgentStore
    private lateinit var auth: AuthSession
    private lateinit var app: NuphosApplication
    private val context: Context = ApplicationProvider.getApplicationContext()
    private val team = Team("aaaaaaaaaaaaaaaaaaaaaaaa", "Fixture")
    private val sent = CopyOnWriteArrayList<String>()
    /** The server's next reply, held until the test lets it go. */
    @Volatile private var reply = CompletableDeferred<Unit>()
    @Volatile private var question = ""

    private fun rows() = listOf(Http.json.decodeFromString(AgentConversation.serializer(),
        """{"sessionId":"guide","title":"Guide","isOwner":true,"avatar":"05","inputRequests":[$question]}"""))

    private suspend fun refuse(answer: JsonValue): Nothing {
        sent += answer.toString()
        reply.await()
        throw NuphosApi.Failure.Http(503, "Synthetic refusal")
    }

    private inner class Listing : OpenQuestions.Source {
        override suspend fun pending() = rows()
        override suspend fun answer(sessionId: String, requestId: String, answer: JsonValue) = refuse(answer)
    }

    private inner class Chat : ChannelSession.Transport {
        override suspend fun detail(tail: Int): AgentConversationDetail = Http.json.decodeFromString(
            """{"kind":"channel","title":"Guide","faces":[{"id":"guide","name":"Guide","agent":{"avatar":"05"}}],"group":false,"questionsBotId":"guide","transcriptUpdatedAt":"t1","messageCount":1,"activitySeq":1,"messages":[{"id":"m1","role":"user","metadata":{"version":1,"sender":{"type":"user","id":"me","displayName":"Me"},"sentAt":"2026-11-03T09:20:00Z"},"parts":[{"type":"text","text":"hi"}]}]}""")
        override suspend fun agents() = emptyList<ChannelAgent>()
        override suspend fun attachment(groupId: String): TransferDownloadGroup = error("Not read here")
        override suspend fun upload(attachments: List<ComposerAttachment>) = error("Not sent here")
        override suspend fun post(text: String, id: String, upload: String?, replyTo: String?) = Unit
        override suspend fun runtimeOnline(runtimeId: String, wake: Boolean) = true
        override suspend fun pending() = rows()
        override suspend fun answer(sessionId: String, requestId: String, answer: JsonValue) = refuse(answer)
    }

    @Before fun before() {
        previous = Http.client
        Http.client = OkHttpClient.Builder().addInterceptor { chain ->
            Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(200).message("fixture")
                .body("{}".toResponseBody(Http.jsonMedia)).build()
        }.build()
        AiAccess.activate(TOKEN)
        AiAccess.grant(TOKEN)
        app = NuphosApplication()
        ContextWrapper::class.java.getDeclaredMethod("attachBaseContext", Context::class.java)
            .apply { isAccessible = true }.invoke(app, context)
        val shares = IncomingShares(ShareDraftStore(File(context.noBackupFilesDir, "unsent-answer")))
        NuphosApplication::class.java.getDeclaredField("incomingShares").apply { isAccessible = true }.set(app, shares)
        auth = AuthSession(ApplicationProvider.getApplicationContext<Application>(), TokenStore(context))
        auth.adoptSynthetic(TOKEN, NuphosUser(id = "me", email = "me@example.test", name = "Me"))
        store = AgentStore(TOKEN, context)
        store.acceptMemberships(listOf(team), team.id)
        CoroutineScope(Dispatchers.IO).launch { shares.bindAccount("me") }
    }

    @After fun after() {
        reply.complete(Unit)
        compose.runOnIdle { store.disposeForConsent() }
        Http.client = previous
        AiAccess.revoke()
    }

    private fun until(condition: () -> Boolean) = compose.waitUntil(10_000) {
        shadowOf(Looper.getMainLooper()).idle()
        condition()
    }
    private fun waitForTag(tag: String) = until { compose.onAllNodesWithTag(tag).fetchSemanticsNodes().isNotEmpty() }

    private fun show(content: @Composable () -> Unit) = compose.setContent {
        val outer = LocalContext.current
        val shell = remember(outer) { object : ContextWrapper(outer) { override fun getApplicationContext() = app } }
        NuphosTheme(darkTheme = false) {
            CompositionLocalProvider(LocalContext provides shell, LocalAgentStore provides store, LocalAuthSession provides auth, content = content)
        }
    }

    private fun session() = ChannelSession(team.id, CHAT, "Guide", Chat())

    /** Each place a card is answered in: opens it, and says how to come back to the card. */
    private enum class Place(val card: String) { Inbox("inbox-detail"), Chat("bot-question"), Panel("bot-question") }

    private lateinit var open: OpenQuestions
    private fun openIn(place: Place) {
        when (place) {
            Place.Inbox -> {
                open = OpenQuestions(Listing())
                show { InboxPage(open, rememberNavController(), allowed = { true }) }
            }
            Place.Chat -> {
                val session = session()
                open = session.open
                @Suppress("UNCHECKED_CAST")
                val kept = AgentStore::class.java.getDeclaredField("channelSessions").apply { isAccessible = true }
                    .get(store) as MutableMap<Pair<String, String>, ChannelSession>
                kept[team.id to CHAT] = session
                show { ChannelScreen(CHAT, onBack = {}, onLink = {}) }
            }
            Place.Panel -> {
                val session = session()
                open = session.open
                CoroutineScope(Dispatchers.Main).launch { session.refresh(force = true); session.refreshQuestions() }
                show { BotInboxPanel(session, emptyList(), Rect(0f, 0f, 300f, 80f), rememberCoroutineScope(), { true }, {}, {}, {}) }
            }
        }
        if (place == Place.Inbox) CoroutineScope(Dispatchers.Main).launch { open.refresh() }
        openCard(place)
    }

    private fun openCard(place: Place) {
        if (place == Place.Inbox) {
            until { compose.onAllNodesWithTag("inbox-detail").fetchSemanticsNodes().isEmpty() && compose.onAllNodesWithText("Which one?").fetchSemanticsNodes().isNotEmpty() }
            compose.onNodeWithText("Which one?").performClick()
        }
        waitForTag(place.card)
        compose.waitForIdle()
    }

    private val field get() = compose.onAllNodes(hasSetTextAction() and (hasAnyAncestor(hasTestTag("bot-question")) or hasAnyAncestor(hasTestTag("inbox-detail"))))
    private val words get() = field.fetchSemanticsNodes().firstNotNullOfOrNull { it.config.getOrNull(SemanticsProperties.EditableText)?.text }.orEmpty()

    /** Writes an answer, has it refused, and reads what the card then holds. */
    private fun afterARefusal(place: Place, text: String = "Pomar in spring"): String {
        if (field.fetchSemanticsNodes().isEmpty()) compose.onNodeWithTag("bot-question-other").performClick()
        field[0].performTextInput(text)
        assertEquals(text, words)
        val before = sent.size
        compose.onNodeWithTag("bot-question-send").performClick()
        until { sent.size > before }
        until { compose.onAllNodesWithTag(place.card).fetchSemanticsNodes().isEmpty() }
        reply.complete(Unit)
        until { open.failures.isNotEmpty() }
        reply = CompletableDeferred()
        openCard(place)
        waitForTag("bot-question-failure")
        return words
    }

    private fun ask(fields: String) { question = """{"id":"q","question":"Which one?","body":"Read the notes first.","options":["A","B"],$fields}""" }

    @Test fun anInboxLinkOpensTheConversationWithoutAnswering() {
        val link = ConversationLink(team.id, CHAT)
        question = """{"id":"q","question":"Which one?","body":"Read [the guide](${link.url}).","options":["A","B"],"category":"preference"}"""
        openIn(Place.Inbox)
        compose.onNodeWithText("the guide", substring = true, useUnmergedTree = true).tapGuideLink()
        compose.waitForIdle()
        assertEquals(link, app.conversationLinks.value.value?.destination)
        assertEquals(0, sent.size)
    }

    private fun comesBack(place: Place) {
        ask(""""category":"preference","revision":1""")
        openIn(place)
        assertEquals("Pomar in spring", afterARefusal(place))
    }
    @Test fun aPreferenceComesBackInTheInbox() = comesBack(Place.Inbox)
    @Test fun aPreferenceComesBackInTheChat() = comesBack(Place.Chat)
    @Test fun aPreferenceComesBackInThePanel() = comesBack(Place.Panel)

    private fun comesBackEmpty(place: Place, category: String) {
        ask(""""category":"$category","revision":1""")
        openIn(place)
        assertEquals("", afterARefusal(place))
        assertEquals("the second time too", "", afterARefusal(place))
    }
    @Test fun anApprovalComesBackEmptyInTheInbox() = comesBackEmpty(Place.Inbox, "approval")
    @Test fun anApprovalComesBackEmptyInTheChat() = comesBackEmpty(Place.Chat, "approval")
    @Test fun anApprovalComesBackEmptyInThePanel() = comesBackEmpty(Place.Panel, "approval")
    @Test fun aRiskComesBackEmptyInTheInbox() = comesBackEmpty(Place.Inbox, "risk_tradeoff")

    @Test fun aQuestionTheBotChangedComesBackEmpty() {
        ask(""""category":"preference","revision":1""")
        openIn(Place.Inbox)
        assertEquals("Pomar in spring", afterARefusal(Place.Inbox))
        ask(""""category":"preference","revision":2""")
        val read = CoroutineScope(Dispatchers.Main).launch { open.refresh() }
        until { read.isCompleted }
        compose.waitForIdle()
        assertEquals("", words)
    }

    /** Going from one question to another is not a send: what is typed waits, whatever the card. */
    @Test fun anApprovalLeftWithoutSendingKeepsItsWords() {
        ask(""""category":"approval","revision":1""")
        openIn(Place.Inbox)
        if (field.fetchSemanticsNodes().isEmpty()) compose.onNodeWithTag("bot-question-other").performClick()
        field[0].performTextInput("Not yet")
        compose.onNodeWithTag("inbox-back").performClick()
        openCard(Place.Inbox)
        assertEquals("Not yet", words)
    }

    private companion object {
        const val TOKEN = "fixture-unsent-answer"
        const val CHAT = "chat-guide"
    }
}
