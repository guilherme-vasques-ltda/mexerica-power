package ai.nuphos.android.mexerica.botinterview

import ai.nuphos.android.R
import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** What the server's routes.mongo.test.ts pins, and one a version behind (MEP-1793). */
class BotInterviewTest {
    private val root = "agent/conversations/bot-1/interviews"
    private val case = InterviewCase("Late", "Where is it?", "")

    private class Server(val answer: (String) -> String) {
        val calls = mutableListOf<String>()
        val bodies = mutableListOf<JsonValue?>()
        var saved: String? = null
        private var ids = 0
        val model = BotInterviewModel(BotInterviewApi("t1", "bot-1") { method, path, _, body, _ ->
            calls += "$method $path"
            bodies += body
            answer("$method $path")
        }, { "id-${++ids}" }) { saved = it }
    }

    private fun item(id: String, status: String, more: String = "") =
        """{"id":"$id","title":"Late","prompt":"Where is it?","watch":"","status":"$status","current":true$more}"""

    @Test fun onlyAServerAnnouncingVersionOneOffersIt() = runTest {
        for (body in listOf("{}", """{"botInterview":true}""", """{"botInterview":2}""", "<html>", null)) {
            val server = Server { body ?: throw AgentChatApi.Conflict.Other("not_found", "", 404) }
            server.model.askOffer()
            assertFalse("$body", server.model.offered)
        }
        val server = Server { """{"botInterview":1}""" }
        server.model.askOffer()
        assertTrue(server.model.offered)
    }

    @Test fun readsWhatItKnowsAndAStrangeAnswerIsAFailure() = runTest {
        val list = BotInterviewContract.list("""{"supported":true,"items":[${item("a", "answered", ""","answer":"A","verdict":"passed"""")},${item("b", "failed", ""","failure":"sign_in"""")},${item("c", "paused")}]}""")
        assertTrue(list.supported)
        assertEquals(listOf("a", "b"), list.items.map { it.id })
        assertEquals(InterviewVerdict.Passed, list.items[0].verdict)
        assertEquals(InterviewFailure.SignIn, list.items[1].failure)
        val server = Server { "{}" }
        server.model.load()
        assertNull(server.model.list)
        assertEquals(R.string.mexerica_bot_interview_load_failed, server.model.problem)
    }

    @Test fun aCaseRunsIsJudgedAndAdjusted() = runTest {
        var status = "running"
        val server = Server { call ->
            when (call) {
                "GET $root" -> """{"supported":true,"items":[${item("id-1", status, ""","answer":"Which?"""")}]}"""
                "POST $root/suggest" -> """{"items":[{"title":"Late","prompt":"Where is it?","watch":""}]}"""
                "POST $root" -> """{"item":${item("id-1", "running")}}"""
                "POST $root/id-1/review" -> """{"item":${item("id-1", "answered", ""","verdict":"passed"""")}}"""
                "POST $root/id-1/adjust" -> """{"instructions":"a","proposed":"b"}"""
                else -> error(call)
            }
        }
        val model = server.model
        model.suggest("pt-BR")
        assertEquals(listOf(case), model.drafts)
        assertEquals(listOf("POST $root/suggest"), server.calls)
        model.start(model.drafts.first(), model.drafts.first())
        assertTrue(model.running)
        assertEquals(emptyList<InterviewCase>(), model.drafts)
        assertEquals("id-1", server.bodies.last()?.get("id")?.stringValue)
        assertEquals("t1", server.bodies.last()?.get("teamId")?.stringValue)
        status = "answered"
        model.refresh()
        assertFalse(model.running)
        assertEquals("Which?", model.shown?.answer)
        model.pass("id-1")
        assertEquals(InterviewVerdict.Passed, model.shown?.verdict)
        model.go(BotInterviewModel.Page.Adjust("id-1"))
        model.adjust("id-1", "ask")
        assertEquals("b", model.proposal?.proposed)
        assertNull(server.saved)
        model.accept()
        assertEquals("b", server.saved)
        assertEquals("POST $root", server.calls.last())
        assertEquals("id-2", server.bodies.last()?.get("id")?.stringValue)
    }

    @Test fun whatThePersonIsWritingOutlivesTheOtherPages() = runTest {
        val server = Server { call ->
            when (call) {
                "GET $root" -> """{"supported":true,"items":[${item("a", "answered")}]}"""
                "POST $root/suggest" -> """{"items":[{"title":"Late","prompt":"Where is it?","watch":""}]}"""
                "POST $root" -> """{"item":${item("id-1", "running")}}"""
                else -> error(call)
            }
        }
        val model = server.model
        model.load()
        val tried = model.list!!.items.first()
        model.go(BotInterviewModel.Page.Write(null))
        model.write(null, InterviewCase("", "Half a ques", "Its tone"))
        model.back()
        model.go(BotInterviewModel.Page.Adjust("a"))
        model.writeNote("a", "Ask fir")
        model.back()
        model.back()
        model.suggest("en")
        assertEquals("Half a ques", model.text(null).prompt)
        assertEquals("Ask fir", model.note(tried))
        val draft = model.drafts.first()
        model.write(draft, draft.copy(prompt = "Where is it now?"))
        model.suggest("en")
        assertEquals(listOf(case), model.drafts)
        assertEquals("Where is it now?", model.text(case).prompt)
        model.go(BotInterviewModel.Page.Write(draft))
        model.start(model.text(draft), draft)
        assertEquals(case, model.text(case))
        assertEquals("Half a ques", model.text(null).prompt)
    }

    @Test fun aRefusalIsSaidInWordsAndFreesTheScreen() = runTest {
        for ((code, text) in listOf(
            "interview_running" to R.string.mexerica_bot_interview_busy,
            "interview_offline" to R.string.mexerica_bot_interview_failure_offline,
            "secret_not_allowed" to R.string.mexerica_bot_interview_made_up,
            "server_error" to R.string.mexerica_bot_interview_start_failed,
        )) {
            val server = Server { throw AgentChatApi.Conflict.Other(code, "raw", 409) }
            server.model.start(case)
            assertEquals(code, text, server.model.problem)
            assertNull(server.model.work)
        }
    }
}
