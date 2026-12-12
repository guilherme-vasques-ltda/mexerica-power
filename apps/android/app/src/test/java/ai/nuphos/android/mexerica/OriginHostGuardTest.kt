package ai.nuphos.android.mexerica

import ai.nuphos.android.data.BackendOrigin
import okhttp3.Dns
import okhttp3.HttpUrl.Companion.toHttpUrl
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

    private fun messageImage(client: OkHttpClient, url: String): Throwable? = runCatching {
        client.newCall(Request.Builder().url(url).header(OriginHostGuard.MESSAGE_IMAGE_HEADER, "1").build()).execute().close()
    }.exceptionOrNull()

    @Test fun aMessageImageFollowsRedirectsOnlyWhereThePolicyAllows() {
        val own = BackendOrigin.current.toHttpUrl().host
        val fake = mapOf<String, Response.Builder.() -> Unit>(
            own to { code(302).header("Location", "https://tracker.example.com/pixel.png") },
            "tapped.example.com" to { code(302).header("Location", "https://tapped.example.com/b.png") },
            "hop.example.com" to { code(302).header("Location", "https://other.example.com/b.png") },
            "other.example.com" to { code(200) },
        )
        assertTrue(messageImage(client(fake), "https://$own/files/a.png") is BlockedHostException)
        assertTrue(messageImage(client(fake), "https://hop.example.com/a.png") is BlockedHostException)
        assertEquals(null, fetch(client(fake), "https://hop.example.com/a.png"))
        assertTrue(runCatching { messageImage(client(fake), "https://tapped.example.com/a.png") }.exceptionOrNull() !is BlockedHostException)
    }

    @Test fun theMessageImageMarkIsNotSentToTheSite() {
        var sent: String? = "unset"
        val client = OriginHostGuard.client(OkHttpClient.Builder().dns(offline)).newBuilder()
            .addInterceptor { chain ->
                sent = chain.request().header(OriginHostGuard.MESSAGE_IMAGE_HEADER)
                Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).message("stub").code(200).body("".toResponseBody()).build()
            }.build()
        assertEquals(null, messageImage(client, "https://images.example.com/a.png"))
        assertEquals(null, sent)
    }

    @Test fun lookupOfTheOriginIsRefused() {
        val failure = runCatching { OriginHostGuard.dns(offline).lookup("nuphos.ai") }.exceptionOrNull()
        assertTrue(failure is BlockedHostException)
        assertEquals(emptyList<String>(), lookups)
        assertTrue(runCatching { OriginHostGuard.dns { listOf(InetAddress.getLoopbackAddress()) }.lookup("web.mexerica.app") }.isSuccess)
    }
}
