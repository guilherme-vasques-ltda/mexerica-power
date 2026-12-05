package ai.nuphos.android.mexerica.reactions

import ai.nuphos.android.R
import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.model.ChatMessage
import ai.nuphos.android.model.ChatMessageSerializer
import ai.nuphos.android.model.ChatPart
import kotlinx.coroutines.launch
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
    private val reads = ReactionReads()

    private fun store(answer: (String, String) -> String) = MexericaReactionsStore(
        http = { method, path, _, query, body -> calls += "$method $path ${query.joinToString { "${it.first}=${it.second}" }} ${body?.compact.orEmpty()}".trim(); answer(method, path) },
        clock = { now }, reads = reads)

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

    @Test fun aPreferenceTheServerDoesNotGiveIsNoSwitch() = runTest {
        for (failure in listOf(
            AgentChatApi.conflict(403, """{"error":{"code":"session_required","message":"Sign in"}}"""),
            AgentChatApi.conflict(404, """{"error":{"code":"not_found","message":"No"}}"""),
            java.io.IOException("offline"),
        )) assertNull(store { _, _ -> throw failure }.botReactionsOrNull("token"))
        assertEquals(false, store { _, _ -> """{"botReactions":false}""" }.botReactionsOrNull("token"))
        assertEquals(true, store { _, _ -> """{"botReactions":true}""" }.botReactionsOrNull("token"))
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

    @Test fun showsAChangeUntilTheServerAnswersAndIsReadAgain() {
        val server = listOf(MessageReaction("👍", listOf(bot)))
        val mine = MessageReactions.toggled(server, "👍", ana, adding = true)
        val sending = PendingReactions().show(PendingReactions.Change("👍", ana, adding = true), "m", read = 3)
        assertEquals(mine, sending.reactions("m", server, read = 3))
        assertEquals(mine, sending.reactions("m", server, read = 9))
        assertTrue(sending.sending("m"))
        assertNull(sending.reactions("other", null, read = 3))
        assertEquals(PendingReactions(), sending.drop("m", 0))
        val confirmed = sending.confirm("m", 0, read = 3)
        assertFalse(confirmed.sending("m"))
        assertEquals(confirmed, confirmed.drop("m", 7))
        assertEquals(mine, confirmed.reactions("m", server, read = 3))
        assertEquals(mine, confirmed.reactions("m", mine, read = 3))
        assertEquals(server, confirmed.reactions("m", server, read = 4))
    }

    /** The phone adds 👍, the desktop takes it away, and the server is back where it started. */
    @Test fun aReadAfterTheServerAnswersShowsOnlyTheServer() = runTest {
        var server: List<MessageReaction>? = null
        val s = store { _, _ -> """{"ok":true}""" }
        var shownBeforeReading: List<MessageReaction>? = null
        s.toggle("👍", "m", server, ana, "token", "team", "s", reload = {
            shownBeforeReading = s.shown("m", server, "s")
            server = null
            reads.note("s", reads.begin("s"))
        })
        assertEquals(listOf(MessageReaction("👍", listOf(ana))), shownBeforeReading)
        assertFalse(s.pending.sending("m"))
        assertNull(s.shown("m", server, "s"))
        s.toggle("👍", "m", server, ana, "token", "team", "s")
        assertEquals("PUT agent/conversations/s/messages/m/reactions/👍 teamId=team", calls.last())
    }

    /** While a reply streams the session does not read the chat; the confirmed 👍 stays, and a tap takes it back. */
    @Test fun aConfirmedChangeStaysUntilTheSessionReads() = runTest {
        val server: List<MessageReaction>? = null
        val s = store { _, _ -> """{"ok":true}""" }
        s.toggle("👍", "m", server, ana, "token", "team", "s", reload = {})
        assertEquals(listOf(MessageReaction("👍", listOf(ana))), s.shown("m", server, "s"))
        reads.note("other", reads.begin("other"))
        assertEquals(listOf(MessageReaction("👍", listOf(ana))), s.shown("m", server, "s"))
        s.toggle("👍", "m", server, ana, "token", "team", "s", reload = {})
        assertEquals("DELETE agent/conversations/s/messages/m/reactions/👍 teamId=team", calls.last())
        assertNull(s.shown("m", server, "s"))
        reads.note("s", reads.begin("s"))
        assertNull(s.shown("m", server, "s"))
    }

    /** A read that started before the PUT and is taken in after the 2xx leaves the confirmed 👍 alone. */
    @Test fun aReadStartedBeforeTheChangeKeepsIt() = runTest {
        val server: List<MessageReaction>? = null
        val s = store { _, _ -> """{"ok":true}""" }
        val early = reads.begin("s")
        s.toggle("👍", "m", server, ana, "token", "team", "s", reload = {})
        reads.note("s", early)
        assertEquals(listOf(MessageReaction("👍", listOf(ana))), s.shown("m", server, "s"))
        s.toggle("👍", "m", server, ana, "token", "team", "s", reload = {})
        assertEquals("DELETE agent/conversations/s/messages/m/reactions/👍 teamId=team", calls.last())
    }

    /** The first tap is saved and its read is still on its way; the second tap's DELETE outlives that read. */
    @Test fun aReadAfterTheFirstTapLeavesTheSecondOnItsWay() = runTest {
        val server: List<MessageReaction>? = null
        val reloading = kotlinx.coroutines.CompletableDeferred<Unit>()
        val deleting = kotlinx.coroutines.CompletableDeferred<Unit>()
        val s = MexericaReactionsStore(http = { method, path, _, _, _ -> calls += "$method $path"; if (method == "DELETE") deleting.await(); """{"ok":true}""" }, reads = reads)
        val first = launch { s.toggle("👍", "m", server, ana, "token", "team", "s", reload = { reloading.await() }) }
        testScheduler.runCurrent()
        assertFalse(s.pending.sending("m"))
        val second = launch { s.toggle("👍", "m", server, ana, "token", "team", "s") }
        testScheduler.runCurrent()
        assertEquals("DELETE agent/conversations/s/messages/m/reactions/👍", calls.last())
        assertTrue(s.pending.sending("m"))
        reloading.complete(Unit)
        first.join()
        assertTrue(s.pending.sending("m"))
        assertNull(s.shown("m", server, "s"))
        deleting.complete(Unit)
        second.join()
        assertFalse(s.pending.sending("m"))
        assertNull(s.shown("m", server, "s"))
    }

    @Test fun aTapWaitsForTheChangeOnItsWay() = runTest {
        val server = listOf(MessageReaction("👍", listOf(bot)))
        val gate = kotlinx.coroutines.CompletableDeferred<Unit>()
        val s = MexericaReactionsStore(http = { method, path, _, _, _ -> calls += "$method $path"; gate.await(); """{"ok":true}""" }, reads = reads)
        val first = launch { s.toggle("👍", "m", server, ana, "token", "team", "s") }
        testScheduler.runCurrent()
        assertTrue(s.pending.sending("m"))
        assertEquals(listOf(bot, ana), s.shown("m", server, "s")?.first()?.by)
        s.toggle("👍", "m", server, ana, "token", "team", "s")
        assertEquals(1, calls.size)
        gate.complete(Unit)
        first.join()
        assertFalse(s.pending.sending("m"))
        reads.note("s", reads.begin("s"))
        assertEquals(server, s.shown("m", server, "s"))
    }

    /** A saved 👍 and a refused DELETE, with no read between: the 👍 stays, and the next tap takes it away. */
    @Test fun aRefusedChangeLeavesTheSavedOneBefore() = runTest {
        val mine = listOf(MessageReaction("👍", listOf(ana)))
        val s = store { method, _ ->
            if (method == "DELETE" && calls.count { it.startsWith("DELETE") } == 1) throw AgentChatApi.conflict(403, """{"error":{"code":"forbidden","message":"No"}}""")
            """{"ok":true}"""
        }
        s.toggle("👍", "m", null, ana, "token", "team", "s")
        assertEquals(mine, s.shown("m", null, "s"))
        s.toggle("👍", "m", null, ana, "token", "team", "s")
        assertEquals("DELETE agent/conversations/s/messages/m/reactions/👍 teamId=team", calls.last())
        assertEquals(R.string.mexerica_reactions_failed, s.notice)
        assertEquals(mine, s.shown("m", null, "s"))
        s.toggle("👍", "m", null, ana, "token", "team", "s")
        assertEquals(listOf("PUT", "DELETE", "DELETE"), calls.map { it.substringBefore(' ') })
        assertNull(s.shown("m", null, "s"))
    }

    @Test fun aRefusedReactionGoesBack() = runTest {
        val server = listOf(MessageReaction("👍", listOf(bot)))
        var answer: () -> String = { throw AgentChatApi.conflict(409, """{"error":{"code":"too_many_reactions","message":"Too many"}}""") }
        val s = store { _, _ -> answer() }
        s.toggle("🎉", "m", server, ana, "token", "team", "s")
        assertEquals(server, s.shown("m", server, "s"))
        assertEquals(R.string.mexerica_reactions_too_many, s.notice)
        answer = { throw AgentChatApi.conflict(403, """{"error":{"code":"forbidden","message":"No"}}""") }
        s.toggle("🎉", "m", server, ana, "token", "team", "s")
        assertEquals(server, s.shown("m", server, "s"))
        assertEquals(R.string.mexerica_reactions_failed, s.notice)
        answer = { """{"ok":true}""" }
        s.toggle("👍", "m", server, ana, "token", "team", "s")
        assertNull(s.notice)
        reads.note("s", reads.begin("s"))
        assertEquals("PUT agent/conversations/s/messages/m/reactions/👍 teamId=team", calls.last())
        val mine = listOf(MessageReaction("👍", listOf(bot, ana)))
        s.toggle("👍", "m", mine, ana, "token", "team", "s")
        assertEquals("DELETE agent/conversations/s/messages/m/reactions/👍 teamId=team", calls.last())
    }

    /** An emoji the server does not take (an older server's table) goes away without a word. */
    @Test fun anEmojiTheServerRefusesGoesAwayQuietly() = runTest {
        val odd = "🧑‍💻"
        val s = store { _, _ -> throw AgentChatApi.conflict(400, """{"error":{"code":"invalid_request","message":"emoji must be a single emoji"}}""") }
        s.toggle(odd, "m", null, ana, "token", "team", "s")
        assertNull(s.shown("m", null, "s"))
        assertNull(s.notice)
    }

    @Test fun aReactionIsOneEncodedPathSegment() {
        val url = "https://example.invalid/".toHttpUrl().newBuilder()
            .addPathSegments(MessageReactions.path("s1", "m1", "❤️")).build()
        assertEquals("/agent/conversations/s1/messages/m1/reactions/%E2%9D%A4%EF%B8%8F", url.encodedPath)
        val thumbs = "https://example.invalid/".toHttpUrl().newBuilder()
            .addPathSegments(MessageReactions.path("s1", "m1", "👍")).build()
        assertEquals("/agent/conversations/s1/messages/m1/reactions/%F0%9F%91%8D", thumbs.encodedPath)
    }

    /** The same cases as the server's `normalizeReactionEmoji` test, and a few more. */
    @Test fun anEmojiIsWhatTheServerTakes() {
        for (emoji in listOf("👍", "👍🏽", "🧑‍💻", "🇹🇼", "1️⃣", "❤️", "©️", "🏳️‍🌈", "🏴󠁧󠁢󠁳󠁣󠁴󠁿", "👨‍👩‍👧", "🦊", "🇧🇷", "🇪🇺", "🇺🇳", "🧑🏽‍💻", "🏴󠁧󠁢󠁥󠁮󠁧󠁿", "🏴󠁧󠁢󠁷󠁬󠁳󠁿"))
            assertEquals(emoji, MessageReactions.single(emoji))
        assertEquals("❤️", MessageReactions.single("❤"))
        assertEquals("©️", MessageReactions.single("©"))
        for (value in listOf("", "ok", "👍👍", "👍 ", "<script>", "👍".repeat(20), "⌘", "a", "1", "1️", "🇧🇷🇧🇷", "👍️", "🇧", "🇦🇦", "🇿🇿",
                "👨\u200D👩\u200D👧\u200D👦\u200D👦", "😀\u200D", "\u200D😀", "😀\u200D😀", "👍\u200D👍",
                "\uD83C\uDFF4\uDB40\uDC61\uDB40\uDC7F", "\uD83C\uDFF4\uDB40\uDC67\uDB40\uDC62\uDB40\uDC7F"))
            assertNull(value, MessageReactions.single(value))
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
