package ai.nuphos.android.mexerica

import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.mexerica.questionexplain.QuestionExplanation
import ai.nuphos.android.model.AgentConversation
import ai.nuphos.android.model.ChatMessage
import ai.nuphos.android.model.ChatPart
import ai.nuphos.android.model.ChatRow
import ai.nuphos.android.model.InputRequest
import ai.nuphos.android.session.BotQuestions
import ai.nuphos.android.session.OpenQuestions
import ai.nuphos.android.ui.chat.AgentEventRow
import ai.nuphos.android.ui.chats.BotQuestionCard
import ai.nuphos.android.ui.theme.NuphosTheme
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.test.click
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.ComposeContentTestRule
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.unit.dp
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.isDisplayed
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * Taps twice on the same point of the button, as a quick second tap does, wherever the card moved to. It
 * needs native graphics: without them text has no real height.
 */
internal fun ComposeContentTestRule.tapTwiceOn(tag: String, height: Float) {
    val box = onNodeWithTag(tag).getUnclippedBoundsInRoot()
    val point = with(density) { Offset((box.left + 24.dp).toPx(), (box.top + (box.bottom - box.top) * height).toPx()) }
    repeat(2) {
        onRoot().performTouchInput { click(point) }
        waitForIdle()
    }
}

/** "I don't understand" on a question card (MEP-1740): it asks for plainer words and never answers. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36], application = android.app.Application::class, qualifiers = "w411dp-h891dp")
class QuestionExplainTest {
    @get:Rule val compose = createComposeRule()

    private class Source(var explain: QuestionExplanation?, val fails: Boolean = false) : OpenQuestions.Source {
        val asked = mutableListOf<String>()
        val decided = mutableListOf<String>()
        override suspend fun pending() = listOf(AgentConversation(sessionId = "s", title = "Store Bot", isOwner = true, inputRequests = listOf(
            InputRequest("q", "approval", "Publish the new prices?", listOf("Publish", "Wait"), "2026-12-22T10:00:00Z", explain = explain))))
        override suspend fun answer(sessionId: String, requestId: String, answer: JsonValue) { decided += requestId }
        override suspend fun dismiss(sessionId: String, requestId: String, reason: String?) { decided += requestId }
        override suspend fun explain(sessionId: String, requestId: String) {
            asked += "$sessionId/$requestId"
            if (fails) error("offline")
            explain = QuestionExplanation("pending")
        }
    }

    private fun show(source: Source): OpenQuestions {
        val questions = OpenQuestions(source)
        runBlocking { questions.refresh(BotQuestions::open) }
        compose.setContent { NuphosTheme(darkTheme = false) {
            BotQuestionCard(questions.list.single(), onOpen = {}, onAnswer = { source.decided += it }, onConnect = {}, showsFrom = false,
                onDismiss = { source.decided += "dismissed" }, questions = questions)
        } }
        return questions
    }

    @Test fun aTapAsksOnceAndLeavesTheQuestionOpenWithItsOptions() {
        val source = Source(QuestionExplanation("available"))
        val questions = show(source)
        val question = questions.list.single()
        compose.onNodeWithTag("question-explain").performClick()
        compose.onNodeWithTag("question-explain-note").assertIsDisplayed()
        compose.onNodeWithTag("question-explain").assertDoesNotExist()
        // A second tap that was already on its way, from the card as it was.
        questions.explain(question, kotlinx.coroutines.CoroutineScope(kotlinx.coroutines.Dispatchers.Unconfined))
        compose.waitForIdle()
        assertEquals(listOf("s/q"), source.asked)
        assertEquals(emptyList<String>(), source.decided)
        assertEquals(listOf("Publish", "Wait"), questions.list.single().request.options)
        compose.onNodeWithText("Publish").assertIsDisplayed()
        compose.onNodeWithText("Wait").assertIsDisplayed()

        source.explain = QuestionExplanation("available", "It is like changing the price tags on a shelf.")
        runBlocking { questions.refresh() }
        compose.waitUntil(10_000) { compose.onNodeWithText("It is like changing the price tags on a shelf.").isDisplayed() }
        compose.onNodeWithTag("question-explain").assertIsDisplayed()

        // The Bot changed the question: the server no longer sends what explained the one before.
        source.explain = QuestionExplanation("available")
        runBlocking { questions.refresh() }
        compose.waitForIdle()
        compose.onNodeWithTag("question-explanation").assertDoesNotExist()
        compose.onNodeWithTag("question-explain").assertIsDisplayed()
    }

    private fun aSecondTapAnswersNothing(height: Float) {
        val source = Source(QuestionExplanation("available"))
        show(source)
        compose.tapTwiceOn("question-explain", height)
        assertEquals(listOf("s/q"), source.asked)
        assertEquals(emptyList<String>(), source.decided)
    }

    @Test @GraphicsMode(GraphicsMode.Mode.NATIVE) fun aSecondTapOnTheTopAnswersNothing() = aSecondTapAnswersNothing(0.1f)
    @Test @GraphicsMode(GraphicsMode.Mode.NATIVE) fun aSecondTapOnTheMiddleAnswersNothing() = aSecondTapAnswersNothing(0.5f)
    @Test @GraphicsMode(GraphicsMode.Mode.NATIVE) fun aSecondTapOnTheBottomAnswersNothing() = aSecondTapAnswersNothing(0.95f)

    @Test fun aServerWithoutItShowsNoButton() {
        show(Source(null))
        compose.onNodeWithText("Publish").assertIsDisplayed()
        compose.onNodeWithTag("question-explain").assertDoesNotExist()
        val old = Json { ignoreUnknownKeys = true }.decodeFromString<InputRequest>("""{"id":"q","question":"Go?"}""")
        assertNull(old.explain)
    }

    @Test fun oneThatCouldNotBeAskedSaysSoAndCanBeAskedAgain() {
        val source = Source(QuestionExplanation("available"), fails = true)
        show(source)
        compose.onNodeWithTag("question-explain").performClick()
        compose.onNodeWithText("Could not ask for an explanation. Try again.").assertIsDisplayed()
        compose.onNodeWithTag("question-explain").performClick()
        compose.waitForIdle()
        assertEquals(2, source.asked.size)
        assertEquals(emptyList<String>(), source.decided)
    }

    @Test fun theLastExplanationStaysWithoutTheButton() {
        show(Source(QuestionExplanation("used", "Like a shelf.")))
        // Markdown is read off the main thread, so its words are laid out a moment after the card.
        compose.waitUntil(10_000) { compose.onNodeWithText("Like a shelf.").isDisplayed() }
        compose.onNodeWithTag("question-explain").assertDoesNotExist()
    }

    @Test @Config(qualifiers = "pt-rBR-w411dp-h891dp") fun theBotsInstructionsAreNotShownInATask() {
        val metadata = JsonValue.parse(
            """{"version":1,"source":"agent.resource","sentAt":"2026-12-22T00:00:00Z",
               "sender":{"id":"mexerica:question-explain","type":"system","displayName":"Mexerica"}}""")
        val message = ChatMessage(id = "m", role = ChatMessage.Role.User, metadata = metadata,
            parts = listOf(ChatPart.Text(text = "Explain your question (requestId q).")))
        val row = ChatRow.rows(listOf(message)).filterIsInstance<ChatRow.Event>().single()
        compose.setContent { NuphosTheme(darkTheme = false) { AgentEventRow(row, onLink = {}) } }
        compose.onNodeWithText("Pediu a pergunta em outras palavras", substring = true).assertIsDisplayed()
        compose.onNodeWithText("requestId", substring = true).assertDoesNotExist()
    }
}
