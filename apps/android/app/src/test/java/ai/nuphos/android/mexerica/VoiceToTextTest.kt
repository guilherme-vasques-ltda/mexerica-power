package ai.nuphos.android.mexerica

import ai.nuphos.android.mexerica.voice.ChosenVoiceTransport
import ai.nuphos.android.mexerica.voice.VoiceApi
import ai.nuphos.android.mexerica.voice.VoiceCapabilities
import ai.nuphos.android.mexerica.voice.VoiceKey
import ai.nuphos.android.mexerica.voice.VoiceToText
import ai.nuphos.android.mexerica.voice.VoiceTranscript
import ai.nuphos.android.voice.Transcript
import ai.nuphos.android.voice.VoiceFailure
import ai.nuphos.android.voice.WhisperTransport
import com.sun.net.httpserver.HttpServer
import kotlinx.coroutines.runBlocking
import okhttp3.OkHttpClient
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.net.InetSocketAddress
import java.util.concurrent.atomic.AtomicInteger

class VoiceToTextTest {
    private val offer = VoiceCapabilities(emptyList(), listOf("openai", "google", "xai"), emptyList(), emptyList(), listOf("openai", "google"), 1800, 60)
    private val keys = listOf(VoiceKey("openai", "WXYZ", true), VoiceKey("google", "ABCD", false))

    @Test fun dictationGoesToTheChosenProviderOnlyWhileOfferedWithAWorkingKey() {
        assertEquals("openai", VoiceToText.provider("openai", offer, keys))
        assertNull(VoiceToText.provider(VoiceToText.SERVER, offer, keys))
        assertNull(VoiceToText.provider("google", offer, keys))
        assertNull(VoiceToText.provider("xai", offer, listOf(VoiceKey("xai", "WXYZ", true))))
        assertNull(VoiceToText.provider("openai", null, keys))
        assertNull(VoiceToText.provider("openai", offer.forOrigin("http://api.example.test"), keys))
    }

    @Test fun aTranscriptIsOnlyTheServersTextAndLanguage() {
        assertEquals(VoiceTranscript("Olá", "pt"), VoiceTranscript.parse("{\"text\":\"Olá\",\"language\":\"pt\"}"))
        assertEquals(VoiceTranscript("", null), VoiceTranscript.parse("{\"text\":\"\",\"language\":null}"))
        assertNull(VoiceTranscript.parse("{\"language\":\"pt\"}"))
        assertNull(VoiceTranscript.parse("<html>"))
    }

    private class Server(var used: Int = 0) : WhisperTransport {
        override suspend fun transcribe(file: File, token: String, teamId: String, prompt: String): Transcript {
            used++
            return Transcript("server", null)
        }
    }

    private fun recording() = File.createTempFile("dictation", ".m4a").apply { writeBytes(byteArrayOf(0, 0, 0, 0x18)); deleteOnExit() }

    @Test fun theChosenProviderGetsTheRecordingOnceAndAnythingElseStaysOnTheServersDictation() {
        val posts = AtomicInteger()
        var form = ""
        var answer = 200
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply {
            createContext("/mexerica-voice/transcription") { exchange ->
                posts.incrementAndGet()
                form = exchange.requestBody.readBytes().decodeToString()
                val page = (if (answer == 200) "{\"text\":\" Olá, tudo bem? \",\"language\":\"pt\"}" else "{\"error\":{\"code\":\"voice_provider_limited\"}}").toByteArray()
                exchange.sendResponseHeaders(answer, page.size.toLong())
                exchange.responseBody.use { it.write(page) }
                exchange.close()
            }
            start()
        }
        try {
            val origin = "http://127.0.0.1:${server.address.port}"
            val fallback = Server()
            var chosen = "openai"
            val transport = ChosenVoiceTransport(fallback, { chosen }, { offer to keys }, { VoiceApi(it, OkHttpClient(), origin) })
            runBlocking {
                assertEquals(Transcript("Olá, tudo bem?", "pt"), transport.transcribe(recording(), "token", "team", "Mexerica"))
                assertEquals(1, posts.get())
                assertTrue(form.contains("name=\"provider\"\r\n\r\nopenai"))
                assertTrue(form.contains("name=\"prompt\"\r\n\r\nMexerica"))
                assertTrue(form.contains("filename=\"dictation.m4a\""))
                assertTrue(form.contains("Content-Type: audio/mp4"))
                assertEquals(0, fallback.used)

                for (other in listOf(VoiceToText.SERVER, "google", "xai")) {
                    chosen = other
                    assertEquals("server", transport.transcribe(recording(), "token", "team", "").text)
                }
                assertEquals(3, fallback.used)
                assertEquals(1, posts.get())
            }
            chosen = "openai"
            answer = 429
            val busy = assertThrows(VoiceFailure::class.java) { runBlocking { transport.transcribe(recording(), "token", "team", "") } }
            assertEquals(429, busy.status)
            assertEquals(2, posts.get())

            val plain = ChosenVoiceTransport(fallback, { "openai" }, { offer to keys }, { VoiceApi(it, OkHttpClient(), "http://api.example.test") })
            assertThrows(VoiceFailure::class.java) { runBlocking { plain.transcribe(recording(), "token", "team", "") } }
            assertEquals(2, posts.get())
        } finally {
            server.stop(0)
        }
    }
}
