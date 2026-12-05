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
import org.junit.Assert.assertTrue
import org.junit.Test
import java.net.InetSocketAddress
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

class VoiceSpeechTest {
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
