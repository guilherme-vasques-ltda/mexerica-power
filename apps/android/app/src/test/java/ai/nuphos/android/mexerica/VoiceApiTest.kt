package ai.nuphos.android.mexerica

import ai.nuphos.android.mexerica.voice.VoiceApi
import ai.nuphos.android.mexerica.voice.VoiceCapabilities
import com.sun.net.httpserver.HttpServer
import kotlinx.coroutines.runBlocking
import okhttp3.OkHttpClient
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.assertThrows
import org.junit.Test
import java.net.InetSocketAddress
import java.util.concurrent.atomic.AtomicInteger

class VoiceApiTest {
    @Test fun voiceKeysAndTextGoOnlyToAnHttpsServerOrToThisDevice() {
        listOf("https://api.example.test", "http://localhost:3000", "http://127.0.0.1:8787", "http://[::1]:3000")
            .forEach { assertTrue(it, VoiceCapabilities.originIsSafe(it)) }
        listOf("http://api.example.test", "http://192.168.1.20:3000", "http://localhost.example.test", "http://127.0.0.2", "not a url")
            .forEach { assertFalse(it, VoiceCapabilities.originIsSafe(it)) }
    }

    @Test fun onAPlainHttpServerAKeyIsNeverSentAndTheOfferOnlySaysWhy() {
        val api = VoiceApi("token", OkHttpClient(), "http://api.example.test")
        val refused = assertThrows(VoiceApi.Refused::class.java) { runBlocking { api.saveKey("openai", "sk-test") } }
        assertEquals("voice_insecure_server", refused.code)
        val offer = VoiceCapabilities(listOf("speech"), listOf("openai"), emptyList(), listOf("openai"), listOf("openai"), 1800, 60)
        assertEquals(offer, offer.forOrigin("https://api.example.test"))
        val off = offer.forOrigin("http://api.example.test")
        assertTrue(off.insecureServer)
        assertEquals(emptyList<String>(), off.keys + off.tts + off.stt + off.call + off.realtime)
    }

    @Test fun aKeyIsSentOnceEvenWhenTheServerAsksToRetry() {
        val puts = AtomicInteger()
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply {
            createContext("/mexerica-voice/keys/openai") { exchange ->
                exchange.requestBody.readBytes()
                if (exchange.requestMethod == "PUT") puts.incrementAndGet()
                exchange.responseHeaders.add("Retry-After", "0")
                exchange.sendResponseHeaders(503, -1)
                exchange.close()
            }
            start()
        }
        try {
            val api = VoiceApi("token", OkHttpClient(), "http://127.0.0.1:${server.address.port}")
            assertThrows(VoiceApi.Refused::class.java) { runBlocking { api.saveKey("openai", "sk-test") } }
            assertEquals(1, puts.get())
        } finally {
            server.stop(0)
        }
    }

    @Test fun aRemovalCountsOnlyWhenTheServerConfirmsIt() {
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply {
            createContext("/mexerica-voice/keys/openai") { exchange ->
                val page = "<html>maintenance</html>".toByteArray()
                exchange.responseHeaders.add("Content-Type", "text/html")
                exchange.sendResponseHeaders(200, page.size.toLong())
                exchange.responseBody.use { it.write(page) }
            }
            start()
        }
        try {
            val api = VoiceApi("token", OkHttpClient(), "http://127.0.0.1:${server.address.port}")
            assertThrows(java.io.IOException::class.java) { runBlocking { api.removeKey("openai") } }
        } finally {
            server.stop(0)
        }
    }
}
