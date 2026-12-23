package ai.nuphos.android.mexerica.messagesearch

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.mexerica.home.UnreadFilter
import ai.nuphos.android.model.AgentConversation
import ai.nuphos.android.model.ChatMessage
import ai.nuphos.android.model.ChatRow
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.IOException

/** Search inside messages and the Unread filter (MEP-1743). */
class MessageSearchTest {
    private fun hit(id: String, index: Int = 3, extra: String = "") =
        """{"sessionId":"s1","conversationTitle":"Orçamento","conversationKind":"agent","messageId":"$id","messageIndex":$index,"snippet":"🍊 o contrato","matchRanges":[{"start":5,"end":13}]$extra}"""

    private fun answer(vararg hits: String, cursor: String? = null, pending: Boolean = false) =
        """{"hits":[${hits.joinToString(",")}],"nextCursor":${cursor?.let { "\"$it\"" }},"hasMore":false,"indexingPending":$pending,"files":{"unread":[]}}"""

    private fun messages(range: IntRange) = range.map { ChatMessage(id = "m$it", createdAt = null) }

    // The server's answer

    @Test fun readsHitsAndIgnoresWhatItDoesNotKnow() {
        val page = MessageSearchContract.parse(JsonValue.parse(answer(
            hit("m3", extra = ""","senderName":"Ana","attachment":{"fileName":"a.pdf","fileId":"f","page":2},"new":1"""),
            """{"sessionId":"s1","conversationKind":"agent","snippet":"x"}""",
            """{"sessionId":"s1","conversationKind":"later","messageId":"m","messageIndex":0}""",
            cursor = "next", pending = true)))
        val found = page.hits.single()
        assertEquals(MessageTarget("m3", 3, "contrato"), found.target)
        assertEquals("Ana" to "a.pdf", found.senderName to found.fileName)
        assertEquals("next" to true, page.nextCursor to page.indexing)
    }

    @Test fun ignoresARangeOutsideTheText() =
        assertTrue(MessageSearchContract.parse(JsonValue.parse(answer(hit("m3").replace("\"end\":13", "\"end\":99")))).hits.single().matches.isEmpty())

    @Test fun asksTheServersOwnSearch() = runTest {
        var asked: Pair<String, Map<String, String>>? = null
        val api = MessageSearchApi("t1") { path, query -> asked = path to query.toMap(); answer() }
        api.search(" " + "a".repeat(300), "c1")
        assertEquals("mexerica-search/messages", asked!!.first)
        assertEquals(mapOf("teamId" to "t1", "q" to "a".repeat(200), "limit" to "20", "cursor" to "c1"), asked!!.second)
    }

    // The list's states

    @Test fun pagesWithoutRepeats() = runTest {
        var calls = 0
        val state = MessageSearchState(MessageSearchApi("t1") { _, query ->
            calls++
            if (query.toMap()["cursor"] == null) answer(hit("m3"), cursor = "c1") else answer(hit("m3"), hit("m4"))
        })
        state.search("contrato")
        assertTrue(state.hasMore)
        state.search("contrato")
        assertEquals(1, calls)
        state.more()
        assertEquals(listOf("m3", "m4"), state.hits.map { it.messageId })
        assertFalse(state.hasMore)
    }

    @Test fun noConnectionIsAFailureAndTryingAgainAsksAgain() = runTest {
        var online = false
        val state = MessageSearchState(MessageSearchApi("t1") { _, _ -> if (online) answer() else throw IOException() })
        state.search("contrato")
        assertEquals(MessageSearchState.Phase.Failed, state.phase)
        assertTrue(state.available)
        online = true
        state.search("contrato")
        assertEquals(MessageSearchState.Phase.Found, state.phase)
        assertTrue(state.hits.isEmpty())
    }

    @Test fun anOlderServerHidesMessagesAndIsNotAskedAgain() = runTest {
        var calls = 0
        val state = MessageSearchState(MessageSearchApi("t1") { _, _ -> calls++; throw AgentChatApi.Conflict.Other("not_found", "Not found", 404) })
        state.search("contrato")
        state.search("outra")
        assertFalse(state.available)
        assertEquals(MessageSearchState.Phase.Idle, state.phase)
        assertEquals(1, calls)
    }

    @Test fun typingOnCancelsTheRequest() = runTest {
        var calls = 0
        val state = MessageSearchState(MessageSearchApi("t1") { _, _ -> calls++; answer() })
        val typing = launch { state.search("con") { delay(300) } }
        advanceTimeBy(100)
        typing.cancel()
        advanceUntilIdle()
        assertEquals(0, calls)
    }

    // The way back to an old message

    @Test fun readsBackToAnOldMessageWithoutGaps() = runTest {
        val calls = mutableListOf<Pair<Int, Int>>()
        val earlier = EarlierTranscript { before, limit ->
            calls += before to limit
            val first = (before - limit).coerceAtLeast(0)
            MessagePage(messages(first until before), first)
        }
        val tail = messages(900..999)
        suspend fun reach(index: Int, id: String = "m$index") = earlier.reach(MessageTarget(id, index), { tail }, { 900 })
        assertEquals(Reached.Found, reach(950))
        assertTrue(calls.isEmpty())
        assertEquals(Reached.Found, reach(850))
        assertEquals(Reached.Found, reach(10))
        assertEquals(listOf(900 to 70, 830 to 500, 330 to 340), calls)
        assertEquals(messages(0..999), earlier.kept.shown(tail, 900))
        assertEquals(Reached.Gone, reach(20, "deleted"))
        val moved = messages(903..1002)
        earlier.follow(moved, 903)
        assertEquals(messages(0..1002), earlier.kept.shown(moved, 903))
        val far = messages(5000..5099)
        earlier.follow(far, 5000)
        assertEquals(far, earlier.kept.shown(far, 5000))
    }

    @Test fun saysWhenItCannotReadBack() = runTest {
        val earlier = EarlierTranscript { _, _ -> throw IOException() }
        assertEquals(Reached.Failed, earlier.reach(MessageTarget("m1", 1), { messages(900..999) }, { 900 }))
    }

    @Test fun waitsForAMessageStillArriving() = runTest {
        var tail = messages(0..4)
        val earlier = EarlierTranscript { _, _ -> MessagePage() }
        launch { delay(1_200); tail = messages(0..6) }
        assertEquals(Reached.Found, earlier.reach(MessageTarget("m6", 6), { tail }, { 0 }))
        assertEquals(Reached.Gone, earlier.reach(MessageTarget("m9", 9), { tail }, { 0 }))
    }

    @Test fun opensAtThePieceWithTheWords() {
        val rows = listOf(ChatRow.AssistantText("text.m1.0", "m1", "Oi", false), ChatRow.AssistantText("text.m2.0", "m2", "Vou ver", false),
            ChatRow.AssistantText("text.m2.2", "m2", "O Contrato chegou", false))
        assertEquals(2, MessageTarget.row(rows, MessageTarget("m2", 1, "contrato")))
        assertEquals(1, MessageTarget.row(rows, MessageTarget("m2", 1, "nada")))
        assertEquals(-1, MessageTarget.row(rows, MessageTarget("m9", 9)))
    }

    // Unread

    @Test fun unreadListsKeepOnlyWhatHasSomethingNew() {
        fun row(id: String, unread: Boolean, kind: String? = null, parent: String? = null) =
            AgentConversation(sessionId = id, title = id, kind = kind, isOwner = true, unread = JsonValue.parse("$unread"), parentSessionId = parent)
        assertEquals(listOf("b"), UnreadFilter.bots(listOf(row("a", false, "channel"), row("b", true, "channel"))).map { it.sessionId })
        val tasks = UnreadFilter.tasks(listOf(row("p", true), row("c", true, parent = "p"), row("d", false)))
        assertEquals(listOf("p", "c"), tasks.map { it.sessionId })
        assertEquals(listOf("p" to 0, "c" to 0), UnreadFilter.flat(tasks, null).rows.map { it.conversation.sessionId to it.depth })
    }
}
