package ai.nuphos.android.mexerica.reactions

import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.model.ChatMessage
import ai.nuphos.android.model.ChatPart
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class BotStickerTest {
    private fun data(art: String?, mood: String?) = JsonValue.Obj(buildMap {
        art?.let { put("art", JsonValue.Str(it)) }
        mood?.let { put("mood", JsonValue.Str(it)) }
    })

    private fun reply(vararg parts: ChatPart) = ChatMessage(id = "m1", role = ChatMessage.Role.Assistant, parts = parts.toList())

    @Test fun readsOnlyAStickerItCanDraw() {
        assertEquals(BotSticker("berga", "uau"), BotSticker.from("sticker", data("berga", "uau")))
        assertEquals("file:///android_asset/figurinhas/berga/uau.webp", BotSticker("berga", "uau").asset)
        assertNull(BotSticker.from("steering", data("berga", "uau")))
        assertNull(BotSticker.from("sticker", data("../x", "uau")))
        assertNull(BotSticker.from("sticker", data("berga", "raiva")))
        assertNull(BotSticker.from("sticker", data(null, "uau")))
    }

    @Test fun drawsTheStickerOnlyInPlaceOfTheEmojiThatClosesTheText() {
        val art = ChatPart.Data("sticker", data = data("berga", "comemorar"))
        val message = reply(ChatPart.Text(text = "Antes"), ChatPart.Text(text = "Feito! 🎉"), art)
        assertEquals(BotSticker.Closing(BotSticker("berga", "comemorar"), "Feito!"), BotSticker.closing("text.m1.1", message))
        assertNull(BotSticker.closing("text.m1.0", message))
        assertNull(BotSticker.closing("text.m2.1", message))
        assertEquals("", BotSticker.closing("text.m1.0", reply(ChatPart.Text(text = "🎉"), art))?.text)
        assertNull(BotSticker.closing("text.m1.0", reply(ChatPart.Text(text = "Feito 👍"), art)))
        assertEquals("    val x = 1", BotSticker.closing("text.m1.0", reply(ChatPart.Text(text = "    val x = 1 🎉"), art))?.text)
    }

    @Test fun aReplySplitAroundDownloadsClosesInItsLastSegment() {
        val art = ChatPart.Data("sticker", data = data("berga", "comemorar"))
        val citation = "![f](https://nuphos.ai/_reply-images/0123456789abcdef01234567)"
        val message = reply(ChatPart.Text(text = "Aqui:\n\n$citation\n\nPronto! 🎉"), art)
        assertEquals("Pronto!", BotSticker.closing("text.m1.0.2", message)?.text?.trim())
        assertNull(BotSticker.closing("text.m1.0.0", message))
    }

    @Test fun anOldAppKeepsThePartAsData() {
        val part = ChatPart.from(JsonValue.Obj(mapOf("type" to JsonValue.Str("data-sticker"), "data" to data("berga", "uau"))))
        assertEquals(ChatPart.Data("sticker", data = data("berga", "uau")), part)
    }
}
