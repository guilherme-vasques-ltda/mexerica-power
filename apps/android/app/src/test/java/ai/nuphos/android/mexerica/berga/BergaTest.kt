package ai.nuphos.android.mexerica.berga

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** MEP-657: Berga on the phone's Bots list, by the routes and the count Desktop's row uses. */
class BergaTest {
    private data class Call(val method: String, val path: String, val body: String?)

    private fun json(text: String) = JsonValue.parse(text)!!

    private val tower = """{
        "items":[
          {"sessionId":"t1","title":"Contrato","status":"attention","owned":true},
          {"sessionId":"t2","title":"Agenda","status":"working","owned":true},
          {"sessionId":"step1","title":"Passo","status":"attention","owned":true},
          {"title":"sem id","status":"attention"}],
        "requests":[
          {"id":"r1","title":"Reunião","status":"attention","originSessionId":"b1",
           "steps":[{"sessionId":"step0","status":"done"},{"sessionId":"step1","status":"attention"}]},
          {"id":"r2","title":"Relatório","status":"working","originSessionId":"b1","steps":[]},
          {"id":"r3","title":"Sem etapa","status":"attention","originSessionId":"b1","steps":[]}],
        "proposals":[
          {"id":"p1","name":"Agenda","role":"Marca reuniões","kind":"handoff","originSessionId":"b1","createdAt":"2026-12-14T00:00:00Z"},
          {"id":"p2","name":"Financeiro","role":"Confere notas","kind":"bot","createdAt":"2026-12-14T00:00:00Z"},
          {"id":"bad/id","name":"X"},
          {"name":"sem id"}],
        "bots":[],"nextCursor":null,"asOf":"2026-12-14T00:00:00Z"}"""

    @Test fun onlyAServerThatAnnouncesVersionOneShowsBerga() {
        assertTrue(BergaContract.supported(json("""{"berga":1,"autopilot":1}""")))
        assertFalse(BergaContract.supported(json("""{"berga":2}""")))
        assertFalse(BergaContract.supported(json("""{"berga":true}""")))
        assertFalse(BergaContract.supported(json("{}")))
        assertFalse(BergaContract.supported(null))
    }

    @Test fun theCountIsDesktopsProposalsPlusWorkThatNeedsThePerson() {
        val waiting = BergaContract.parseTower(json(tower))
        assertEquals(listOf("p1", "p2"), waiting.proposals.map { it.id })
        assertTrue(waiting.proposals[0].handoff)
        assertFalse(waiting.proposals[1].handoff)
        assertEquals("b1", waiting.proposals[0].originSessionId)
        // t1 alone: t2 works, step1 is counted with its request, a row without its id is dropped.
        assertEquals(listOf("task:t1", "request:r1", "request:r3"), waiting.attention.map { it.key })
        assertEquals(5, waiting.count)
    }

    @Test fun aRequestOpensTheStepThatAsksElseWhereItBegan() {
        val waiting = BergaContract.parseTower(json(tower))
        assertEquals("t1", waiting.attention[0].sessionId)
        assertEquals("step1", waiting.attention[1].sessionId)
        assertEquals("b1", waiting.attention[2].sessionId)
    }

    @Test fun aTowerWithoutItemsIsRefused() {
        assertTrue(runCatching { BergaContract.parseTower(json("""{"proposals":[]}""")) }.isFailure)
        assertEquals(0, BergaContract.parseTower(json("""{"items":[]}""")).count)
    }

    private fun api(calls: MutableList<Call>, answer: (Call) -> String) =
        BergaApi("team1") { method, path, body -> Call(method, path, body?.toString()).also(calls::add).let(answer) }

    @Test fun theRoutesAreDesktops() = runTest {
        val calls = mutableListOf<Call>()
        val api = api(calls) { call ->
            when {
                call.path.endsWith("/capabilities") -> """{"berga":1}"""
                call.path.endsWith("/tower") -> tower
                call.path.endsWith("/chat") -> """{"sessionId":"berga-chat"}"""
                else -> """{"sessionId":"new-bot"}"""
            }
        }
        assertTrue(api.supported())
        assertEquals(5, api.waiting().count)
        assertEquals("berga-chat", api.openChat("pt-BR"))
        assertEquals("new-bot", api.answer("p2", true))
        assertEquals(listOf("GET" to "teams/team1/berga/capabilities", "GET" to "teams/team1/berga/tower",
            "POST" to "teams/team1/berga/chat", "POST" to "teams/team1/berga/proposals/p2/answer"), calls.map { it.method to it.path })
        assertTrue(calls[2].body!!.contains("pt-BR"))
        assertTrue(calls[3].body!!.contains("true"))
        assertTrue(runCatching { api.answer("../x", true) }.isFailure)
        assertEquals(4, calls.size)
    }

    // An older server (one version behind) answers 404: Berga stays hidden and nothing else is asked.
    @Test fun anOlderServerHidesBergaAndAsksNothingElse() = runTest {
        val calls = mutableListOf<Call>()
        val state = BergaState(api(calls) { throw AgentChatApi.Conflict.Other(null, "Not found", 404) })
        state.refresh()
        assertFalse(state.enabled)
        assertEquals(0, state.waiting.count)
        assertEquals(listOf("teams/team1/berga/capabilities"), calls.map { it.path })
    }

    private class Fake(var waiting: BergaWaiting, var chat: () -> String = { "berga-chat" }) : BergaSource {
        val answers = mutableListOf<Pair<String, Boolean>>()
        var failAnswer = false
        override suspend fun supported() = true
        override suspend fun waiting() = waiting
        override suspend fun openChat(locale: String) = chat()
        override suspend fun answer(proposalId: String, accept: Boolean): String? {
            if (failAnswer) throw AgentChatApi.Conflict.Other("proposal_gone", "Gone", 409)
            answers += proposalId to accept
            waiting = waiting.copy(proposals = waiting.proposals.filter { it.id != proposalId })
            return null
        }
    }

    private val waiting = BergaContract.parseTower(json(tower))

    @Test fun approvingAHandoffAnswersTheServerAndLeavesTheCount() = runTest {
        val fake = Fake(waiting)
        val state = BergaState(fake)
        state.refresh()
        assertTrue(state.enabled)
        assertEquals(5, state.waiting.count)
        state.answer(waiting.proposals[0], true)
        assertEquals(listOf("p1" to true), fake.answers)
        assertEquals(4, state.waiting.count)
        assertEquals(BergaState.Notice.HandoffApproved, state.notice)
        state.answer(waiting.proposals[1], false)
        assertEquals(listOf("p1" to true, "p2" to false), fake.answers)
        assertEquals(3, state.waiting.count)
    }

    @Test fun aRefusedAnswerKeepsTheProposalAndSaysSo() = runTest {
        val fake = Fake(waiting).apply { failAnswer = true }
        val state = BergaState(fake)
        state.refresh()
        state.answer(waiting.proposals[1], true)
        assertTrue(state.failure is BergaState.Failure.Answer)
        assertNull(state.notice)
        assertEquals(5, state.waiting.count)
    }

    @Test fun theListClosesWhenNothingWaits() = runTest {
        val fake = Fake(BergaWaiting(listOf(waiting.proposals[1]), emptyList()))
        val state = BergaState(fake)
        state.refresh()
        state.requestsOpen = true
        state.answer(waiting.proposals[1], false)
        assertFalse(state.requestsOpen)
    }

    @Test fun openingWithoutAComputerSaysSoAndOpensNothing() = runTest {
        val state = BergaState(Fake(waiting, chat = { throw AgentChatApi.Conflict.Other("runtime_required", "No computer", 409) }))
        state.refresh()
        assertNull(state.open())
        assertTrue(state.needsComputer)
        assertEquals(BergaState.Failure.NeedsComputer, state.failure)
        assertFalse(state.opening)
    }

    @Test fun openingReturnsThePersonsConversation() = runTest {
        val state = BergaState(Fake(waiting))
        assertEquals("berga-chat", state.open())
        assertFalse(state.needsComputer)
        assertNull(state.failure)
    }

    @Test fun withoutASignedInTeamNothingIsAsked() = runTest {
        val state = BergaState(null)
        state.refresh()
        assertFalse(state.enabled)
        assertNull(state.open())
    }
}
