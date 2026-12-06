package ai.nuphos.android.mexerica

import ai.nuphos.android.mexerica.voice.VoiceApi
import ai.nuphos.android.mexerica.voice.VoiceCapabilities
import ai.nuphos.android.mexerica.voice.VoiceKey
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

    @Test fun savedKeysCanBeListedAndRemovedWithVoiceOffOrOnAPlainHttpServer() {
        val removed = AtomicInteger()
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply {
            createContext("/mexerica-voice/") { exchange ->
                exchange.requestBody.readBytes()
                val path = exchange.requestURI.path
                when {
                    path.endsWith("/capabilities") -> exchange.sendResponseHeaders(403, -1)
                    exchange.requestMethod == "DELETE" -> { removed.incrementAndGet(); exchange.sendResponseHeaders(204, -1) }
                    else -> {
                        val page = (if (removed.get() == 0) "{\"keys\":[{\"provider\":\"openai\",\"last4\":\"WXYZ\",\"status\":\"ok\",\"checkedAt\":\"2026-12-05T12:00:00.000Z\"}]}" else "{\"keys\":[]}").toByteArray()
                        exchange.sendResponseHeaders(200, page.size.toLong())
                        exchange.responseBody.use { it.write(page) }
                    }
                }
                exchange.close()
            }
            start()
        }
        // A server reached by name over plain HTTP: not safe for a key, but fine for seeing and removing one.
        val client = OkHttpClient.Builder().dns { listOf(java.net.InetAddress.getLoopbackAddress()) }.build()
        try {
            val api = VoiceApi("token", client, "http://voice.example.test:${server.address.port}")
            runBlocking {
                assertEquals(null, api.capabilities())
                assertEquals(listOf("openai"), api.keys().map { it.provider })
                api.removeKey("openai")
                assertEquals(emptyList<String>(), api.keys().map { it.provider })
            }
            assertEquals(1, removed.get())
            assertThrows(VoiceApi.Refused::class.java) { runBlocking { api.saveKey("openai", "sk-test") } }
            val saved = listOf(VoiceKey("openai", "WXYZ", true))
            val managed = VoiceCapabilities(emptyList(), listOf("openai"), emptyList(), emptyList(), emptyList(), 1800, 60)
            assertEquals(saved, VoiceKey.onlyToRemove(null, saved))
            assertEquals(saved, VoiceKey.onlyToRemove(managed.forOrigin("http://voice.example.test"), saved))
            assertEquals(emptyList<VoiceKey>(), VoiceKey.onlyToRemove(managed, saved))
        } finally {
            server.stop(0)
        }
    }

    @Test fun aServerErrorKeepsTheSavedKeysAndOffersARetryWhileARefusalHasNone() {
        val answers = ArrayDeque(listOf(200, 503, 200, 404))
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply {
            createContext("/mexerica-voice/keys") { exchange ->
                val status = answers.removeFirst()
                val page = (if (status == 200) "{\"keys\":[{\"provider\":\"openai\",\"last4\":\"WXYZ\",\"status\":\"ok\",\"checkedAt\":\"2026-12-05T12:00:00.000Z\"}]}" else "{}").toByteArray()
                exchange.sendResponseHeaders(status, page.size.toLong())
                exchange.responseBody.use { it.write(page) }
                exchange.close()
            }
            start()
        }
        try {
            val api = VoiceApi("token", OkHttpClient(), "http://127.0.0.1:${server.address.port}")
            val saved = listOf(VoiceKey("openai", "WXYZ", true, "2026-12-05T12:00:00.000Z"))
            runBlocking {
                val first = VoiceKey.afterRead(emptyList(), runCatching { api.keys() })
                assertEquals(saved to false, first)
                val failed = VoiceKey.afterRead(first.first, runCatching { api.keys() })
                assertEquals(saved to true, failed)
                assertEquals(saved to false, VoiceKey.afterRead(failed.first, runCatching { api.keys() }))
                assertEquals(emptyList<VoiceKey>() to false, VoiceKey.afterRead(saved, runCatching { api.keys() }))
            }
            assertEquals(saved to true, VoiceKey.afterRead(saved, Result.failure(java.io.IOException("offline"))))
        } finally {
            server.stop(0)
        }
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

    @Test fun anOfferAnswerThatIsNotJsonIsAFailureNotAServerWithoutVoice() {
        var page = "<html>Sign in</html>"
        var status = 200
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply {
            createContext("/mexerica-voice/capabilities") { exchange ->
                val body = page.toByteArray()
                exchange.sendResponseHeaders(status, body.size.toLong())
                exchange.responseBody.use { it.write(body) }
                exchange.close()
            }
            start()
        }
        try {
            val api = VoiceApi("token", OkHttpClient(), "http://127.0.0.1:${server.address.port}")
            assertThrows(java.io.IOException::class.java) { runBlocking { api.capabilities() } }
            page = "{\"voice\":{\"vers"
            assertThrows(java.io.IOException::class.java) { runBlocking { api.capabilities() } }
            page = "{\"voice\":{\"version\":1,\"stt\":[\"google\"]}}"
            assertThrows(java.io.IOException::class.java) { runBlocking { api.capabilities() } }
            page = "{\"error\":{\"code\":\"x\"}}"
            assertThrows(java.io.IOException::class.java) { runBlocking { api.capabilities() } }
            val limits = "\"limits\":{\"maxCallSeconds\":1800,\"silenceSeconds\":60}"
            page = "{\"voice\":{\"version\":1,\"stt\":\"google\",$limits}}"
            assertThrows(java.io.IOException::class.java) { runBlocking { api.capabilities() } }
            page = "{\"voice\":{\"version\":1,\"stt\":[\"google\",7],$limits}}"
            assertThrows(java.io.IOException::class.java) { runBlocking { api.capabilities() } }
            page = "{\"voice\":{\"version\":1,\"stt\":[],$limits}}"
            assertEquals(emptyList<String>(), runBlocking { api.capabilities() }?.stt)
            page = "{}"
            assertEquals(null, runBlocking { api.capabilities() })
            page = "<html>Not Found</html>"
            status = 404
            assertEquals(null, runBlocking { api.capabilities() })
            status = 403
            assertEquals(null, runBlocking { api.capabilities() })
        } finally {
            server.stop(0)
        }
    }
}
