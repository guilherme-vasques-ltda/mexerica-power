package ai.nuphos.android.mexerica

import ai.nuphos.android.mexerica.voice.VoiceCapabilities
import ai.nuphos.android.mexerica.voice.VoiceKey
import ai.nuphos.android.mexerica.voice.VoiceUse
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

    // The Voice screen in blocks: announced by `settingsV2: true` on the v1 offer, absent on older servers (MEP-940).
    private val relay = "\"relay\":{\"protocol\":1,\"audio\":[\"pcm16-24k\"],\"maxCallSeconds\":1800,\"providers\":[\"google\"]}"
    private fun offer(extra: String) =
        VoiceCapabilities.parse("{\"voice\":{\"version\":1,\"keys\":[\"openai\",\"google\"],\"stt\":[\"openai\"],\"tts\":[\"google\"],$extra$relay,$limits}}")

    @Test fun withoutTheFieldTheEarlierScreenStays() {
        assertEquals(false, offer("")?.settingsV2)
    }

    @Test fun theFieldShowsTheBlocksAndChangesNothingElse() {
        val blocks = offer("\"settingsV2\":true,")!!
        assertEquals(true, blocks.settingsV2)
        assertEquals(offer(""), blocks.copy(settingsV2 = false))
    }

    @Test fun onlyAJsonTrueShowsTheBlocks() {
        listOf("false", "1", "\"true\"", "null", "{}", "[true]").forEach {
            assertEquals(it, false, VoiceCapabilities.parse("{\"voice\":{\"version\":1,\"settingsV2\":$it,$limits}}")?.settingsV2)
        }
    }

    @Test fun aPlainHttpServerKeepsTheBlocksToSayWhyVoiceIsOff() {
        val insecure = offer("\"settingsV2\":true,")!!.forOrigin("http://api.example.test")
        assertEquals(true, insecure.settingsV2)
        assertEquals(true, insecure.insecureServer)
        assertEquals(emptyList<VoiceUse>(), insecure.uses("openai"))
    }

    @Test fun eachKeyServesTheBlocksItsProviderIsOfferedIn() {
        val blocks = offer("\"settingsV2\":true,")!!
        assertEquals(listOf(VoiceUse.DICTATION), blocks.uses("openai"))
        assertEquals(listOf(VoiceUse.BOT_VOICE, VoiceUse.LIVE_CONVERSATION), blocks.uses("google"))
        assertEquals(emptyList<VoiceUse>(), blocks.uses("xai"))
    }
}
