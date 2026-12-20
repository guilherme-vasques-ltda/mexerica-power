package ai.nuphos.android.mexerica

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ConversationSwipePreferenceTest {
    @Test fun defaultsMatchTheCurrentSwipes() {
        val settings = ConversationSwipeSettings.from(leading = null, trailing = null, fullSwipe = false)
        assertEquals(ConversationSwipeChoice.Pin, settings.leading)
        assertEquals(ConversationSwipeChoice.Archive, settings.trailing)
        assertEquals(false, settings.fullSwipe)
    }

    @Test fun savedValuesReadBackAndUnknownValuesFallBackToDefaults() {
        val saved = ConversationSwipeSettings.from(leading = "archive", trailing = "none", fullSwipe = true)
        assertEquals(ConversationSwipeChoice.Archive, saved.leading)
        assertEquals(ConversationSwipeChoice.None, saved.trailing)
        assertEquals(true, saved.fullSwipe)

        val invalid = ConversationSwipeSettings.from(leading = "bogus", trailing = "", fullSwipe = false)
        assertEquals(ConversationSwipeChoice.Pin, invalid.leading)
        assertEquals(ConversationSwipeChoice.Archive, invalid.trailing)
    }

    @Test fun rightAndLeftMapToTheEdgesInLtrAndRtl() {
        assertEquals(ConversationSwipeEdge.Leading, conversationSwipeEdge(ConversationSwipeSide.Right, rtl = false))
        assertEquals(ConversationSwipeEdge.Trailing, conversationSwipeEdge(ConversationSwipeSide.Left, rtl = false))
        assertEquals(ConversationSwipeEdge.Trailing, conversationSwipeEdge(ConversationSwipeSide.Right, rtl = true))
        assertEquals(ConversationSwipeEdge.Leading, conversationSwipeEdge(ConversationSwipeSide.Left, rtl = true))
    }

    @Test fun unavailableActionsAreOmitted() {
        val noPin = ConversationSwipeRow(canPin = false, canArchive = true, isBot = false)
        val noArchive = ConversationSwipeRow(canPin = true, canArchive = false, isBot = true)
        assertNull(resolveConversationSwipe(ConversationSwipeChoice.Pin, noPin))
        assertNull(resolveConversationSwipe(ConversationSwipeChoice.Archive, noArchive))
        assertNull(resolveConversationSwipe(ConversationSwipeChoice.None, ConversationSwipeRow(true, true, false)))
        assertEquals(ConversationSwipeCommand.Pin, resolveConversationSwipe(ConversationSwipeChoice.Pin, noArchive))
    }

    @Test fun archivingABotAsksForConfirmation() {
        val bot = ConversationSwipeRow(canPin = true, canArchive = true, isBot = true)
        val chat = ConversationSwipeRow(canPin = true, canArchive = true, isBot = false)
        assertEquals(ConversationSwipeCommand.Archive(confirms = true),
            resolveConversationSwipe(ConversationSwipeChoice.Archive, bot))
        assertEquals(ConversationSwipeCommand.Archive(confirms = false),
            resolveConversationSwipe(ConversationSwipeChoice.Archive, chat))
    }

    @Test fun eachEdgeReadsItsOwnChoice() {
        val settings = ConversationSwipeSettings(leading = ConversationSwipeChoice.None, trailing = ConversationSwipeChoice.Pin)
        assertEquals(ConversationSwipeChoice.None, settings.choice(ConversationSwipeEdge.Leading))
        assertEquals(ConversationSwipeChoice.Pin, settings.choice(ConversationSwipeEdge.Trailing))
    }
}
