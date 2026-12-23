package ai.nuphos.android.mexerica

import ai.nuphos.android.mexerica.voice.ReadAloudText
import ai.nuphos.android.mexerica.voice.VoiceCapabilities
import ai.nuphos.android.mexerica.voice.VoiceKey
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ReadAloudTextTest {
    private val offered = VoiceCapabilities(emptyList(), listOf("openai", "google", "xai"), emptyList(), listOf("openai", "google"), emptyList(), 1800, 60)
    private val openai = VoiceKey("openai", "WXYZ", true)

    @Test
    fun providerReadsOnlyWhenChosenOfferedAndWorking() {
        assertEquals("openai", ReadAloudText.voice("openai", offered, listOf(openai)))
        assertEquals("device", ReadAloudText.voice("device", offered, listOf(openai)))
        assertEquals("device", ReadAloudText.voice("xai", offered, listOf(VoiceKey("xai", "ABCD", true))))
        assertEquals("device", ReadAloudText.voice("google", offered, listOf(VoiceKey("google", "ABCD", false))))
        assertEquals("device", ReadAloudText.voice("openai", null, listOf(openai)))
    }

    @Test
    fun aSavedProviderTheServerStopsOfferingReadsWithThePhone() {
        val ended = offered.copy(tts = listOf("google"))
        assertEquals("openai", ReadAloudText.voice("openai", offered, listOf(openai)))
        assertEquals("device", ReadAloudText.voice("openai", ended, listOf(openai)))
    }

    @Test
    fun aServerThatReadsWithNoProviderLeavesOnlyThePhone() {
        val phoneOnly = offered.copy(tts = emptyList(), speechVoices = emptyList())
        listOf("openai", "google", "xai").forEach { provider ->
            assertEquals("device", ReadAloudText.voice(provider, phoneOnly, listOf(VoiceKey(provider, "ABCD", true))))
        }
    }

    @Test
    fun aReplyRefusedByTheServerGoesOnWithThePhoneButAPreviewDoesNot() {
        assertTrue(ReadAloudText.goesOnWithDevice("not_found", preview = false))
        assertFalse(ReadAloudText.goesOnWithDevice("not_found", preview = true))
        assertFalse(ReadAloudText.goesOnWithDevice("voice_key_invalid", preview = false))
        assertFalse(ReadAloudText.goesOnWithDevice(null, preview = false))
    }

    @Test
    fun codeAndLinkTargetsAreLeftOut() {
        assertEquals(
            "Pronto\nVeja o PR e rode bun test:\nfeito",
            ReadAloudText.speakable("## Pronto\n\nVeja [o PR](https://example.test/1) e rode `bun test`:\n\n```sh\nbun test\n```\n\n- **feito**"),
        )
    }

    @Test
    fun aLoneTildeIsKeptAndOnlyTheMarksOfAPairAreDropped() {
        assertEquals("Copiei ~/a e~/b, de ~3 GB a~5 GB.", ReadAloudText.speakable("Copiei ~/a e~/b, de ~3 GB a~5 GB."))
        assertEquals("~3 GB e antigo, fim", ReadAloudText.speakable("**~3 GB** e ~~antigo~~, **~~fim~~**"))
    }

    @Test
    fun codeFencedWithTildesLongerFencesOrLeftOpenIsNeverHeard() {
        assertEquals("", ReadAloudText.speakable("~~~sh\necho oi\n~~~"))
        assertEquals("Antes\nDepois", ReadAloudText.speakable("Antes\n````md\n```\ndentro\n```\n````\nDepois"))
        assertEquals("Veja:", ReadAloudText.speakable("Veja:\n```ts\nconst a = 1"))
        assertEquals("", ReadAloudText.speakable("    const x = 1;"))
        assertEquals("Texto\nDepois", ReadAloudText.speakable("Texto\n\n    código\n\nDepois"))
        assertEquals("", ReadAloudText.speakable("> ~~~sh\n> echo oi\n> ~~~"))
    }

    @Test
    fun longTextSplitsAtSentenceEnds() {
        val text = "Uma frase curta. ".repeat(400)
        val parts = ReadAloudText.chunks(text, 1000)
        assertTrue(parts.all { it.length <= 1000 && it.endsWith(".") })
        assertEquals(text.trim(), parts.joinToString(" "))
    }
}
