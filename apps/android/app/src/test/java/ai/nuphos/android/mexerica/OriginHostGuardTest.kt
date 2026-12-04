package ai.nuphos.android.mexerica

import okhttp3.OkHttpClient
import okhttp3.Request
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.IOException

class OriginHostGuardTest {
    @Test fun originHostsAreBlocked() {
        assertTrue(OriginHostGuard.blocks("nuphos.ai"))
        assertTrue(OriginHostGuard.blocks("NUPHOS.AI."))
        assertTrue(OriginHostGuard.blocks("cdn.nuphos.ai"))
        assertFalse(OriginHostGuard.blocks("web.mexerica.app"))
        assertFalse(OriginHostGuard.blocks("notnuphos.ai"))
        assertFalse(OriginHostGuard.blocks("nuphos.ai.example.com"))
    }

    @Test fun replyImageMarkerNeverReachesTheNetwork() {
        var reached = 0
        val client = OkHttpClient.Builder()
            .addInterceptor(OriginHostGuard)
            .addNetworkInterceptor { reached++; it.proceed(it.request()) }
            .build()
        val request = Request.Builder().url("https://nuphos.ai/_reply-images/0123456789abcdef01234567").build()
        val failure = runCatching { client.newCall(request).execute() }.exceptionOrNull()
        assertTrue(failure is IOException)
        assertEquals(0, reached)
    }
}
