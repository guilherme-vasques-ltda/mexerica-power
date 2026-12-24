package ai.nuphos.android

import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.test.ext.junit.runners.AndroidJUnit4
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.model.AgentConversation
import ai.nuphos.android.model.InputRequest
import ai.nuphos.android.mexerica.home.BotActivity
import ai.nuphos.android.ui.chats.PinShelf
import ai.nuphos.android.ui.theme.NuphosTheme
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

/** Synthetic Bots only: a pinned square marks work and news, and leaves a question to the Inbox. */
@RunWith(AndroidJUnit4::class)
class PinShelfStatusFixtureDeviceTest {
    @get:Rule val compose = createComposeRule()

    @Test fun eachSquareSaysWhetherItWorksOrHasNews() {
        val running = AgentConversation("running", title = "Atlas", avatar = "07-ada", agentRuntime = "codex",
            runtimeState = JsonValue.parse("""{"state":"active","phase":"working"}"""))
        val waiting = AgentConversation("waiting", title = "Scribe", avatar = "02-leonardo", agentRuntime = "codex",
            inputRequests = listOf(InputRequest("question")))
        val unread = AgentConversation("unread", title = "Vermeer", avatar = "01-vermeer-girl", agentRuntime = "codex",
            unread = JsonValue.Bool(true))
        compose.setContent {
            NuphosTheme { PinShelf(listOf(running, waiting, unread), activity = { BotActivity.of(it, typing = false, bot = it) }, enabled = true, onOpen = {}, onUnpin = {}) }
        }
        compose.waitUntil(10_000) { compose.onAllNodesWithTag("pinned-bot:running").fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithTag("pin-working:running", useUnmergedTree = true).assertExists()
        compose.onNodeWithTag("pin-ready:unread", useUnmergedTree = true).assertExists()
        for (mark in listOf("working", "ready")) compose.onNodeWithTag("pin-$mark:waiting", useUnmergedTree = true).assertDoesNotExist()
        compose.onNodeWithTag("pinned-bot:running").assertContentDescriptionEquals("Atlas, Working now")
        compose.onNodeWithTag("pinned-bot:waiting").assertContentDescriptionEquals("Scribe")
        compose.onNodeWithTag("pinned-bot:unread").assertContentDescriptionEquals("Vermeer, Ready to see")
    }
}
