package ai.nuphos.android.mexerica

import ai.nuphos.android.mexerica.voice.VoiceApi
import com.sun.net.httpserver.HttpServer
import kotlinx.coroutines.runBlocking
import okhttp3.OkHttpClient
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test
import java.net.InetSocketAddress
import java.util.concurrent.atomic.AtomicInteger

class VoiceApiTest {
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
}
