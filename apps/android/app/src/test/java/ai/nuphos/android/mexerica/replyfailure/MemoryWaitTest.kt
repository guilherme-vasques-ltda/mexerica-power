package ai.nuphos.android.mexerica.replyfailure

import ai.nuphos.android.data.Http
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.model.ChannelAgent
import ai.nuphos.android.model.ChannelItem
import ai.nuphos.android.model.ChannelPost
import ai.nuphos.android.model.ChatMessage
import ai.nuphos.android.session.RuntimeObservation
import kotlinx.serialization.decodeFromString
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** A message that waits for memory on the Bot's computer, as its chat tells it. */
class MemoryWaitTest {
    private fun waits(phase: String, reason: String) = RuntimeObservation.waitsForMemory(JsonValue.parse(
        """{"schemaVersion":2,"state":"idle","phase":"$phase","lastOutcome":{"error":{"message":"x","data":{"reason":"$reason"}}}}"""))

    @Test fun onlyAMessageHeldForMemoryWaitsForIt() {
        assertTrue(waits("failed", "machine_memory_full"))
        assertFalse(waits("failed", "usage_limit"))
        assertFalse(waits("running", "machine_memory_full"))
        assertFalse(RuntimeObservation.waitsForMemory(null))
    }

    private fun post(id: String, role: String) = ChannelPost.from(Http.json.decodeFromString<ChatMessage>(
        """{"id":"$id","role":"user","metadata":{"version":1,"sender":{"type":"$role","id":"$role","displayName":"N"},"sentAt":"2026-11-03T09:20:00.000Z"},"parts":[{"type":"text","text":"Hi"}]}"""))!!

    private fun last(posts: List<ChannelPost>, typing: List<ChannelAgent> = emptyList(), waits: Boolean = true) =
        ChannelPost.items(posts, emptyList(), typing, waitsForMemory = waits).lastOrNull()

    @Test fun toldUnderTheUnansweredMessageUntilItStartsOrIsAnswered() {
        val mine = post("m1", "user")
        assertEquals(ChannelItem.MemoryWait, last(listOf(mine)))
        assertEquals(ChannelItem.MemoryWait, last(emptyList()))
        assertEquals("post.m1", last(listOf(mine), waits = false)?.key)
        assertEquals("typing", last(listOf(mine), typing = listOf(ChannelAgent("bot", "Ops")))?.key)
        assertEquals("post.r1", last(listOf(mine, post("r1", "agent")))?.key)
    }
}
