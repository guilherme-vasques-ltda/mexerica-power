package ai.nuphos.android.mexerica

import ai.nuphos.android.mexerica.voice.SpeechChoice
import ai.nuphos.android.mexerica.voice.SpeechVoiceOffer
import ai.nuphos.android.mexerica.voice.SpeechVoices
import ai.nuphos.android.mexerica.voice.VoiceApi
import ai.nuphos.android.mexerica.voice.VoiceCapabilities
import com.sun.net.httpserver.HttpServer
import kotlinx.coroutines.runBlocking
import okhttp3.OkHttpClient
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.net.InetSocketAddress

class SpeechVoicesTest {
    private val openai = """{"models":["gpt-4o-mini-tts"],"voices":["marin","cedar"],"chosen":{"model":"gpt-4o-mini-tts","voice":"cedar"}}"""
    private val xai = """{"models":[],"voices":["eve","ara"],"chosen":{"model":null,"voice":"eve"}}"""

    @Test
    fun readsEachOfferedProviderWithTheChoice() {
        assertEquals(
            mapOf(
                "openai" to SpeechVoiceOffer(listOf("gpt-4o-mini-tts"), listOf("marin", "cedar"), SpeechChoice("gpt-4o-mini-tts", "cedar")),
                "xai" to SpeechVoiceOffer(emptyList(), listOf("eve", "ara"), SpeechChoice(null, "eve")),
            ),
            SpeechVoices.parse("""{"voices":{"openai":$openai,"xai":$xai,"elevenlabs":{"voices":1}}}"""),
        )
        assertEquals(emptyMap<String, SpeechVoiceOffer>(), SpeechVoices.parse("""{"voices":{}}"""))
    }

    @Test
    fun aBrokenEntryFailsTheWholeAnswer() {
        for (broken in listOf(
            "<html>",
            """{"voices":[]}""",
            """{"voices":{"xai":{"models":[],"voices":[],"chosen":{"model":null,"voice":"eve"}}}}""",
            """{"voices":{"xai":{"models":"none","voices":["eve"],"chosen":{"model":null,"voice":"eve"}}}}""",
            """{"voices":{"xai":{"models":[],"voices":["eve"],"chosen":{"voice":""}}}}""",
            """{"voices":{"openai":{"models":["m"],"voices":["v"],"chosen":{"model":4,"voice":"v"}}}}""",
        )) assertNull(broken, SpeechVoices.parse(broken))
        assertEquals(SpeechChoice(null, "ara"), SpeechVoices.parseChoice("""{"chosen":{"model":null,"voice":"ara"}}"""))
        assertNull(SpeechVoices.parseChoice("""{"chosen":{"model":null}}"""))
        assertEquals("Marin", SpeechVoices.label("marin"))
    }

    @Test
    fun theChoiceIsOfferedOnlyWhereTheServerSays() {
        val older = """{"voice":{"version":1,"call":[],"keys":["xai"],"realtime":[],"tts":["xai"],"stt":[],"limits":{"maxCallSeconds":1800,"silenceSeconds":60}}}"""
        assertEquals(emptyList<String>(), VoiceCapabilities.read(older)?.speechVoices)
        val newer = older.replace("\"stt\":[]", "\"stt\":[],\"speechVoices\":[\"xai\",\"elevenlabs\"]")
        assertEquals(listOf("xai"), VoiceCapabilities.read(newer)?.speechVoices)
        assertEquals(emptyList<String>(), VoiceCapabilities.read(newer)?.forOrigin("http://example.test")?.speechVoices)
    }

    @Test
    fun aPreviewSendsItsChoiceAndAReplyDoesNot() {
        val bodies = mutableListOf<String>()
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply {
            createContext("/mexerica-voice/speech") { exchange ->
                bodies += exchange.requestBody.readBytes().decodeToString()
                exchange.responseHeaders.add("Content-Type", "audio/mpeg")
                exchange.sendResponseHeaders(200, 1)
                exchange.responseBody.use { it.write(byteArrayOf(1)) }
            }
            start()
        }
        try {
            val api = VoiceApi("token", OkHttpClient(), "http://127.0.0.1:${server.address.port}")
            runBlocking {
                api.speech("xai", "Oi", SpeechChoice(null, "leo"))
                api.speech("xai", "Oi")
            }
            assertTrue(bodies[0], bodies[0].contains("\"voice\":\"leo\"") && bodies[0].contains("\"model\":null"))
            assertTrue(bodies[1], !bodies[1].contains("\"voice\""))
        } finally {
            server.stop(0)
        }
    }
}
