package ai.nuphos.android.mexerica

import ai.nuphos.android.mexerica.voice.VoiceCapabilities
import ai.nuphos.android.mexerica.voice.VoiceKey
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class VoiceCapabilitiesTest {
    private val limits = "\"limits\":{\"maxCallSeconds\":1800,\"silenceSeconds\":60}"

    @Test fun readsTheVersionOneOffer() {
        val offer = VoiceCapabilities.parse("{\"voice\":{\"version\":1,\"call\":[],\"keys\":[],\"realtime\":[],\"tts\":[],\"stt\":[],$limits}}")
        assertEquals(VoiceCapabilities(emptyList(), emptyList(), emptyList(), emptyList(), emptyList(), 1800, 60), offer)
    }

    @Test fun voiceOffOrUnknownStaysHidden() {
        assertNull(VoiceCapabilities.parse("{}"))
        assertNull(VoiceCapabilities.parse("not json"))
        assertNull(VoiceCapabilities.parse("{\"voice\":{\"version\":2,$limits}}"))
        listOf("true", "1.5", "\"1\"").forEach { assertNull(it, VoiceCapabilities.parse("{\"voice\":{\"version\":$it,$limits}}")) }
        assertEquals(listOf("openai", "google"),
            VoiceCapabilities.parse("{\"voice\":{\"version\":1,\"tts\":[\"openai\",7,null,\"google\"],$limits}}")?.tts)
    }

    @Test fun aNewerServerStaysUsableWithWhatThisAppKnows() {
        val newer = VoiceCapabilities.parse("{\"voice\":{\"version\":1,\"call\":[\"speech\",\"video\"],\"keys\":[\"openai\",\"elevenlabs\"],\"tts\":[\"google\",\"elevenlabs\"],\"extra\":true,$limits}}")!!
        assertEquals(listOf("speech"), newer.call)
        assertEquals(listOf("openai"), newer.keys)
        assertEquals(listOf("google"), newer.tts)
        assertEquals(emptyList<String>(), newer.stt)
    }

    @Test fun limitsAreNeverGuessed() {
        listOf("{}", "{\"maxCallSeconds\":0,\"silenceSeconds\":60}", "{\"maxCallSeconds\":\"1800\",\"silenceSeconds\":60}",
            "{\"maxCallSeconds\":true,\"silenceSeconds\":60}").forEach {
            assertNull(it, VoiceCapabilities.parse("{\"voice\":{\"version\":1,\"limits\":$it}}"))
        }
    }

    @Test fun savedKeysShowOnlyTheirLastFourForKnownProviders() {
        val key = "{\"provider\":\"openai\",\"last4\":\"WXYZ\",\"status\":\"ok\",\"checkedAt\":\"2026-12-05T12:00:00.000Z\"}"
        val list = VoiceKey.parseList("{\"keys\":[$key,{\"provider\":\"elevenlabs\",\"last4\":\"ABCD\",\"status\":\"ok\",\"checkedAt\":\"x\"}]}")
        assertNull(VoiceKey.parseList("{\"keys\":[$key,{\"provider\":\"xai\",\"last4\":\"sk-whole-key\",\"status\":\"ok\",\"checkedAt\":\"x\"}]}"))
        listOf("null", "{}", "7", "{\"provider\":\"\"}", "{\"provider\":1}").forEach { assertNull(it, VoiceKey.parseList("{\"keys\":[$it]}")) }
        assertEquals(listOf(VoiceKey("openai", "WXYZ", true, "2026-12-05T12:00:00.000Z")), list)
        assertEquals(false, VoiceKey.parseOne("{\"key\":${key.replace("\"ok\"", "\"invalid\"")}}")?.working)
        assertNull(VoiceKey.parseOne("{}"))
        assertNull(VoiceKey.parseList("{}"))
    }
}
