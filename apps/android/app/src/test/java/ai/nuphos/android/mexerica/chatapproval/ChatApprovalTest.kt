package ai.nuphos.android.mexerica.chatapproval

import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.mexerica.planstatus.PlanStatusAnswer
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** What an Agent waits on, answered in the chat with it, through a gap in the computer's status (MEP-2780). */
class ChatApprovalTest {
    private val live = """{"waitId":"w1","kind":"agent-permission","ref":"call","createdAt":1000,"toolCall":{"title":"Clear the cache","input":{"command":"rm -r cache"}}}"""

    private fun card(status: String = "waiting", canAnswer: Boolean = true) =
        """{"waitId":"w1","toolCallId":"call","toolName":"Bash","askedAt":"1970-01-01T00:00:01.000Z","status":"$status","canAnswer":$canAnswer,"explainable":true}"""

    private fun detail(requests: String = "", cards: String = "", owner: Boolean = true) =
        JsonValue.parse("""{"isOwner":$owner,"approvalCards":[$cards],"runtimeState":{"requests":[$requests]}}""")!!

    private inner class Server : ChatApprovals.Source {
        var state = detail(live, card())
        var readFails = false
        var refuses = false
        var calls = emptyMap<String, JsonValue>()
        val decided = mutableListOf<Pair<PlanStatusAnswer, String>>()
        override suspend fun waiting(agentId: String) = if (readFails) error("offline") else state
        override suspend fun call(agentId: String, waitId: String) = calls.getValue(waitId)
        override suspend fun decide(agentId: String, approval: ChatApproval, answer: PlanStatusAnswer, resolutionId: String) {
            decided += answer to resolutionId
            if (refuses) error("refused")
        }
    }

    @Test fun showsWhatTheViewerMayAnswer() {
        val shown = ChatApproval.waiting(detail(live, card())).list.single()
        assertEquals("call", shown.toolCallId)
        assertEquals("rm -r cache", shown.call["input"]?.get("command")?.stringValue)
        assertEquals(1000L, shown.askedAt.toEpochMilli())
        assertTrue(shown.explainable)
        // An older server keeps no record: its owner still answers.
        assertEquals(1, ChatApproval.waiting(detail(live)).list.size)
        val hidden = listOf(detail(live, owner = false), detail(live, card(canAnswer = false)), detail(live, card("finished")),
            detail(live.replace("agent-permission", "client-tool")))
        for (state in hidden) assertTrue(state.toString(), ChatApproval.waiting(state).list.isEmpty())
        assertEquals(ChatApproval.Waiting(emptyList(), listOf("w1")), ChatApproval.waiting(detail(cards = card())))
    }

    @Test fun staysWhileTheServerIsReplacedAndIsAnsweredOnce() = runTest {
        val server = Server()
        val model = ChatApprovals(server)
        model.refresh("bot")
        server.state = detail(cards = card())
        model.refresh("bot")
        assertEquals("Clear the cache", model.list.single().call["title"]?.stringValue)
        server.readFails = true
        model.refresh("bot")
        assertEquals(1, model.list.size)
        server.readFails = false

        server.refuses = true
        model.decide("bot", model.list.single(), PlanStatusAnswer.Once)
        assertNotNull(model.failures["w1"])
        assertTrue(model.sending.isEmpty())
        server.refuses = false
        model.decide("bot", model.list.single(), PlanStatusAnswer.Once)
        assertTrue(model.list.isEmpty())
        assertEquals(server.decided[0], server.decided[1])
        model.refresh("bot")
        assertTrue(model.list.isEmpty())
    }

    @Test fun readsWhatAKeptRequestAsksBeforeShowingIt() = runTest {
        val server = Server().apply { state = detail(cards = card()) }
        val model = ChatApprovals(server)
        model.refresh("bot")
        assertTrue(model.list.isEmpty())
        server.calls = mapOf("w1" to JsonValue.parse("""{"title":"Clear the cache"}""")!!)
        model.refresh("bot")
        assertEquals(1, model.list.size)
        server.state = detail()
        model.refresh("bot")
        assertTrue(model.list.isEmpty())
    }
}
