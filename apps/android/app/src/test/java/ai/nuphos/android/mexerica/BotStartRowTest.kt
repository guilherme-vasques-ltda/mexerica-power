package ai.nuphos.android.mexerica

import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.model.ChatMessage
import ai.nuphos.android.model.ChatPart
import ai.nuphos.android.model.ChatRow
import ai.nuphos.android.ui.chat.AgentEventRow
import ai.nuphos.android.ui.theme.NuphosTheme
import androidx.compose.ui.test.assertHasNoClickAction
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** A new Bot's first turn is instructions for the Bot (MEP-1650): people get only what it is, in their language. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36], application = android.app.Application::class)
class BotStartRowTest {
    @get:Rule val compose = createComposeRule()

    private val instruction = "The person just created you and opened your private Bot chat (channelId c-1)."

    private fun show(senderId: String) {
        val metadata = JsonValue.parse(
            """{"version":1,"source":"agent.resource","sentAt":"2026-12-21T00:00:00Z",
               "sender":{"id":"$senderId","type":"system","displayName":"Mexerica"}}""")
        val message = ChatMessage(id = "m", role = ChatMessage.Role.User, metadata = metadata, parts = listOf(ChatPart.Text(text = instruction)))
        val row = ChatRow.rows(listOf(message)).filterIsInstance<ChatRow.Event>().single()
        compose.setContent { NuphosTheme(darkTheme = false) { AgentEventRow(row, onLink = {}) } }
    }

    private fun assertOnlyTheLabel(label: String) {
        compose.onNodeWithText("Mexerica", substring = true).assertIsDisplayed()
        compose.onNodeWithText(label, substring = true).assertIsDisplayed()
        compose.onNodeWithTag("bot-start").assertHasNoClickAction()
        compose.onNodeWithText("channelId", substring = true).assertDoesNotExist()
    }

    @Test fun theFirstTurnOfANewBotShowsOnlyItsLabel() {
        show("nuphos:bot-onboarding")
        assertOnlyTheLabel("Getting started")
    }

    @Test @Config(qualifiers = "pt-rBR") fun theGreetingOfATaskMadeBotShowsItInTheAppLanguage() {
        show("nuphos:bot-greeting")
        assertOnlyTheLabel("Como começar")
    }

    @Test fun anotherResourceStillShowsItsText() {
        show("trigger:1")
        compose.onNodeWithText(instruction, substring = true).assertIsDisplayed()
        compose.onNodeWithTag("bot-start").assertDoesNotExist()
    }
}
