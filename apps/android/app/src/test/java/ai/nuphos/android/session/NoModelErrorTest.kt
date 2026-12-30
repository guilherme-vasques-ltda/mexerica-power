package ai.nuphos.android.session

import ai.nuphos.android.data.SseEvent
import ai.nuphos.android.model.AgentConversationDetail
import ai.nuphos.android.model.ChatMessage
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Test

/** MEP-511: the runtime's "no model chosen" error reads in the person's language in the Bot's chat. */
@OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)
class NoModelErrorTest {
    @Before fun setup() { AiAccess.activate(TOKEN); AiAccess.grant(TOKEN) }
    @After fun cleanup() { AiAccess.revoke(); Dispatchers.resetMain() }

    private suspend fun TestScope.shownFor(errorText: String): String? {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val detail = AgentConversationDetail(isOwner = true, messages = listOf(ChatMessage.user("Question").copy(id = "u1")),
            activeRun = AgentConversationDetail.ActiveRun("run-1"))
        val chat = ChatSession(TOKEN, "team", "chat", readBypass = { _, _ -> false }, aiAllowed = { true },
            readDetail = { _, _, _ -> detail },
            readEvents = { flowOf(SseEvent(data = """{"type":"error","errorText":"$errorText"}"""), SseEvent(data = """{"type":"atlas-stream-done"}""")) })
        chat.load()
        val poll = launch { chat.pollWhileIdle() }
        advanceTimeBy(5_000); runCurrent()
        poll.cancel()
        val shown = chat.error
        chat.disposeForConsent()
        return shown
    }

    @Test fun theRuntimesEnglishLineIsReplaced() = runTest {
        assertEquals("No model is chosen. Connect an AI or choose a model for this Agent, then send the message again.",
            shownFor("Internal error: No model chosen: connect an AI or choose a model for this Bot before the first message."))
    }

    @Test fun anyOtherErrorStaysAsItCame() = runTest {
        assertEquals("Synthetic failure", shownFor("Synthetic failure"))
    }

    private companion object {
        const val TOKEN = "fixture-no-model"
    }
}
