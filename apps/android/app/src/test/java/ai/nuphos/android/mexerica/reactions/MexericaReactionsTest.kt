package ai.nuphos.android.mexerica.reactions

import ai.nuphos.android.R
import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.model.ChatMessage
import ai.nuphos.android.model.ChatMessageSerializer
import ai.nuphos.android.model.ChatPart
import kotlinx.coroutines.test.runTest
import okhttp3.HttpUrl.Companion.toHttpUrl
import org.junit.Assert.*
import org.junit.Test

/** Emoji reactions show only when the server announces them; an older server leaves the app as it was. */
class MexericaReactionsTest {
    private val calls = mutableListOf<String>()
    private var now = 0L
    private val ana = MessageReaction.Reactor("user", "u1", "Ana")
    private val bot = MessageReaction.Reactor("agent", "a1", "Bot")

    private fun store(answer: (String, String) -> String) = MexericaReactionsStore(
        http = { method, path, _, query, body -> calls += "$method $path ${query.joinToString { "${it.first}=${it.second}" }} ${body?.compact.orEmpty()}".trim(); answer(method, path) },
        clock = { now })

    private fun message(json: String) = ChatMessageSerializer.from(JsonValue.parse(json)!!)

    @Test fun missingOrStrangeCapabilitiesAreOff() {
        for (body in listOf(null, "", "not json", "[]", "null", "{}", """{"reactions":"yes"}""", """{"botReactionsSetting":1}""", """{"error":{"code":"not_found"}}""")) {
            assertEquals(body, MexericaReactionCapabilities.OFF, MexericaReactionCapabilities.decode(body))
        }
    }

    @Test fun announcedCapabilitiesAreRead() {
        assertEquals(MexericaReactionCapabilities(reactions = true), MexericaReactionCapabilities.decode("""{"reactions":true}"""))
        assertEquals(MexericaReactionCapabilities(true, true),
            MexericaReactionCapabilities.decode("""{"reactions":true,"botReactionsSetting":true,"new":true}"""))
    }

    @Test fun a404FromAnOlderServerIsOffAndKeptForFiveMinutes() = runTest {
        var status = 404
        val s = store { _, _ -> if (status == 404) throw AgentChatApi.conflict(404, """{"error":{"code":"not_found","message":"Not found"}}""") else """{"reactions":true,"botReactionsSetting":true}""" }
        s.refresh("token", "team")
        assertEquals(MexericaReactionCapabilities.OFF, s.capabilities("token"))
        status = 200
        s.refresh("token", "team")
        assertEquals(1, calls.size)
        assertEquals("GET agent/mexerica-reactions/capabilities teamId=team", calls[0])
        now += MexericaReactionsStore.TTL_MILLIS + 1
        s.refresh("token", "team")
        assertEquals(MexericaReactionCapabilities(true, true), s.capabilities("token"))
        assertEquals(MexericaReactionCapabilities.OFF, s.capabilities(null))
    }

    @Test fun aFailedReadIsOffAndAskedAgain() = runTest {
        var fail = true
        val s = store { _, _ -> if (fail) throw java.io.IOException("offline") else """{"reactions":true}""" }
        s.refresh("token", "team")
        assertFalse(s.capabilities("token").reactions)
        fail = false
        s.refresh("token", "team")
        assertTrue(s.capabilities("token").reactions)
    }

    @Test fun readsTheReactionsOfAMessage() {
        assertNull(message("""{"id":"m","role":"user","parts":[]}""").reactions)
        assertNull(message("""{"id":"m","role":"user","parts":[],"reactions":"x"}""").reactions)
        assertNull(message("""{"id":"m","role":"user","parts":[],"reactions":[]}""").reactions)
        val read = message("""{"id":"m","role":"assistant","parts":[],"reactions":[
            {"emoji":"👍","by":[{"type":"user","id":"u1","name":"Ana"},{"type":"agent","id":"a1","name":"Bot"}]},
            {"emoji":"🎉","by":[{"type":"user","id":"u2","name":"Bia"}]},
            {"emoji":"","by":[{"type":"user","id":"u3","name":"Caio"}]},
            {"emoji":"👀","by":[]},
            {"emoji":"✅","by":[{"type":"user","name":"No id"}]}
        ]}""").reactions
        assertEquals(listOf("👍", "🎉"), read?.map { it.emoji })
        assertEquals(listOf(ana, bot), read?.get(0)?.by)
        assertTrue(read!![0].includes("u1"))
        assertFalse(read[0].includes("a1"))
        assertFalse(read[0].includes(null))
    }

    @Test fun aMessageIsSentWithoutReactions() {
        val read = message("""{"id":"m","role":"user","parts":[],"reactions":[{"emoji":"👍","by":[{"type":"user","id":"u1","name":"Ana"}]}]}""")
        val written = ai.nuphos.android.data.Http.json.encodeToString(ChatMessageSerializer, read)
        assertFalse(written, written.contains("reactions"))
    }

    @Test fun readsThePreference() {
        assertFalse(MessageReactions.botReactions("""{"botReactions":false}"""))
        assertTrue(MessageReactions.botReactions("""{"botReactions":true}"""))
        assertTrue(MessageReactions.botReactions("{}"))
        assertTrue(MessageReactions.botReactions("""{"botReactions":"false"}"""))
        assertTrue(MessageReactions.botReactions("oops"))
        assertTrue(MessageReactions.botReactions(null))
    }

    @Test fun savesThePreference() = runTest {
        val s = store { _, _ -> """{"botReactions":false}""" }
        assertFalse(s.setBotReactions("token", false))
        assertEquals("""PUT agent/mexerica-reactions/preference  {"botReactions":false}""", calls.single())
    }

    @Test fun togglesOnlyTheCallersReaction() {
        val start = listOf(MessageReaction("👍", listOf(bot)))
        val added = MessageReactions.toggled(start, "👍", ana, adding = true)
        assertEquals(listOf(MessageReaction("👍", listOf(bot, ana))), added)
        assertEquals(added, MessageReactions.toggled(added, "👍", ana, adding = true))
        assertEquals(start, MessageReactions.toggled(added, "👍", ana, adding = false))
        assertEquals(listOf("👍", "🎉"), MessageReactions.toggled(start, "🎉", ana, adding = true)?.map { it.emoji })
        assertNull(MessageReactions.toggled(listOf(MessageReaction("🎉", listOf(ana))), "🎉", ana, adding = false))
    }

    @Test fun showsAChangeUntilTheServerAnswers() {
        val server = listOf(MessageReaction("👍", listOf(bot)))
        val mine = MessageReactions.toggled(server, "👍", ana, adding = true)
        val pending = PendingReactions().show(mine, "m", server)
        assertEquals(mine, pending.reactions("m", server))
        assertNull(pending.reactions("other", null))
        assertEquals(mine, pending.reactions("m", mine))
        assertNull(pending.reactions("m", null))
    }

    @Test fun aRefusedReactionGoesBack() = runTest {
        val server = listOf(MessageReaction("👍", listOf(bot)))
        var answer: () -> String = { throw AgentChatApi.conflict(409, """{"error":{"code":"too_many_reactions","message":"Too many"}}""") }
        val s = store { _, _ -> answer() }
        s.toggle("🎉", "m", server, ana, "token", "team", "s")
        assertEquals(server, s.pending.reactions("m", server))
        assertEquals(R.string.mexerica_reactions_too_many, s.notice)
        answer = { throw AgentChatApi.conflict(403, """{"error":{"code":"forbidden","message":"No"}}""") }
        s.toggle("🎉", "m", server, ana, "token", "team", "s")
        assertEquals(server, s.pending.reactions("m", server))
        assertEquals(R.string.mexerica_reactions_failed, s.notice)
        answer = { """{"ok":true}""" }
        s.toggle("👍", "m", server, ana, "token", "team", "s")
        assertEquals(listOf(bot, ana), s.pending.reactions("m", server)?.first()?.by)
        assertNull(s.notice)
        assertEquals("PUT agent/conversations/s/messages/m/reactions/👍 teamId=team", calls.last())
        s.toggle("👍", "m", server, ana, "token", "team", "s")
        assertEquals("DELETE agent/conversations/s/messages/m/reactions/👍 teamId=team", calls.last())
        assertEquals(server, s.pending.reactions("m", server))
    }

    @Test fun aReactionIsOneEncodedPathSegment() {
        val url = "https://example.invalid/".toHttpUrl().newBuilder()
            .addPathSegments(MessageReactions.path("s1", "m1", "❤️")).build()
        assertEquals("/agent/conversations/s1/messages/m1/reactions/%E2%9D%A4%EF%B8%8F", url.encodedPath)
        val thumbs = "https://example.invalid/".toHttpUrl().newBuilder()
            .addPathSegments(MessageReactions.path("s1", "m1", "👍")).build()
        assertEquals("/agent/conversations/s1/messages/m1/reactions/%F0%9F%91%8D", thumbs.encodedPath)
    }

    @Test fun readsOneEmojiTypedByHand() {
        assertEquals("🦊", MessageReactions.single(" 🦊 "))
        assertEquals("👍🏽", MessageReactions.single("👍🏽"))
        assertEquals("❤️", MessageReactions.single("❤️"))
        assertNull(MessageReactions.single("a"))
        assertNull(MessageReactions.single("1"))
        assertNull(MessageReactions.single(""))
        assertNull(MessageReactions.single("👍👍"))
        assertEquals(8, MessageReactions.COMMON.size)
        MessageReactions.COMMON.forEach { assertEquals(it, MessageReactions.single(it)) }
    }

    @Test fun reactionsGoUnderTheLastText() {
        val reply = ChatMessage(id = "r", role = ChatMessage.Role.Assistant, parts = listOf(
            ChatPart.Text(text = "one"), ChatPart.Text(text = "two"), ChatPart.Text(text = "  ")))
        assertEquals("text.r.1", MessageReactions.lastTextRow(reply))
        assertNull(MessageReactions.lastTextRow(ChatMessage(id = "e", parts = emptyList())))
    }
}
