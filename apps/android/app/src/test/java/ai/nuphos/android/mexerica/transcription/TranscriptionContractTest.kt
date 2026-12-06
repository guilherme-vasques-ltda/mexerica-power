package ai.nuphos.android.mexerica.transcription

import ai.nuphos.android.R
import ai.nuphos.android.mexerica.voice.VoiceApi
import ai.nuphos.android.mexerica.voice.VoiceKey
import ai.nuphos.android.mexerica.voice.VoiceKeyTest
import ai.nuphos.android.mexerica.voice.isVoiceKeyOwnerRequest
import com.sun.net.httpserver.HttpServer
import kotlinx.coroutines.runBlocking
import okhttp3.OkHttpClient
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.net.InetSocketAddress
import java.util.concurrent.CopyOnWriteArrayList

class TranscriptionContractTest {
    private val full = """{"transcription":{"version":1,"media":["audio","video"],"contacts":["marked","all"],
        "defaults":{"audio":false,"video":false,"contacts":"marked"},"personalKey":true,"managed":true,"overage":true}}"""

    @Test fun anOlderServerOrOneWithTranscriptionOffShowsNothing() {
        listOf("", "{}", "not json", """{"transcription":{"version":2,"media":[],"contacts":[],"defaults":{"audio":false,"video":false,"contacts":"marked"},"personalKey":true}}""",
            full.replace(""","personalKey":true,"managed":true,"overage":true""", ""))
            .forEach { assertNull(it, TranscriptionOffer.parse(it)) }
    }

    @Test fun theWholeOfferIsDecoded() {
        assertEquals(
            TranscriptionOffer(listOf("audio", "video"), listOf("marked", "all"), TranscriptionOffer.Defaults(false, false, "marked"), personalKey = true, managed = true, overage = true),
            TranscriptionOffer.parse(full),
        )
        val ownKeyOnly = TranscriptionOffer.parse(full.replace(""","managed":true,"overage":true""", ""))!!
        assertEquals(Triple(true, false, false), Triple(ownKeyOnly.personalKey, ownKeyOnly.managed, ownKeyOnly.overage))
    }

    @Test fun theMonthUsageIsReadWithItsQuotaCode() {
        assertNull(TranscriptionUsage.parse("{}"))
        assertEquals(TranscriptionUsage("2026-12", 90, 0, 120, false),
            TranscriptionUsage.parse("""{"usage":{"month":"2026-12","usedMinutes":90,"reservedMinutes":0,"limitMinutes":120}}"""))
        assertEquals(true, TranscriptionUsage.parse("""{"usage":{"month":"2026-12","usedMinutes":120,"reservedMinutes":0,"limitMinutes":120,"code":"transcription_quota_exceeded"}}""")?.quotaExceeded)
        assertEquals(1 to 30, TranscriptionUsage.hoursAndMinutes(90))
        assertNull(TranscriptionUsage.parse("""{"usage":{"month":"2026-12","usedMinutes":90,"reservedMinutes":0,"limitMinutes":120}}""")?.translation)
        assertEquals(2 to 0, TranscriptionUsage.hoursAndMinutes(120))
    }

    @Test fun theOwnKeyIsOfferedOnlyOverHttpsOrOnThisDevice() {
        val offer = TranscriptionOffer.parse(full)!!
        assertEquals(true, TranscriptionApi("token", "https://api.example.test").ownKey(offer))
        assertEquals(true, TranscriptionApi("token", "http://127.0.0.1:8787").ownKey(offer))
        assertEquals(false, TranscriptionApi("token", "http://api.example.test").ownKey(offer))
        assertEquals(false, TranscriptionApi("token", "https://api.example.test").ownKey(offer.copy(personalKey = false)))
    }

    @Test fun theMonthTranslationIsReadOnlyWhenTheServerSendsIt() {
        val usage = """"usage":{"month":"2026-12","usedMinutes":90,"reservedMinutes":0,"limitMinutes":120}"""
        val chars = TranscriptionUsage.parse("""{$usage,"translation":{"month":"2026-12","usedChars":1200,"reservedChars":300,"limitChars":50000}}""")?.translation
        assertEquals(TranslationUsage("2026-12", 1200, 300, 50000, false), chars)
        assertEquals(1500, chars?.shownChars)
        assertEquals("1,500", TranslationUsage.number(1500, java.util.Locale.US))
        assertEquals("50.000", TranslationUsage.number(50000, java.util.Locale.forLanguageTag("pt-BR")))
        assertEquals(true, TranscriptionUsage.parse("""{$usage,"translation":{"month":"2026-12","usedChars":50000,"reservedChars":0,"limitChars":50000,"code":"translation_quota_exceeded"}}""")?.translation?.quotaExceeded)
        val broken = TranscriptionUsage.parse("""{$usage,"translation":{"month":"2026-12","usedChars":-1,"reservedChars":0,"limitChars":50000}}""")
        assertEquals(90, broken?.usedMinutes)
        assertNull(broken?.translation)
    }

    @Test fun noManagedServiceIsNotAFailedUsage() {
        var status = 200
        var page = "{}"
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply {
            createContext("/") { exchange ->
                exchange.requestBody.readBytes()
                val bytes = page.toByteArray()
                exchange.sendResponseHeaders(status, bytes.size.toLong())
                exchange.responseBody.use { it.write(bytes) }
                exchange.close()
            }
            start()
        }
        try {
            val origin = "http://127.0.0.1:${server.address.port}"
            val api = TranscriptionApi(VoiceApi("token", OkHttpClient(), origin, routes = TranscriptionApi.ROUTES), origin)
            runBlocking {
                assertEquals(Result.success(null), api.usage())
                status = 404; page = """{"error":{"code":"not_found"}}"""
                assertEquals(Result.success(null), api.usage())
                status = 500
                assertTrue(api.usage().isFailure)
                status = 200; page = """{"usage":{"month":"2026-12"}}"""
                assertTrue(api.usage().isFailure)
                page = "<html>maintenance</html>"
                assertTrue(api.usage().isFailure)
            }
        } finally {
            server.stop(0)
        }
    }

    @Test fun transcriptionKeyRefusalsReadLikeVoiceOnes() {
        assertEquals(false to R.string.mexerica_voice_key_invalid, VoiceKeyTest.outcome(Result.failure(VoiceApi.Refused("transcription_key_invalid", 422))))
        assertEquals(false to R.string.mexerica_voice_provider_limited, VoiceKeyTest.outcome(Result.failure(VoiceApi.Refused("transcription_provider_limited", 429))))
        assertEquals(false to R.string.mexerica_transcription_key_unreachable,
            VoiceKeyTest.outcome(Result.failure(VoiceApi.Refused("transcription_provider_unreachable", 502)), R.string.mexerica_transcription_key_unreachable))
    }

    @Test fun theRoutesAreAskedOnTheAgentPathAndAnOldServerHidesTheSection() {
        val seen = CopyOnWriteArrayList<String>()
        var old = true
        val key = """{"provider":"mamute","last4":"WXYZ","status":"ok","checkedAt":"2026-12-05T12:00:00.000Z"}"""
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply {
            createContext("/") { exchange ->
                exchange.requestBody.readBytes()
                val path = exchange.requestURI.path
                seen += "${exchange.requestMethod} $path"
                val page = when {
                    old -> null
                    path.endsWith("/capabilities") -> full
                    path.endsWith("/usage") -> """{"usage":{"month":"2026-12","usedMinutes":5,"reservedMinutes":0,"limitMinutes":120}}"""
                    exchange.requestMethod == "DELETE" -> null
                    path.endsWith("/keys") -> """{"keys":[$key,{"provider":"openai","last4":"ABCD","status":"ok","checkedAt":"x"}]}"""
                    else -> """{"key":$key}"""
                }
                if (page == null) exchange.sendResponseHeaders(if (old) 404 else 204, -1)
                else page.toByteArray().let { exchange.sendResponseHeaders(200, it.size.toLong()); exchange.responseBody.use { out -> out.write(it) } }
                exchange.close()
            }
            start()
        }
        try {
            val origin = "http://127.0.0.1:${server.address.port}"
            val api = TranscriptionApi(VoiceApi("token", OkHttpClient(), origin, routes = TranscriptionApi.ROUTES, keyProviders = listOf(TranscriptionOffer.KEY_PROVIDER)), origin)
            runBlocking {
                assertNull(api.offer())
                old = false
                assertEquals(true, api.offer()?.managed)
                assertEquals(5, api.usage().getOrThrow()?.usedMinutes)
                assertEquals(listOf(VoiceKey("mamute", "WXYZ", true, "2026-12-05T12:00:00.000Z")), api.keys.keys())
                assertEquals(VoiceKey("mamute", "WXYZ", true, "2026-12-05T12:00:00.000Z"), api.keys.saveKey("mamute", "mk-test-key"))
                assertEquals(VoiceKey("mamute", "WXYZ", true, "2026-12-05T12:00:00.000Z"), api.keys.testKey("mamute"))
                api.keys.removeKey("mamute")
            }
            assertEquals(
                listOf("capabilities", "capabilities", "usage", "keys", "keys/mamute", "keys/mamute/test", "keys/mamute")
                    .map { "/agent/mexerica-transcription/$it" },
                seen.map { it.substringAfter(' ') },
            )
        } finally {
            server.stop(0)
        }
    }

    @Test fun onlySeeingTheKeyAndMonthAndRemovingTheKeyNeedNoAiConsent() {
        val base = listOf("agent", "mexerica-transcription")
        assertTrue(isVoiceKeyOwnerRequest("GET", base + "keys"))
        assertTrue(isVoiceKeyOwnerRequest("GET", base + "usage"))
        assertTrue(isVoiceKeyOwnerRequest("DELETE", base + listOf("keys", "mamute")))
        assertFalse(isVoiceKeyOwnerRequest("PUT", base + listOf("keys", "mamute")))
        assertFalse(isVoiceKeyOwnerRequest("POST", base + listOf("keys", "mamute", "test")))
        assertFalse(isVoiceKeyOwnerRequest("GET", base + "capabilities"))
        assertFalse(isVoiceKeyOwnerRequest("DELETE", base + listOf("keys", "other")))
        assertFalse(isVoiceKeyOwnerRequest("DELETE", base + listOf("keys", "mamute", "extra")))
        assertFalse(isVoiceKeyOwnerRequest("GET", listOf("mexerica-transcription", "keys")))
    }

    @Test fun theQuotaNoticeSuggestsOnlyWhatTheServerOffers() {
        val offer = TranscriptionOffer.parse(full)!!
        val api = TranscriptionApi("token", "https://api.example.test")
        assertEquals(R.string.mexerica_transcription_quota_exceeded_buy, api.quotaNotice(offer))
        assertEquals(R.string.mexerica_transcription_quota_exceeded, api.quotaNotice(offer.copy(overage = false)))
        assertEquals(R.string.mexerica_transcription_quota_exceeded_buy_only, api.quotaNotice(offer.copy(personalKey = false)))
        assertEquals(R.string.mexerica_transcription_quota_exceeded_plain, api.quotaNotice(offer.copy(personalKey = false, overage = false)))
        assertEquals(R.string.mexerica_transcription_quota_exceeded_buy_only,
            TranscriptionApi("token", "http://api.example.test").quotaNotice(offer))
    }

    @Test fun withTranscriptionOffASavedKeyIsStillReadAndRemoved() {
        val seen = CopyOnWriteArrayList<String>()
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply {
            createContext("/") { exchange ->
                exchange.requestBody.readBytes()
                val path = exchange.requestURI.path
                seen += "${exchange.requestMethod} $path"
                val page = when {
                    path.endsWith("/capabilities") -> "{}"
                    exchange.requestMethod == "DELETE" -> null
                    else -> """{"keys":[{"provider":"mamute","last4":"WXYZ","status":"ok","checkedAt":"x"}]}"""
                }
                if (page == null) exchange.sendResponseHeaders(204, -1)
                else page.toByteArray().let { exchange.sendResponseHeaders(200, it.size.toLong()); exchange.responseBody.use { out -> out.write(it) } }
                exchange.close()
            }
            start()
        }
        try {
            val origin = "http://127.0.0.1:${server.address.port}"
            val api = TranscriptionApi(VoiceApi("token", OkHttpClient(), origin, routes = TranscriptionApi.ROUTES,
                keyProviders = listOf(TranscriptionOffer.KEY_PROVIDER)), origin)
            runBlocking {
                val offer = api.offer()
                assertNull(offer)
                assertTrue(api.keyOnlyToRemove(offer))
                assertEquals(listOf(VoiceKey("mamute", "WXYZ", true, "x")), VoiceKey.onlyToRemove(null, api.keys.keys()))
                api.keys.removeKey(TranscriptionOffer.KEY_PROVIDER)
            }
            assertEquals(listOf("GET /agent/mexerica-transcription/capabilities", "GET /agent/mexerica-transcription/keys",
                "DELETE /agent/mexerica-transcription/keys/mamute"), seen)
            assertFalse(api.keyOnlyToRemove(TranscriptionOffer.parse(full)))
            assertTrue(api.keyOnlyToRemove(TranscriptionOffer.parse(full)!!.copy(personalKey = false)))
        } finally {
            server.stop(0)
        }
    }
}
