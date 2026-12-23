package ai.nuphos.android.mexerica

import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.mexerica.approvalexplain.ApprovalExplain
import ai.nuphos.android.mexerica.approvalexplain.ApprovalExplanation
import ai.nuphos.android.mexerica.approvalexplain.NoExplainModel
import ai.nuphos.android.model.ChatMessage
import ai.nuphos.android.model.ChatPart
import ai.nuphos.android.session.UIStreamReducer
import ai.nuphos.android.ui.theme.NuphosTheme
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import kotlinx.coroutines.CompletableDeferred
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** "I don't understand" on an approval card (MEP-1830): it brings plainer words and never decides. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36], application = android.app.Application::class, qualifiers = "w411dp-h891dp")
class ApprovalExplainTest {
    @get:Rule val compose = createComposeRule()

    private val asked = mutableListOf<String>()

    private fun show(vararg answers: suspend () -> ApprovalExplanation) {
        val left = answers.toMutableList()
        compose.setContent { NuphosTheme(darkTheme = false) {
            ApprovalExplain("openab:wait") { asked += it; left.removeAt(0)() }
        } }
    }

    @Test fun aTapAsksOnceThenShowsTheWordsAndTheLastOneTakesTheButtonAway() {
        val first = CompletableDeferred<ApprovalExplanation>()
        show({ first.await() }, { ApprovalExplanation("Like emptying a bin.", more = false) })
        compose.onNodeWithTag("approval-explain").performClick()
        compose.onNodeWithText("Explaining it another way. The request stays open.").assertIsDisplayed()
        compose.onNodeWithTag("approval-explain").assertDoesNotExist()
        first.complete(ApprovalExplanation("It deletes the folder.", more = true))
        compose.waitForIdle()
        compose.onNodeWithText("It deletes the folder.").assertIsDisplayed()
        compose.onNodeWithText("the choice is yours", substring = true).assertIsDisplayed()
        compose.onNodeWithTag("approval-explain").performClick()
        compose.waitForIdle()
        compose.onNodeWithText("Like emptying a bin.").assertIsDisplayed()
        compose.onNodeWithTag("approval-explain").assertDoesNotExist()
        assertEquals(listOf("en-US", "en-US"), asked)
    }

    @Test fun aFailureCanBeTriedAgainAndWithoutAnAiItSaysSo() {
        show({ error("offline") }, { throw NoExplainModel() })
        compose.onNodeWithTag("approval-explain").performClick()
        compose.waitForIdle()
        compose.onNodeWithText("Could not ask for an explanation. Try again.").assertIsDisplayed()
        compose.onNodeWithTag("approval-explain").performClick()
        compose.waitForIdle()
        compose.onNodeWithText("No connected AI can explain this right now.").assertIsDisplayed()
        compose.onNodeWithTag("approval-explain").assertDoesNotExist()
    }

    @Test fun onlyAServerThatExplainsOffersIt() {
        fun approval(extra: String): ChatPart.Tool.Approval {
            val reducer = UIStreamReducer(ChatMessage(id = "m", parts = emptyList()))
            reducer.apply(JsonValue.parse("""{"type":"tool-input-available","toolCallId":"a","toolName":"bash","input":{}}""")!!)
            reducer.apply(JsonValue.parse("""{"type":"tool-approval-request","toolCallId":"a","approvalId":"openab:w"$extra}""")!!)
            return (reducer.message.parts.single() as ChatPart.Tool).approval!!
        }
        assertFalse(approval("").explainable)
        assertTrue(approval(""","explainable":true""").explainable)
    }
}
