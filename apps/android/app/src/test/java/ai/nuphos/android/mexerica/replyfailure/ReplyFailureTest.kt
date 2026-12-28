package ai.nuphos.android.mexerica.replyfailure

import ai.nuphos.android.R
import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.Http
import ai.nuphos.android.model.AgentConversationDetail
import ai.nuphos.android.model.ChannelItem
import ai.nuphos.android.model.ChannelPost
import ai.nuphos.android.model.ChatMessage
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.decodeFromString
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Contract (MEP-430, MEP-52): the app with a server that announces channel reply failures, and with one a version behind. */
@OptIn(ExperimentalCoroutinesApi::class)
class ReplyFailureTest {
    private val include = listOf("replyFailures" to "include")

    @Test fun asksOnlyWhenTheServerAnnounces() = runTest {
        assertEquals(include, ReplyFailure.Ask { """{"roleAvatars":true,"channelReplyFailures":true}""" }.query())
        for (answer in listOf("""{"roleAvatars":true}""", """{"channelReplyFailures":"true"}""", """{"channelReplyFailures":false}""", "", "null"))
            assertEquals(answer, emptyList<Pair<String, String>>(), ReplyFailure.Ask { answer }.query())
    }

    @Test fun olderServerIsAskedOnceAndFailuresAreAskedAgain() = runTest {
        var calls = 0
        val old = ReplyFailure.Ask { calls++; throw AgentChatApi.Conflict.Other("route_not_found", "", 404) }
        assertTrue(old.query().isEmpty()); assertTrue(old.query().isEmpty())
        assertEquals(1, calls)
        var up = false
        val flaky = ReplyFailure.Ask { if (!up) throw java.io.IOException("down") else """{"channelReplyFailures":true}""" }
        assertTrue(flaky.query().isEmpty())
        up = true
        assertEquals(include, flaky.query())
    }

    private val yes = """{"channelReplyFailures":true}"""

    @Test fun aYesIsKeptPerServerForFiveMinutes() = runTest {
        var now = 0L
        val asked = mutableListOf<String>()
        val servers = ReplyFailure.Servers(clock = { now })
        fun chat(server: String) = ReplyFailure.Ask(server, servers) { asked += server; yes }
        val first = chat("one")
        repeat(3) { assertEquals(include, first.query()) }
        assertEquals(include, chat("one").query())
        assertEquals(include, chat("two").query())
        assertEquals(listOf("one", "two"), asked)
        now = ReplyFailure.Servers.TTL_MILLIS
        assertEquals("an open chat does not ask again", include, first.query())
        assertEquals(listOf("one", "two"), asked)
        assertEquals(include, chat("one").query())
        assertEquals(listOf("one", "two", "one"), asked)
        now -= 1
        assertEquals("a clock set back keeps nothing", include, chat("one").query())
        assertEquals(4, asked.size)
    }

    @Test fun aNoAnOldServerAndAFailureAreNeverKept() = runTest {
        val servers = ReplyFailure.Servers()
        val answers = listOf<() -> String>(
            { "{}" }, { throw AgentChatApi.Conflict.Other("route_not_found", "", 404) },
            { throw AgentChatApi.Conflict.Other("internal", "", 500) }, { throw java.io.IOException("down") }, { yes })
        var calls = 0
        // Each chat finds what the server says now, so one that was updated is noticed.
        val asks = answers.map { ReplyFailure.Ask("one", servers) { calls++; answers[calls - 1]() }.query() }
        assertEquals(listOf(emptyList(), emptyList(), emptyList(), emptyList(), include), asks)
        assertEquals(answers.size, calls)
    }

    @Test fun whatHomeReadIsTheAnswer() = runTest {
        val servers = ReplyFailure.Servers()
        var calls = 0
        fun chat(server: String = "one") = ReplyFailure.Ask(server, servers) { calls++; yes }
        servers.learn("one", yes)
        assertEquals(include, chat().query())
        assertEquals(0, calls)
        assertEquals(include, chat("two").query())
        assertEquals(1, calls)
        servers.learn("one", "{}")
        assertEquals("a no is read again before it is trusted", include, chat().query())
        assertEquals(2, calls)
    }

    @Test fun closingTheChatThatAskedLeavesTheOtherItsAnswer() = runTest {
        val servers = ReplyFailure.Servers(scope = backgroundScope)
        val answer = CompletableDeferred<String>()
        var calls = 0
        fun chat() = ReplyFailure.Ask("one", servers) { calls++; answer.await() }
        val closed = launch { chat().query() }
        runCurrent()
        val open = async { chat().query() }
        runCurrent()
        closed.cancelAndJoin()
        answer.complete(yes)
        assertEquals(include, open.await())
        assertEquals(1, calls)
    }

    @Test fun aSharedRequestThatFailsIsAskedAgainByTheChatThatWaited() = runTest {
        val servers = ReplyFailure.Servers(scope = CoroutineScope(SupervisorJob() + StandardTestDispatcher(testScheduler)))
        val answer = CompletableDeferred<String>()
        val first = async { ReplyFailure.Ask("one", servers) { answer.await() }.query() }
        runCurrent()
        val second = async { ReplyFailure.Ask("one", servers) { yes }.query() }
        runCurrent()
        answer.completeExceptionally(java.io.IOException("down"))
        assertEquals(emptyList<Pair<String, String>>(), first.await())
        assertEquals(include, second.await())
    }

    private fun post(id: String, role: String, sender: String, at: String, text: String = "Hi") =
        ChannelPost.from(Http.json.decodeFromString<ChatMessage>("""{"id":"$id","role":"user","metadata":{"version":1,"sender":{"type":"$role","id":"$sender","displayName":"N"},"sentAt":"$at"},"parts":[{"type":"text","text":"$text"}]}"""))!!

    private fun event(json: String): AgentConversationDetail.TimelineEvent = Http.json.decodeFromString(json)

    @Test fun drawnWhenAskedAndIgnoredWhenNot() {
        val mine = post("m1", "user", "diana", "2026-11-03T09:20:00.000Z")
        val asked = event("""{"kind":"agent_reply_failed","at":"2026-11-03T09:20:05Z","text":"A Bot could not reply.","agentId":"bot","reason":"tools"}""")
        val items = ChannelPost.items(listOf(mine), listOf(asked), emptyList())
        assertEquals(listOf("time.m1", "post.m1", "failed.bot"), items.map { it.key })
        val failed = items[2] as ChannelItem.ReplyFailed
        assertEquals("m1", failed.post?.id)
        assertEquals(R.string.reply_failed_tools, ReplyFailure.text(failed.reason))
        // Not asked: the server sends no such line, and an older one's line carries no reason.
        val old = event("""{"kind":"agent_reply_failed","at":"2026-11-03T09:20:05Z","text":"Ops couldn’t reply.","agentId":"bot","cause":"usage_limit"}""")
        assertEquals(listOf("time.m1", "post.m1"), ChannelPost.items(listOf(mine), listOf(old), emptyList()).map { it.key })
    }

    @Test fun noModelChosenIsToldInAnEmptyChat() {
        // A new bot's introduction failed: nobody wrote anything, so there is no post and no Try again (MEP-559).
        val asked = event("""{"kind":"agent_reply_failed","at":"2026-11-03T09:20:05Z","text":"A Bot could not reply.","agentId":"bot","reason":"no_model"}""")
        val items = ChannelPost.items(emptyList(), listOf(asked), emptyList())
        assertEquals(listOf("failed.bot"), items.map { it.key })
        val failed = items.single() as ChannelItem.ReplyFailed
        assertEquals(null, failed.post)
        assertEquals(R.string.reply_failed_no_model, ReplyFailure.text(failed.reason))
        // A code the app has not heard of still reads as unknown, so an older app is safe with a newer server.
        assertEquals(R.string.reply_failed_unknown, ReplyFailure.text("no_model_yet"))
    }

    @Test fun unknownReasonReadsAsUnknown() {
        assertEquals(R.string.reply_failed_unknown, ReplyFailure.text("brand_new"))
        assertEquals(R.string.reply_failed_unknown, ReplyFailure.text(null))
    }
}
