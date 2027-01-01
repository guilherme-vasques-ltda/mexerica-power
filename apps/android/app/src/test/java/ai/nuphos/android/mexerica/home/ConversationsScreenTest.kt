package ai.nuphos.android.mexerica.home

import ai.nuphos.android.mexerica.home.ConversationsScreen.Chats
import ai.nuphos.android.mexerica.home.ConversationsScreen.ChatsWithCard
import ai.nuphos.android.mexerica.home.ConversationsScreen.Loading
import ai.nuphos.android.mexerica.home.ConversationsScreen.Prompt
import org.junit.Assert.assertEquals
import org.junit.Test

class ConversationsScreenTest {
    private fun screen(noComputer: Boolean, loaded: Boolean, rows: Boolean, narrowed: Boolean = false) =
        ConversationsScreen.of(noComputer, loaded, rows, narrowed)

    @Test fun chatsShowUnderACardWithNoComputer() {
        assertEquals(ChatsWithCard, screen(noComputer = true, loaded = true, rows = true))
        assertEquals(Chats, screen(noComputer = true, loaded = true, rows = true, narrowed = true))
    }

    @Test fun thePromptIsOnlyForAListWithNothingInIt() {
        assertEquals(Prompt, screen(noComputer = true, loaded = true, rows = false))
        assertEquals(Loading, screen(noComputer = true, loaded = false, rows = false))
    }

    @Test fun aComputerLeavesTheListAsItWas() {
        assertEquals(Chats, screen(noComputer = false, loaded = true, rows = false))
        assertEquals(Chats, screen(noComputer = false, loaded = false, rows = true))
        assertEquals(Loading, screen(noComputer = false, loaded = false, rows = false))
    }
}
