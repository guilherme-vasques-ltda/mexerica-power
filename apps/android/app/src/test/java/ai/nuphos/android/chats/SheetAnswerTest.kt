// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.chats

import ai.nuphos.android.data.Http
import ai.nuphos.android.data.TokenStore
import ai.nuphos.android.mexerica.tapGuideLink
import ai.nuphos.android.model.EntityRef
import ai.nuphos.android.model.InputRequest
import ai.nuphos.android.model.ResolvedEntity
import ai.nuphos.android.model.ToolCard
import ai.nuphos.android.session.AgentStore
import ai.nuphos.android.session.AiAccess
import ai.nuphos.android.session.AuthSession
import ai.nuphos.android.session.BotQuestion
import ai.nuphos.android.session.ChatSession
import ai.nuphos.android.ui.LocalAgentStore
import ai.nuphos.android.ui.LocalAuthSession
import ai.nuphos.android.ui.chat.TaskSummarySheet
import ai.nuphos.android.ui.chat.ToolCardView
import ai.nuphos.android.ui.chats.EntitySheet
import ai.nuphos.android.ui.theme.NuphosTheme
import android.app.Application
import android.os.Looper
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import androidx.test.core.app.ApplicationProvider
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** A question answered in a sheet: refused, its words are still there with why; an approval's never come back. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36], application = Application::class, qualifiers = "en-rUS-w411dp-h891dp-port-xhdpi")
class SheetAnswerTest {
    @get:Rule val compose = createComposeRule()
    private lateinit var previous: OkHttpClient
    private lateinit var store: AgentStore
    private lateinit var auth: AuthSession
    private val sent = CopyOnWriteArrayList<String>()
    /** Answers the server finished with. */
    private val answered = AtomicInteger()
    @Volatile private var status = 200
    /** Holds the server's reply until it is counted down. */
    @Volatile private var reply = CountDownLatch(0)
    private var closed = 0
    private val opened = mutableListOf<String>()
    private var shown by mutableStateOf<ResolvedEntity?>(null)

    private fun entity(id: String) = ResolvedEntity(EntityRef(EntityRef.Kind.decision, id), accessible = true,
        title = "Which title?", status = "pending", sessionId = "agent-guide")

    @Before fun before() {
        previous = Http.client
        Http.client = OkHttpClient.Builder().addInterceptor { chain ->
            val request = chain.request()
            val answers = request.method == "POST"
            if (answers) {
                sent += Buffer().also { request.body?.writeTo(it) }.readUtf8()
                reply.await(10, TimeUnit.SECONDS)
            }
            val code = if (answers) status else 200
            val body = when {
                code != 200 -> """{"error":{"code":"unavailable","message":"Synthetic refusal"}}"""
                answers -> """{"ok":true,"resolved":true}"""
                else -> LISTING
            }
            if (answers) answered.incrementAndGet()
            Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(code).message("fixture")
                .body(body.toResponseBody(Http.jsonMedia)).build()
        }.build()
        AiAccess.activate(TOKEN)
        AiAccess.grant(TOKEN)
        val app = ApplicationProvider.getApplicationContext<Application>()
        store = AgentStore(TOKEN, app)
        auth = AuthSession(app, TokenStore(app))
    }

    private fun show(content: @Composable () -> Unit) = compose.setContent {
        NuphosTheme(darkTheme = false) {
            CompositionLocalProvider(LocalAgentStore provides store, LocalAuthSession provides auth, content = content)
        }
    }

    /** The card a question named in a chat opens. */
    private fun fromAChat(id: String = "q1") {
        shown = entity(id)
        show { shown?.let { EntitySheet(it, TOKEN, "team", onOpenTask = {}, onLink = { opened += it }) { closed++; shown = null } } }
        waitForTag("bot-question")
    }

    /** The question [title] opened from its Task's summary. */
    private fun fromTheSummary(title: String) {
        val session = ChatSession(TOKEN, "team", "agent-guide")
        show { TaskSummarySheet(session, TOKEN, emptyList(), { true }, {}, { closed++ }, onLink = { opened += it }) }
        openRow(title)
    }

    private fun openRow(title: String) {
        until { !present("bot-question") && compose.onAllNodesWithText(title).fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithText(title).performClick()
        waitForTag("bot-question")
    }

    @After fun after() {
        reply.countDown()
        compose.runOnIdle { store.disposeForConsent() }
        Http.client = previous
        AiAccess.revoke()
    }

    private fun until(condition: () -> Boolean) = compose.waitUntil(10_000) {
        shadowOf(Looper.getMainLooper()).idle()
        condition()
    }

    private fun present(tag: String) = compose.onAllNodesWithTag(tag).fetchSemanticsNodes().isNotEmpty()
    private fun waitForTag(tag: String) = until { present(tag) }

    private fun answerInWords() {
        compose.onNodeWithTag("bot-question-other").performClick()
        compose.onNode(hasSetTextAction()).performTextInput("Pomar in spring")
        compose.onNodeWithTag("bot-question-send").performClick()
        until { sent.isNotEmpty() }
    }

    /** In a summary the card leaves while its answer is sent; a refusal before the next frame would leave it open. */
    private fun refusedOnceTheCardLeft() {
        status = 503
        reply = CountDownLatch(1)
        answerInWords()
        until { !present("bot-question") }
        reply.countDown()
    }

    @Test fun aLinkInAQuestionFromAChatUsesTheChatHandler() {
        fromAChat("q-link")
        checkLink()
    }

    @Test fun aLinkInAQuestionFromASummaryUsesTheChatHandler() {
        fromTheSummary("See the guide?")
        checkLink()
    }

    @Test fun aLinkInAMarkdownDocumentUsesTheChatHandler() {
        show { ToolCardView(ToolCard.Artifact("doc", "Guide", "markdown", BODY), onLink = { opened += it }) }
        compose.onNodeWithTag("artifact-card").performClick()
        checkLink()
    }

    private fun checkLink() {
        compose.onNodeWithText("the guide", substring = true, useUnmergedTree = true).tapGuideLink()
        compose.waitForIdle()
        assertEquals(listOf(LINK), opened)
        assertTrue(sent.isEmpty())
    }

    @Test fun aRefusedAnswerStaysWithWhyAndItsWords() {
        fromAChat()
        status = 503
        answerInWords()
        waitForTag("bot-question-failure")
        assertEquals(0, closed)
        compose.onNode(hasSetTextAction()).assertTextContains("Pomar in spring")
        // Sent again as it is, it lands and the sheet closes.
        status = 200
        compose.onNodeWithTag("bot-question-send").performClick()
        until { closed == 1 }
        assertEquals(2, sent.size)
        assertEquals(sent[0], sent[1])
    }

    @Test fun whileItIsSentItCannotBeSentAgainAndCanBeLeft() {
        fromAChat()
        reply = CountDownLatch(1)
        answerInWords()
        until { !present("bot-question") }
        assertEquals("Still open while it is sent", 0, closed)
        // Put away by hand, and another card opened: the first one's answer closes nothing.
        compose.onNodeWithTag("entity.sheet.done").performClick()
        until { closed == 1 }
        compose.runOnIdle { shown = entity("q2") }
        waitForTag("bot-question")
        assertEquals(0, answered.get())
        reply.countDown()
        until { answered.get() == 1 }
        Thread.sleep(300)
        until { true }
        compose.waitForIdle()
        assertEquals(1, closed)
        assertTrue(present("bot-question"))
        assertEquals(1, sent.size)
    }

    @Test fun anApprovalClosesAtOnceWithoutWaiting() {
        reply = CountDownLatch(1)
        fromAChat("q3")
        compose.onNodeWithText("Approve").performClick()
        compose.waitForIdle()
        assertEquals(1, closed)
        assertEquals(0, answered.get())
        reply.countDown()
        until { answered.get() == 1 }
        assertTrue(sent.single(), sent.single().contains("Approve"))
    }

    @Test fun inATaskSummaryARefusedAnswerIsFoundAsItWasWritten() {
        fromTheSummary("Which title?")
        refusedOnceTheCardLeft()
        openRow("Which title?")
        waitForTag("bot-question-failure")
        compose.onNode(hasSetTextAction()).assertTextContains("Pomar in spring")
        assertEquals(0, closed)
    }

    @Test fun inATaskSummaryARefusedApprovalStartsEmpty() {
        fromTheSummary("Send the invitations?")
        refusedOnceTheCardLeft()
        openRow("Send the invitations?")
        waitForTag("bot-question-failure")
        compose.onNode(hasSetTextAction()).assertDoesNotExist()
        assertEquals(1, sent.size)
    }

    private fun kept(json: String) = BotQuestion("agent-guide", "Guide", Http.json.decodeFromString(InputRequest.serializer(), json)).keptUnder

    /** Desktop's `ordinary` (replyTarget.ts), one kind of card at a time. */
    private fun neverKept(fields: String) = assertNull(kept("""{"id":"q","question":"Which one?","options":["A","B"],$fields}"""))

    @Test fun aPreferenceIsKeptInItsWording() {
        val title = kept("""{"id":"q","category":"preference","question":"Which title?","options":["Fair","Market"],"revision":1}""")
        assertNotNull(title)
        assertNotEquals("Another wording is another answer", title,
            kept("""{"id":"q","category":"preference","question":"Which name?","options":["Fair","Market"],"revision":2}"""))
        assertNotNull(kept("""{"id":"q","category":"preference","question":"Which?","options":["A","B"],"multiSelect":true}"""))
    }

    @Test fun anApprovalIsNeverKept() {
        neverKept(""""category":"approval"""")
        neverKept(""""category":"approval","multiSelect":true""")
    }
    @Test fun aPlanIsNeverKept() = neverKept(""""category":"preference","planId":"p"""")
    @Test fun aSecretIsNeverKept() = neverKept(""""category":"credential","secretName":"API_KEY"""")
    @Test fun aCredentialWithOptionsIsNeverKept() = neverKept(""""category":"credential"""")
    @Test fun aRiskIsNeverKept() = neverKept(""""category":"risk_tradeoff"""")
    @Test fun anIntegrationIsNeverKept() = neverKept(""""category":"integration"""")
    @Test fun aComputerIsNeverKept() = neverKept(""""category":"computer"""")
    @Test fun aConnectionCardIsNeverKept() = neverKept(""""category":"preference","mexericaConnect":{}""")
    @Test fun aSettingsCardIsNeverKept() = neverKept(""""category":"preference","mexericaSettings":{"proposalId":"p"}""")
    @Test fun aKindThisAppDoesNotKnowIsNeverKept() {
        neverKept(""""category":"something_new"""")
        neverKept(""""revision":1""")
    }

    private companion object {
        const val TOKEN = "fixture-entity-sheet"
        const val LINK = "https://web.mexerica.app/teams/aaaaaaaaaaaaaaaaaaaaaaaa/agent/guide"
        const val BODY = "Read [the guide]($LINK)."
        const val LISTING = """{"conversations":[{"sessionId":"agent-guide","title":"Guide","isOwner":true,"inputRequests":[
            {"id":"q1","category":"preference","question":"Which title?","options":["Fair","Market"],"revision":1},
            {"id":"q2","category":"preference","question":"Which cover?","options":["Square","Stalls"],"revision":1},
            {"id":"q-link","category":"preference","question":"See the guide?","body":"$BODY","options":["Yes","No"]},
            {"id":"q3","category":"approval","question":"Send the invitations?","options":["Approve","Reject"],"revision":1}]}],"hasMore":false}"""
    }
}
