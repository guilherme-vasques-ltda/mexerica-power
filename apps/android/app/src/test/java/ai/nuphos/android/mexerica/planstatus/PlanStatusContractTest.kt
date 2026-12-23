package ai.nuphos.android.mexerica.planstatus

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.data.NuphosApi
import ai.nuphos.android.model.AgentConversationDetail
import ai.nuphos.android.model.ChatMessage
import ai.nuphos.android.model.ChatPart
import ai.nuphos.android.session.AiAccess
import ai.nuphos.android.session.ChatSession
import androidx.compose.runtime.MutableState
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

/** Contract (MEP-52, MEP-775): the durations of a plan read, with a server that offers them and with one a version behind. */
@OptIn(ExperimentalCoroutinesApi::class)
class PlanStatusContractTest {
    private val offer = """{"capability":"plan-status-approval-v1","planRef":"ab12cd34","botName":"Vendas","waitUntil":1000,"sevenDaysUntil":2000}"""
    private val request = PlanStatusRequest("call", "plan-status-1", "ab12cd34", "Vendas", 1000, 2000)

    private fun snapshot(planStatus: String? = offer, revision: Int = 1) = JsonValue.parse("""{
        "schemaVersion":2,"epoch":"fixture","revision":$revision,
        "actions":{"reply":true,"send":false,"steer":false,"cancel":true},
        "requests":[{"waitId":"plan-status-1","kind":"agent-permission","ref":"call",
            "toolCall":{"title":"plugin_status"${planStatus?.let { ""","planStatus":$it""" } ?: ""}}}]}""")!!

    @Before fun setup() { Dispatchers.setMain(UnconfinedTestDispatcher()); AiAccess.activate("fixture"); AiAccess.grant("fixture") }
    @After fun cleanup() { AiAccess.revoke(); Dispatchers.resetMain() }

    @Test fun theOfferIsReadOnlyForTheCallItCameWith() {
        assertEquals(request, PlanStatusContract.request(snapshot(), "call"))
        assertNull(PlanStatusContract.request(snapshot(), "other"))
        assertNull(PlanStatusContract.request(null, "call"))
    }

    @Test fun anOlderServerOrAnotherFormatKeepsTheOrdinaryCard() {
        val refused = listOf(null, "{}", "null", offer.replace("v1", "v2"), offer.replace("ab12cd34", "../../etc"),
            offer.replace("1000", "\"1000\""), offer.replace("2000", "1000"), offer.replace("2000", "1e300"))
        for (value in refused) assertNull(value, PlanStatusContract.request(snapshot(value), "call"))
        assertNull(PlanStatusContract.request(snapshot(offer.replace("Vendas", "<b>")), "call")!!.botName)
    }

    @Test fun onlySevenDaysSendsADuration() = runTest {
        val calls = mutableListOf<Pair<String, JsonValue?>>()
        val api = PlanStatusApi { method, path, query, body -> calls += "$method $path $query" to body; """{"ok":true}""" }
        PlanStatusAnswer.entries.forEach { api.decide("t1", "b1", request, it) }
        assertEquals(setOf("POST agent/conversations/b1/tool-approvals/call [(teamId, t1)]"), calls.map { it.first }.toSet())
        assertEquals(listOf("allow", "allow", "reject"), calls.map { it.second?.get("decision")?.stringValue })
        assertEquals(listOf(null, "sevenDays", null), calls.map { it.second?.get("duration")?.stringValue })
        assertTrue(calls.all { it.second?.get("waitId")?.stringValue == "plan-status-1" })
        assertEquals(3, calls.mapNotNull { it.second?.get("resolutionId")?.stringValue }.toSet().size)
    }

    @Test fun anAnswerTheServerDidNotTakeFails() = runTest {
        val api = PlanStatusApi { _, _, _, _ -> """{"ok":false}""" }
        assertEquals(NuphosApi.Failure.InvalidResponse, runCatching { api.decide("t1", "b1", request, PlanStatusAnswer.Once) }.exceptionOrNull())
    }

    @Test fun theListIsEmptyOnAnOlderServerOrForSomeoneElse() = runTest {
        for (status in listOf(403, 404)) {
            val model = PlanStatusModel(PlanStatusApi { _, _, _, _ -> throw AgentChatApi.Conflict.Other("not_found", "", status) }, "t1", "b1")
            model.load()
            assertTrue(model.rules.isEmpty())
        }
    }

    @Test fun revokingTakesTheRuleAwayAndARefusalKeepsIt() = runTest {
        var kept = true
        var answer = """{"revoked":false}"""
        val calls = mutableListOf<String>()
        val model = PlanStatusModel(PlanStatusApi { method, path, _, _ ->
            calls += "$method $path"
            if (method == "DELETE") answer.also { if ("true" in it) kept = false }
            else if (kept) """{"rules":[{"id":"r1","planRef":"ab12cd34","expiresAt":2000},{"id":"r2"}]}""" else """{"rules":[]}"""
        }, "t1", "b1")
        model.load()
        assertEquals(listOf(PlanStatusRule("r1", "ab12cd34", 2000)), model.rules)
        model.revoke(model.rules.single())
        assertTrue(model.failed)
        assertEquals(1, model.rules.size)
        answer = """{"revoked":true}"""
        model.revoke(model.rules.single())
        assertFalse(model.failed)
        assertTrue(model.rules.isEmpty())
        assertTrue("DELETE mexerica-plugins/t1/plan-status/b1/r1" in calls)
    }

    @Test fun anIdCannotChangeTheRoute() = runTest {
        val paths = mutableListOf<String>()
        val api = PlanStatusApi { _, path, _, _ -> paths += path; "{}" }
        api.rules("t1", "a/b?x=1")
        assertEquals("mexerica-plugins/t1/plan-status/a%2Fb%3Fx%3D1", paths.single())
        for (id in listOf("", ".", "..")) assertTrue(id, runCatching { api.rules("t1", id) }.exceptionOrNull() is IllegalArgumentException)
    }

    @Suppress("UNCHECKED_CAST")
    private fun waiting(answer: suspend (PlanStatusRequest, PlanStatusAnswer) -> Unit): ChatSession {
        val session = ChatSession("fixture", "team", answerPlanStatus = { _, _, request, choice -> answer(request, choice) })
        fun state(name: String, value: Any?) {
            val field = ChatSession::class.java.getDeclaredField("$name\$delegate").apply { isAccessible = true }
            (field.get(session) as MutableState<Any?>).value = value
        }
        state("loaded", true)
        state("messages", listOf(ChatMessage(id = "a", role = ChatMessage.Role.Assistant, parts = listOf(ChatPart.Tool(
            toolCallId = "call", toolName = "plugin_status", isDynamic = false, state = ChatPart.Tool.State.ApprovalRequested,
            approval = ChatPart.Tool.Approval("openab:plan-status-1"))))))
        ChatSession::class.java.getDeclaredMethod("refreshMetadata", AgentConversationDetail::class.java, Double::class.javaPrimitiveType, Long::class.javaPrimitiveType)
            .apply { isAccessible = true }.invoke(session, AgentConversationDetail(agentRuntime = "openab", isOwner = true, canRespondToRun = true,
                runtimeState = snapshot()), ai.nuphos.android.session.RuntimeObservation.now(), 0L)
        return session
    }

    private fun ChatSession.call() = messages.single().parts.single() as ChatPart.Tool

    @Test fun theChatAnswersOnceAndLocksWhileItGoes() {
        val gate = CompletableDeferred<Unit>()
        val answers = mutableListOf<PlanStatusAnswer>()
        val session = waiting { _, choice -> answers += choice; gate.await() }
        val asked = session.planStatusRequest("call")
        assertNotNull(asked)
        session.decidePlanStatus(asked!!, PlanStatusAnswer.SevenDays)
        session.decidePlanStatus(asked, PlanStatusAnswer.Deny)
        session.decide("call", ChatSession.ApprovalDecision.Deny)
        assertEquals(listOf(PlanStatusAnswer.SevenDays), answers)
        assertEquals(ChatPart.Tool.State.ApprovalResponded, session.call().state)
        assertEquals(true, session.call().approval?.approved)
        assertFalse(session.canReply)
        gate.complete(Unit)
        assertFalse(session.canReply)
        assertNull(session.error)
    }

    @Test fun aRefusedAnswerBringsTheCardBack() {
        val session = waiting { _, _ -> throw AgentChatApi.Conflict.Other("request_expired", "Expired", 409) }
        session.decidePlanStatus(session.planStatusRequest("call")!!, PlanStatusAnswer.Once)
        assertEquals(ChatPart.Tool.State.ApprovalRequested, session.call().state)
        assertTrue(session.canReply)
        assertNotNull(session.error)
    }
}
