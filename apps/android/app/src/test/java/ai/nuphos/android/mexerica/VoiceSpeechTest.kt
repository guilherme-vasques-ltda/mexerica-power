package ai.nuphos.android.mexerica

import ai.nuphos.android.mexerica.voice.VoiceApi
import com.sun.net.httpserver.HttpServer
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.runBlocking
import okhttp3.Call
import okhttp3.EventListener
import okhttp3.OkHttpClient
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import java.net.InetSocketAddress
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

class VoiceSpeechTest {
    /** Serves [size] bytes of audio, with or without saying how many. */
    private fun audioServer(size: Int, declared: Boolean) = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply {
        createContext("/mexerica-voice/speech") { exchange ->
            exchange.requestBody.readBytes()
            exchange.responseHeaders.add("Content-Type", "audio/mpeg")
            exchange.sendResponseHeaders(200, if (declared) size.toLong() else 0)
            runCatching { exchange.responseBody.use { it.write(ByteArray(size) { 7 }) } }
            exchange.close()
        }
        start()
    }

    @Test fun audioAboveTheLimitIsRefusedWithOrWithoutItsSize() {
        for (declared in listOf(true, false)) {
            val server = audioServer(17, declared)
            try {
                val api = VoiceApi("token", OkHttpClient(), "http://127.0.0.1:${server.address.port}", maxSpeechBytes = 16)
                val refused = assertThrows(VoiceApi.Refused::class.java) { runBlocking { api.speech("openai", "Hello") } }
                assertEquals("voice_audio_too_large", refused.code)
            } finally {
                server.stop(0)
            }
            val fits = audioServer(16, declared)
            try {
                val api = VoiceApi("token", OkHttpClient(), "http://127.0.0.1:${fits.address.port}", maxSpeechBytes = 16)
                assertArrayEquals(ByteArray(16) { 7 }, runBlocking { api.speech("openai", "Hello").bytes })
            } finally {
                fits.stop(0)
            }
        }
        assertEquals(32L * 1024 * 1024, VoiceApi.MAX_SPEECH_BYTES)
    }

    @Test fun aJsonPageAnsweringTwoHundredIsNotAudioAndAnOversizedOfferIsRefused() {
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply {
            createContext("/mexerica-voice/") { exchange ->
                exchange.requestBody.readBytes()
                val page = if (exchange.requestURI.path.endsWith("capabilities")) ByteArray(VoiceApi.MAX_ANSWER_BYTES.toInt() + 1) { 32 }
                    else "{}".toByteArray()
                exchange.responseHeaders.add("Content-Type", "application/json")
                exchange.sendResponseHeaders(200, 0)
                runCatching { exchange.responseBody.use { it.write(page) } }
                exchange.close()
            }
            start()
        }
        try {
            val api = VoiceApi("token", OkHttpClient(), "http://127.0.0.1:${server.address.port}")
            assertThrows(java.io.IOException::class.java) { runBlocking { api.speech("openai", "Hello") } }
            val refused = assertThrows(VoiceApi.Refused::class.java) { runBlocking { api.capabilities() } }
            assertEquals("voice_audio_too_large", refused.code)
        } finally {
            server.stop(0)
        }
    }

    @Test fun textIsNeverReadAloudThroughAPlainHttpServer() {
        val api = VoiceApi("token", OkHttpClient(), "http://api.example.test")
        val refused = assertThrows(VoiceApi.Refused::class.java) { runBlocking { api.speech("openai", "Hello") } }
        assertEquals("voice_insecure_server", refused.code)
    }

    @Test fun stopCancelsTheRequestWhileTheAudioIsBeingMade() {
        val arrived = CountDownLatch(1)
        val release = CountDownLatch(1)
        val cancelled = CountDownLatch(1)
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply {
            createContext("/mexerica-voice/speech") { exchange ->
                exchange.requestBody.readBytes()
                arrived.countDown()
                release.await(10, TimeUnit.SECONDS)
                runCatching { exchange.sendResponseHeaders(500, -1) }
                exchange.close()
            }
            start()
        }
        val client = OkHttpClient.Builder().eventListener(object : EventListener() {
            override fun canceled(call: Call) = cancelled.countDown()
        }).build()
        try {
            runBlocking {
                val api = VoiceApi("token", client, "http://127.0.0.1:${server.address.port}")
                val reading = async(Dispatchers.IO, CoroutineStart.UNDISPATCHED) { runCatching { api.speech("openai", "Hello") } }
                assertTrue(arrived.await(10, TimeUnit.SECONDS))
                reading.cancel()
                assertTrue("the HTTP call was cancelled", cancelled.await(5, TimeUnit.SECONDS))
            }
        } finally {
            release.countDown()
            server.stop(0)
        }
    }
}
