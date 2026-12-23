package ai.nuphos.android.mexerica.rewind

import ai.nuphos.android.R
import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.Http
import ai.nuphos.android.data.TransferDownloadGroup
import ai.nuphos.android.model.AgentConversationDetail
import ai.nuphos.android.model.ChannelAgent
import ai.nuphos.android.model.ChatRow
import ai.nuphos.android.model.ComposerAttachment
import ai.nuphos.android.session.ChannelSession
import ai.nuphos.android.session.ChatSession
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

/** MEP-1851: who may rewind, what goes to the server, and how an open conversation follows it. */
@OptIn(ExperimentalCoroutinesApi::class)
class RewindTest {
    @Before fun setup() { Dispatchers.setMain(UnconfinedTestDispatcher()) }
    @After fun cleanup() { Dispatchers.resetMain() }

    private val cut = """"rewinds":[{"id":"r1","messageId":"a1","at":"2026-12-23T10:00:00.000Z","hidden":2}]"""

    private fun task(count: Int, more: String = """"canRewind":true""") = Http.json.decodeFromString<AgentConversationDetail>(
        """{"isOwner":true,"canManage":true,"agentRuntime":"nuphos",$more,"messages":[${(1..count).joinToString(",") {
            """{"id":"${if (it % 2 == 1) "u" else "a"}${(it + 1) / 2}","role":"${if (it % 2 == 1) "user" else "assistant"}","parts":[{"type":"text","text":"$it"}]}"""
        }}]}""")

    private fun session(sent: MutableList<RewindChange> = mutableListOf(), refuse: Exception? = null, read: () -> AgentConversationDetail) =
        ChatSession("fixture", "team", aiAllowed = { true }, readBypass = { _, _ -> false }, readDetail = { _, _, _ -> read() },
            sendRewind = { team, _, change -> assertEquals("team", team); sent += change; refuse?.let { throw it } })

    @Test fun theServerIsAskedAsDesktopAsksIt() = runTest {
        val sent = mutableListOf<String>()
        val api = RewindApi { path, body -> sent += "$path ${body.compact}" }
        api.send("team", "chat 1", RewindChange.To("a1"))
        api.send("team", "s", RewindChange.Undo("r1"))
        assertEquals(listOf(
            """agent/conversations/chat%201/rewind {"messageId":"a1","teamId":"team"}""",
            """agent/conversations/s/rewind/undo {"rewindId":"r1","teamId":"team"}"""), sent)
    }

    @Test fun eachRefusalHasItsSentence() {
        fun reason(code: String?) = RewindApi.reason(AgentChatApi.Conflict.Other(code, "raw", 409))
        assertEquals(R.string.mexerica_rewind_decision_pending, reason("decision_pending"))
        assertEquals(R.string.mexerica_rewind_busy, reason("runtime_moving"))
        assertEquals(R.string.mexerica_rewind_busy, RewindApi.reason(AgentChatApi.Conflict.ConversationBusy))
        assertEquals(R.string.mexerica_rewind_mixed, reason("rewind_mixed"))
        assertEquals(R.string.mexerica_rewind_inside_reply, reason("rewind_inside_reply"))
        listOf("rewind_changed", "rewind_not_found", "message_not_found").forEach { assertEquals(R.string.mexerica_rewind_changed, reason(it)) }
        assertEquals(R.string.mexerica_rewind_connection, reason("something_new"))
        assertEquals(R.string.mexerica_rewind_connection, RewindApi.reason(java.io.IOException("offline")))
    }

    @Test fun onlyAnEarlierReplyOfAConversationTheServerOffers() = runTest {
        var read = task(4)
        val session = session { read }
        session.load()
        assertTrue(session.rewinder.offers("a1"))
        assertFalse(session.rewinder.offers("a2"))
        // An older server, someone who is not the owner, or a read-only conversation.
        for (more in listOf(""""title":"x"""", """"canRewind":true,"readOnly":true""")) {
            read = task(4, more)
            session.load()
            assertFalse(session.rewinder.offers("a1"))
            session.rewinder.ask("a1")
            assertNull(session.rewinder.asking)
        }
    }

    @Test fun rewindingAsksThenTakesTheShorterConversation() = runTest {
        val sent = mutableListOf<RewindChange>()
        var read = task(4)
        val session = session(sent) { read }
        session.load()
        session.rewinder.ask("a1")
        assertEquals(RewindChange.To("a1"), session.rewinder.asking)
        session.rewinder.run()
        assertTrue("nothing goes before the viewer confirms", sent.isEmpty())
        session.rewinder.confirm()
        assertTrue(session.rewinder.busy)
        read = task(2, """"canRewind":true,$cut""")
        session.rewinder.run()
        assertEquals(listOf<RewindChange>(RewindChange.To("a1")), sent)
        assertFalse(session.rewinder.busy)
        assertEquals(listOf("u1", "a1"), session.messages.map { it.id })
        val rows = ChatRow.rows(session)
        val notice = rows.indexOfFirst { it is ChatRow.Rewound }
        assertEquals(ChatRow.Rewound("rewound.a1", "a1"), rows[notice])
        assertEquals("a1", (rows[notice - 1] as ChatRow.AssistantText).messageId)
        assertEquals(2, session.rewinder.after("a1").single().hidden)
    }

    @Test fun aRewindMadeElsewhereReachesAnOpenConversation() = runTest {
        var read = task(4)
        val session = session { read }
        session.load()
        read = task(2, """"canRewind":true,$cut""")
        session.reloadFromServer()
        assertEquals(listOf("u1", "a1"), session.messages.map { it.id })
        // Undone elsewhere, then nothing: a shorter read by itself never takes messages away.
        read = task(4)
        session.reloadFromServer()
        assertEquals(4, session.messages.size)
        read = task(2)
        session.reloadFromServer()
        assertEquals(4, session.messages.size)
    }

    @Test fun undoAsksOnlyWhenSomethingWasSaidSince() = runTest {
        val sent = mutableListOf<RewindChange>()
        var read = task(2, """"canRewind":true,$cut""")
        val session = session(sent) { read }
        session.load()
        val rewind = session.rewinder.after("a1").single()
        session.rewinder.undo(rewind)
        assertNull(session.rewinder.asking)
        read = task(4)
        session.rewinder.run()
        assertEquals(listOf<RewindChange>(RewindChange.Undo("r1")), sent)
        assertEquals(4, session.messages.size)

        read = task(4, """"canRewind":true,$cut""")
        session.load()
        session.rewinder.undo(rewind)
        assertEquals(RewindChange.Undo("r1"), session.rewinder.asking)
        assertNull(session.rewinder.running)
        session.rewinder.dismiss()
        session.rewinder.run()
        assertEquals(1, sent.size)
    }

    @Test fun aRefusalChangesNothingAndSaysWhy() = runTest {
        val session = session(refuse = AgentChatApi.Conflict.Other("rewind_mixed", "raw", 409)) { task(4) }
        session.load()
        session.rewinder.ask("a1")
        session.rewinder.confirm()
        session.rewinder.run()
        assertEquals(RewindRefusal(RewindChange.To("a1"), R.string.mexerica_rewind_mixed), session.rewinder.refusal)
        assertEquals(4, session.messages.size)
        assertFalse(session.rewinder.busy)
        session.rewinder.dismiss()
        assertNull(session.rewinder.refusal)
    }

    private class Chat : ChannelSession.Transport {
        var ids = listOf("m1", "m2", "m3")
        var more = ""
        val sent = mutableListOf<RewindChange>()
        override suspend fun detail(tail: Int): AgentConversationDetail = Http.json.decodeFromString(
            """{"kind":"channel","title":"Vendas"$more,"transcriptUpdatedAt":"t1","messageCount":3,"messages":[${ids.joinToString(",") {
                """{"id":"$it","role":"user","metadata":{"version":1,"sender":{"type":"agent","id":"bot","displayName":"Vendas"},"sentAt":"2026-11-03T09:20:00Z"},"parts":[{"type":"text","text":"$it"}]}"""
            }}]}""")
        override suspend fun agents(): List<ChannelAgent> = listOf(ChannelAgent("bot", "Vendas"))
        override suspend fun attachment(groupId: String) = TransferDownloadGroup(groupId, "2099-01-01T00:00:00Z", emptyList())
        override suspend fun upload(attachments: List<ComposerAttachment>) = "group"
        override suspend fun post(text: String, id: String, upload: String?, replyTo: String?) {}
        override suspend fun rewind(change: RewindChange) { sent += change }
    }

    @Test fun theChatWithABotRewindsTheSameWay() = runTest {
        val transport = Chat()
        val session = ChannelSession("team", "chat", "Vendas", transport)
        session.refresh()
        assertFalse("an older server or a group chat offers nothing", session.rewinder.offers("m1"))
        transport.more = ""","canRewind":true"""
        assertTrue(session.refresh())
        assertTrue("the probe sees the action arrive", session.rewinder.offers("m1"))
        assertFalse(session.rewinder.offers("m3"))
        assertTrue(session.rewinder.chat)

        session.botWorking = true
        session.rewinder.ask("m1")
        assertNull(session.rewinder.asking)
        session.botWorking = false
        session.rewinder.ask("m1")
        session.rewinder.confirm()
        transport.ids = listOf("m1")
        transport.more = ""","canRewind":true,"rewinds":[{"id":"r1","messageId":"m1","at":"2026-12-23T10:00:00.000Z","hidden":2}]"""
        session.rewinder.run()
        assertEquals(listOf<RewindChange>(RewindChange.To("m1")), transport.sent)
        assertEquals(listOf("m1"), session.posts.map { it.id })
        assertEquals("r1", session.rewinder.after("m1").single().id)
    }
}
