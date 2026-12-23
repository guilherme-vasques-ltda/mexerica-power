package ai.nuphos.android.mexerica

import ai.nuphos.android.mexerica.voice.BotCall
import ai.nuphos.android.mexerica.voice.BotDirectCall
import ai.nuphos.android.mexerica.voice.LiveValue
import ai.nuphos.android.mexerica.voice.LiveVoiceChoice
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The same conditions as iOS `BotDirectCallTests`: the owner's direct chat with a Bot offers the call (MEP-1724). */
class BotDirectCallTest {
    @Test fun onlyTheDirectBotSessionIsEligible() {
        assertTrue(allows())
        assertFalse(allows(directBotId = null))
        assertFalse(allows(sessionId = "channel"))
        assertFalse(allows(sessionId = "another-bot"))
        assertFalse(allows(directBotId = "channel", sessionId = "channel"))
        assertFalse(allows(directBotId = "", sessionId = ""))
    }

    @Test fun onlyTheActiveTeamAndSignInAreEligible() {
        assertFalse(allows(activeTeamId = null))
        assertFalse(allows(activeTeamId = "other-team"))
        assertFalse(allows(sessionTeamId = "other-team"))
        assertFalse(allows(channelTeamId = "", sessionTeamId = "", activeTeamId = ""))
        assertFalse(allows(currentSignIn = false))
        assertFalse(allows(consent = false))
    }

    @Test fun theViewerOwnsTheBotAndBothConversationsAreWritable() {
        assertFalse(allows(ownsBot = false))
        assertFalse(allows(channelWritable = false))
        assertFalse(allows(botWritable = false))
    }

    @Test fun aBotWithCallsOffKeepsTheButtonAndSaysWhy() {
        val own = LiveVoiceChoice("openai", "gpt-live-1.2", "marin")
        assertEquals(BotCall.Blocker.Unread, BotCall.blocker(null, listOf("openai")))
        assertEquals(BotCall.Blocker.Off, BotCall.blocker(LiveValue(false, own), listOf("openai")))
        assertEquals(BotCall.Blocker.Key, BotCall.blocker(LiveValue(true, own), listOf("google")))
        assertNull(BotCall.blocker(LiveValue(true, own), listOf("openai")))
        assertNull(BotCall.blocker(LiveValue(true, null), listOf("google")))
    }

    private fun allows(
        directBotId: String? = "bot", sessionId: String = "bot",
        channelTeamId: String = "team", sessionTeamId: String = "team", activeTeamId: String? = "team",
        currentSignIn: Boolean = true, consent: Boolean = true, ownsBot: Boolean = true,
        channelWritable: Boolean = true, botWritable: Boolean = true,
    ) = BotDirectCall.allows("channel", directBotId, sessionId, channelTeamId, sessionTeamId, activeTeamId,
        currentSignIn, consent, ownsBot, channelWritable, botWritable)
}
