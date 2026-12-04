package ai.nuphos.android.mexerica

import okhttp3.Dns
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.net.InetAddress
import java.net.UnknownHostException

class OriginHostGuardTest {
    private val lookups = mutableListOf<String>()
    private val offline = Dns { host -> lookups += host; throw UnknownHostException("offline test: $host") }

    private fun client(fake: Map<String, Response.Builder.() -> Unit> = emptyMap()): OkHttpClient =
        OriginHostGuard.client(OkHttpClient.Builder().dns(offline)).newBuilder()
            .dns(OriginHostGuard.dns(offline))
            .addInterceptor { chain ->
                val stub = fake[chain.request().url.host] ?: return@addInterceptor chain.proceed(chain.request())
                Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).message("stub")
                    .body("".toResponseBody()).apply(stub).build()
            }
            .build()

    private fun fetch(client: OkHttpClient, url: String): Throwable? =
        runCatching { client.newCall(Request.Builder().url(url).build()).execute().close() }.exceptionOrNull()

    @Test fun originHostsAreBlocked() {
        assertTrue(OriginHostGuard.blocks("nuphos.ai"))
        assertTrue(OriginHostGuard.blocks("NUPHOS.AI."))
        assertTrue(OriginHostGuard.blocks("cdn.nuphos.ai"))
        assertFalse(OriginHostGuard.blocks("web.mexerica.app"))
        assertFalse(OriginHostGuard.blocks("notnuphos.ai"))
        assertFalse(OriginHostGuard.blocks("nuphos.ai.example.com"))
    }

    @Test fun replyImageMarkerIsRefusedBeforeAnyLookup() {
        val failure = fetch(client(), "https://nuphos.ai/_reply-images/0123456789abcdef01234567")
        assertTrue(failure is BlockedHostException)
        assertEquals(emptyList<String>(), lookups)
    }

    @Test fun redirectToTheOriginIsRefused() {
        val fake = mapOf<String, Response.Builder.() -> Unit>(
            "images.example.com" to { code(302).header("Location", "https://cdn.nuphos.ai/x.png") },
        )
        val failure = fetch(client(fake), "https://images.example.com/a.png")
        assertTrue(failure is BlockedHostException)
        assertEquals(emptyList<String>(), lookups)
    }

    @Test fun redirectBetweenAllowedHostsIsFollowed() {
        val fake = mapOf<String, Response.Builder.() -> Unit>(
            "images.example.com" to { code(302).header("Location", "https://other.example.com/b.png") },
            "other.example.com" to { code(200) },
        )
        assertEquals(null, fetch(client(fake), "https://images.example.com/a.png"))
    }

    @Test fun lookupOfTheOriginIsRefused() {
        val failure = runCatching { OriginHostGuard.dns(offline).lookup("nuphos.ai") }.exceptionOrNull()
        assertTrue(failure is BlockedHostException)
        assertEquals(emptyList<String>(), lookups)
        assertTrue(runCatching { OriginHostGuard.dns { listOf(InetAddress.getLoopbackAddress()) }.lookup("web.mexerica.app") }.isSuccess)
    }
}
