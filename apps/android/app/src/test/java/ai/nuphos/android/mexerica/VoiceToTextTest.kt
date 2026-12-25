package ai.nuphos.android.mexerica

import ai.nuphos.android.mexerica.voice.ChosenVoiceTransport
import ai.nuphos.android.mexerica.voice.VoiceApi
import ai.nuphos.android.mexerica.voice.VoiceCapabilities
import ai.nuphos.android.mexerica.voice.VoiceKey
import ai.nuphos.android.mexerica.voice.VoiceToText
import ai.nuphos.android.mexerica.voice.VoiceToTextFailure
import ai.nuphos.android.mexerica.voice.VoiceTranscript
import ai.nuphos.android.voice.Transcript
import ai.nuphos.android.voice.VoiceFailure
import ai.nuphos.android.voice.WhisperTransport
import com.sun.net.httpserver.HttpServer
import kotlinx.coroutines.runBlocking
import okhttp3.OkHttpClient
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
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

    @Test fun aPickBelongsToTheUserOnOneServerSoAThenBThenAKeepsAsPick() {
        val saved = mutableMapOf<String, String>()
        val a = VoiceToText.account("u1", "https://a.example/")
        val b = VoiceToText.account("u1", "https://b.example")
        saved[VoiceToText.keyFor(a)!!] = "google"
        saved[VoiceToText.keyFor(b)!!] = VoiceToText.SERVER
        assertEquals("google", saved[VoiceToText.keyFor(a)])
        assertEquals(VoiceToText.SERVER, saved[VoiceToText.keyFor(b)])
        assertEquals("u1@https://a.example", a)
        assertNull(VoiceToText.account(null, "https://a.example"))
        assertNull(VoiceToText.keyFor(null))
    }

    @Test fun dictationGoesToTheChosenProviderWhileOfferedWithAWorkingKey() {
        assertEquals("openai", VoiceToText.provider("openai", offer, keys))
        assertEquals("google", VoiceToText.provider("google", offer, listOf(VoiceKey("openai", "WXYZ", true), VoiceKey("google", "ABCD", true))))
    }

    @Test fun untilThePersonPicksAWorkingSavedKeyIsUsedInTheOfferOrder() {
        assertEquals("openai", VoiceToText.provider(null, offer, keys))
    }

    @Test fun aProviderThePersonPickedIsNeverSwappedDictationIsRefusedUntilTheyPickAgain() {
        assertNull(VoiceToText.provider("google", offer, keys))
        assertTrue(VoiceToText.lost("google", offer, keys))
        assertNull(VoiceToText.provider("xai", offer, keys + VoiceKey("xai", "WXYZ", true)))
        assertTrue(VoiceToText.lost("xai", offer, keys + VoiceKey("xai", "WXYZ", true)))
        assertTrue(VoiceToText.lost("openai", offer, emptyList()))
        assertEquals(false, VoiceToText.lost("openai", offer, keys))
        assertEquals(false, VoiceToText.lost(null, offer, emptyList()))
        assertEquals(false, VoiceToText.lost(VoiceToText.SERVER, offer, emptyList()))
        assertTrue(VoiceToText.lost("openai", null, keys))
        assertTrue(VoiceToText.lost("openai", offer.copy(stt = emptyList()), keys))
        assertTrue(VoiceToText.lost("openai", offer.forOrigin("http://api.example.test"), keys))
    }

    @Test fun standardDictationPickedOrNoUsableKeyKeepsTheServersDictation() {
        assertNull(VoiceToText.provider(VoiceToText.SERVER, offer, keys))
        assertNull(VoiceToText.provider(null, offer, listOf(VoiceKey("xai", "WXYZ", true))))
        assertNull(VoiceToText.provider(null, offer, listOf(VoiceKey("openai", "WXYZ", false))))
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
        var limitedCode = false
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply {
            createContext("/mexerica-voice/transcription") { exchange ->
                posts.incrementAndGet()
                form = exchange.requestBody.readBytes().decodeToString()
                val page = (if (answer == 200) "{\"text\":\" Olá, tudo bem? \",\"language\":\"pt\"}" else if (limitedCode) "{\"error\":{\"code\":\"voice_transcription_limited\"}}" else "{\"error\":{\"code\":\"voice_provider_limited\"}}").toByteArray()
                exchange.sendResponseHeaders(answer, page.size.toLong())
                exchange.responseBody.use { it.write(page) }
                exchange.close()
            }
            start()
        }
        try {
            val origin = "http://127.0.0.1:${server.address.port}"
            val fallback = Server()
            var chosen: String? = "openai"
            var usable = keys
            val transport = ChosenVoiceTransport(fallback, { chosen }, { offer to usable }, { VoiceApi(it, OkHttpClient(), origin) },
                explain = { code, _ -> if (code == "voice_transcription_limited") "explained" else null })
            runBlocking {
                assertEquals(Transcript("Olá, tudo bem?", "pt"), transport.transcribe(recording(), "token", "team", "Mexerica"))
                assertEquals(1, posts.get())
                assertTrue(form.contains("name=\"provider\"\r\n\r\nopenai"))
                assertTrue(form.contains("name=\"prompt\"\r\n\r\nMexerica"))
                assertTrue(form.contains("filename=\"dictation.m4a\""))
                assertTrue(form.contains("Content-Type: audio/mp4"))
                assertEquals(0, fallback.used)

                chosen = VoiceToText.SERVER
                assertEquals("server", transport.transcribe(recording(), "token", "team", "").text)
                chosen = null
                usable = listOf(VoiceKey("openai", "WXYZ", false))
                assertEquals("server", transport.transcribe(recording(), "token", "team", "").text)
                assertEquals(2, fallback.used)
                assertEquals(1, posts.get())
                usable = keys
            }
            chosen = "openai"
            answer = 429
            val busy = assertThrows(VoiceFailure::class.java) { runBlocking { transport.transcribe(recording(), "token", "team", "") } }
            assertEquals(429, busy.status)
            assertEquals(2, posts.get())
            // No credit left (402) and a missing key (409) read as "could not transcribe", yet would only be refused again.
            for ((status, passes) in listOf(402 to false, 409 to false, 413 to false, 415 to false, 502 to true, 504 to true)) {
                answer = status
                val said = assertThrows(VoiceFailure::class.java) { runBlocking { transport.transcribe(recording(), "token", "team", "") } }
                assertEquals("$status", passes, said.canRetry)
                if (status == 402) assertEquals(503, said.status)
            }
            posts.set(2)
            answer = 429
            limitedCode = true
            val explained = assertThrows(VoiceToTextFailure::class.java) { runBlocking { transport.transcribe(recording(), "token", "team", "") } }
            assertEquals("explained", explained.message)
            // Busy passes: the same recording may go again. A lost pick below would only be refused again.
            assertTrue(busy.canRetry); assertTrue(explained.canRetry)
            assertEquals(3, posts.get())

            chosen = "google"
            val refused = assertThrows(VoiceToTextFailure::class.java) {
                runBlocking { ChosenVoiceTransport(fallback, { chosen }, { offer to keys }, { VoiceApi(it, OkHttpClient(), origin) }, explain = { code, _ -> code }).transcribe(recording(), "token", "team", "") }
            }
            assertEquals(VoiceToText.LOST, refused.message)
            assertFalse(refused.canRetry)
            assertEquals(3, posts.get())
            assertEquals(2, fallback.used)

            chosen = "openai"
            val unknown = ChosenVoiceTransport(fallback, { chosen }, { null }, { VoiceApi(it, OkHttpClient(), origin) }, explain = { code, _ -> code })
            val unread = assertThrows(VoiceToTextFailure::class.java) { runBlocking { unknown.transcribe(recording(), "token", "team", "") } }
            assertEquals(VoiceToText.OFFLINE, unread.message)
            assertTrue(unread.canRetry)
            assertEquals(3, posts.get())
            assertEquals(2, fallback.used)
            chosen = null
            assertEquals("server", runBlocking { unknown.transcribe(recording(), "token", "team", "") }.text)
            assertEquals(3, fallback.used)

            // {}, 403 and 404 read as no offer (VoiceApiTest); an offer without stt has none to send to.
            for (read in listOf<Pair<VoiceCapabilities?, List<VoiceKey>>>(null to keys, offer.copy(stt = emptyList()) to keys)) {
                val none = ChosenVoiceTransport(fallback, { "openai" }, { read }, { VoiceApi(it, OkHttpClient(), origin) }, explain = { code, _ -> code })
                val held = assertThrows(VoiceToTextFailure::class.java) { runBlocking { none.transcribe(recording(), "token", "team", "") } }
                assertEquals(VoiceToText.LOST, held.message)
            }
            assertEquals(3, posts.get())
            assertEquals(3, fallback.used)

            val plain = ChosenVoiceTransport(fallback, { "openai" }, { offer to keys }, { VoiceApi(it, OkHttpClient(), "http://api.example.test") })
            assertThrows(VoiceFailure::class.java) { runBlocking { plain.transcribe(recording(), "token", "team", "") } }
            assertEquals(3, posts.get())
        } finally {
            server.stop(0)
        }
    }
}
