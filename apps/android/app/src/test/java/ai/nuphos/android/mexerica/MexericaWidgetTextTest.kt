package ai.nuphos.android.mexerica

import ai.nuphos.android.widget.BotWidgetSnapshot
import ai.nuphos.android.widget.BotWidgetSnapshot.State
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test

class MexericaWidgetTextTest {
    private val bot = BotWidgetSnapshot.Bot("team-1", "chat-1", "bot-1", "Bot de Teste", null, null, null, 0L,
        "Mensagem fictícia com dado privado", State.Unread)

    @Test fun theBubbleShowsTheStateAndNotThePost() {
        assertEquals("Mensagem nova", MexericaWidgetText.post("Mensagem nova"))
    }

    @Test fun talkBackReadsTheNameAndTheStateAndNotThePost() {
        val label = MexericaWidgetText.label(bot.name, "Mensagem nova")
        assertEquals("Bot de Teste, Mensagem nova", label)
        assertFalse(label.contains(bot.lastMessage!!))
    }
}
