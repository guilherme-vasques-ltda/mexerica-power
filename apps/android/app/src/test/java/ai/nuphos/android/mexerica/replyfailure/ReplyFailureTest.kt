package ai.nuphos.android.mexerica.replyfailure

import ai.nuphos.android.R
import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.Http
import ai.nuphos.android.model.AgentConversationDetail
import ai.nuphos.android.model.ChannelItem
import ai.nuphos.android.model.ChannelPost
import ai.nuphos.android.model.ChatMessage
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.decodeFromString
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Contract (MEP-430, MEP-52): the app with a server that announces channel reply failures, and with one a version behind. */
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
