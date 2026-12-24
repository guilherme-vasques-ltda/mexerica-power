package ai.nuphos.android.mexerica.compact

import ai.nuphos.android.R
import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.model.ComposerSubmission
import ai.nuphos.android.ui.chat.AgentCommand
import java.io.IOException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class CompactTest {
    private val said = mutableListOf<Pair<Int, String?>>()
    private val sent = mutableListOf<String>()
    private val asked = mutableListOf<List<String>>()

    private fun send(
        text: String,
        teamId: String? = "team",
        sessionId: String? = "chat",
        answer: suspend () -> List<Compact.Outcome> = { listOf(Compact.Outcome("Bot", "compacted")) },
    ) = Compact.send(ComposerSubmission(text), CoroutineScope(Dispatchers.Unconfined), "token", teamId, sessionId,
        say = { id, name -> said += id to name },
        ask = { token, team, session, renew -> asked += listOf(token, team, session) + renew; answer() },
        send = { sent += it.text; true })

    @Test
    fun onlyAMessageThatStartsWithTheCommandIsOne() {
        assertEquals(Compact.Command.Alone, Compact.read("  /COMPACT \n"))
        assertEquals(Compact.Command.Mixed, Compact.read("/compact keep the plan"))
        assertEquals(Compact.Command.Mixed, Compact.read("/compact", files = 1))
        for (text in listOf("use /compact here", "/compacted", "\"/compact\"", "compact")) assertNull(text, Compact.read(text))
    }

    @Test
    fun theCommandNeverReachesTheChatAndOtherMessagesDo() {
        assertTrue(send("/compact"))
        assertFalse(send("/compact and more"))
        assertTrue(sent.isEmpty())
        assertEquals(listOf(listOf("token", "team", "chat")), asked)
        assertEquals(listOf(R.string.mexerica_compact_running, R.string.mexerica_compact_done, R.string.mexerica_compact_alone), said.map { it.first })
        assertTrue(send("what does /compact do?"))
        assertEquals(listOf("what does /compact do?"), sent)
    }

    @Test
    fun aConversationStillToStartAsksNothing() {
        assertTrue(send("/compact", sessionId = null))
        assertEquals(listOf(R.string.mexerica_compact_nothing), said.map { it.first })
        assertTrue(asked.isEmpty() && sent.isEmpty())
    }

    @Test
    fun aRepeatWaitsForTheFirstAndSuccessNeedsTheAnswer() {
        val answer = CompletableDeferred<List<Compact.Outcome>>()
        send("/compact", sessionId = "slow", answer = { answer.await() })
        send("/compact", sessionId = "slow", answer = { answer.await() })
        assertEquals(1, asked.size)
        assertTrue(said.all { it.first == R.string.mexerica_compact_running })
        answer.complete(Compact.decode("  {\"results\":[{\"title\":\"Ana\",\"result\":\"compacted\"},{\"title\":\"Rui\",\"result\":\"offline\"}]}"))
        assertEquals(listOf(R.string.mexerica_compact_done to "Ana", R.string.mexerica_compact_offline to "Rui"), said.takeLast(2))
    }

    @Test
    fun aNewSessionWaitsForAYesAndIsSentBackWithItsProof() {
        val asks = Compact.decode("{\"results\":[{\"title\":\"Ana\",\"result\":\"compacted\"},{\"title\":\"Rui\",\"result\":\"confirm\",\"renewal\":\"signed\"}]}")
        for (yes in listOf(false, true)) {
            said.clear()
            asked.clear()
            send("/compact", sessionId = "renew", answer = { if (asked.size == 1) asks else listOf(Compact.Outcome("Rui", "renewed")) })
            val question = Compact.questions.getValue("renew")
            assertEquals(listOf("Rui"), question.names)
            assertEquals(listOf(listOf("token", "team", "renew")), asked)
            question.answer(yes)
            assertTrue(Compact.questions.isEmpty())
            assertEquals(if (yes) listOf("token", "team", "renew", "signed") else listOf("token", "team", "renew"), asked.last())
            assertEquals(if (yes) R.string.mexerica_compact_renewed to "Rui" else R.string.mexerica_compact_unchanged to null, said.last())
        }
        assertEquals("{\"renew\":[\"signed\"]}", Compact.body(listOf("signed")).compact)
        assertEquals("{}", Compact.body(emptyList()).compact)
    }

    @Test
    fun everyOtherEndingIsNoSuccess() {
        for (result in listOf("renewed", "nothing", "busy", "offline", "failed", "unconfirmed", "later"))
            assertTrue(result, Compact.text(result) != R.string.mexerica_compact_done)
        fun refused(code: String) = Compact.reason(AgentChatApi.conflict(409, "{\"error\":{\"code\":\"$code\",\"message\":\"x\"}}"))
        assertEquals(R.string.mexerica_compact_old_server, refused("route_not_found"))
        assertEquals(R.string.mexerica_compact_no_ai, refused("compaction_no_session"))
        assertEquals(R.string.mexerica_compact_not_owner, refused("compaction_not_owner"))
        assertEquals(R.string.mexerica_compact_connection, Compact.reason(IOException("x")))
    }

    @Test
    fun theMenuListsTheCommandOnce() {
        val menu = Compact.offered(listOf(AgentCommand("Compact", "agent"), AgentCommand("review", "")), "app")
        assertEquals(listOf("compact", "review"), menu.map { it.name })
        assertEquals("app", menu.first().description)
    }
}
