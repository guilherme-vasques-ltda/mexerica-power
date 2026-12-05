package ai.nuphos.android.mexerica

import ai.nuphos.android.R
import ai.nuphos.android.mexerica.voice.LiveCallChoice
import ai.nuphos.android.mexerica.voice.LiveCallOptions
import ai.nuphos.android.mexerica.voice.LiveCallProblem
import ai.nuphos.android.mexerica.voice.PreviewPlaybackFailed
import ai.nuphos.android.mexerica.voice.VoiceApi
import ai.nuphos.android.mexerica.voice.VoiceCapabilities
import ai.nuphos.android.mexerica.voice.VoiceKey
import ai.nuphos.android.mexerica.voice.problemText
import com.sun.net.httpserver.HttpServer
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.OkHttpClient
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Test
import java.net.InetSocketAddress

class LiveCallOptionsTest {
    @Test fun optionsAreReadAndASavedModelGoneFromTheListFallsBackToTheDefault() {
        val options = LiveCallOptions.parse(
            """{"options":{"provider":"openai","models":["gpt-realtime-2","gpt-realtime"],"defaultModel":"gpt-realtime-2","voices":["marin","cedar"],"defaultVoice":"marin"}}""",
        )!!
        assertEquals(listOf("gpt-realtime-2", "gpt-realtime"), options.models)
        assertEquals("gpt-realtime", options.model("gpt-realtime"))
        assertEquals("gpt-realtime-2", options.model("gpt-realtime-old"))
        assertEquals("gpt-realtime-2", options.model(null))
        assertEquals("cedar", options.voice("cedar"))
        assertEquals("marin", options.voice("gone"))
        assertNull(LiveCallOptions.parse("""{"options":{"provider":"openai","models":[],"voices":["marin"]}}"""))
        assertNull(LiveCallOptions.parse("""{"options":{"provider":"elsewhere","models":["m"],"voices":["v"]}}"""))
        assertNull(LiveCallOptions.parse("not json"))
        val fixed = LiveCallOptions.parse("""{"options":{"provider":"openai","models":["a","b c"],"defaultModel":"zzz","voices":["v"]}}""")!!
        assertEquals(listOf("a"), fixed.models)
        assertEquals("a", fixed.defaultModel)
    }

    @Test fun everyServerCodeHasItsOwnProblemAndUnknownOnesAreGeneric() {
        mapOf(
            "voice_key_missing" to LiveCallProblem.KeyMissing, "voice_key_invalid" to LiveCallProblem.KeyInvalid,
            "voice_model_unavailable" to LiveCallProblem.ModelUnavailable, "voice_voice_unavailable" to LiveCallProblem.VoiceUnavailable,
            "voice_calls_limited" to LiveCallProblem.CallsLimited, "voice_provider_limited" to LiveCallProblem.ProviderLimited,
            "voice_provider_unreachable" to LiveCallProblem.ProviderUnreachable, "voice_no_realtime_model" to LiveCallProblem.NoRealtimeModel,
            "not_found" to LiveCallProblem.NotAvailable, "ai_consent_required" to LiveCallProblem.ConsentRequired,
            "account_deletion_pending" to LiveCallProblem.AccountDeletionPending,
            "something new" to LiveCallProblem.Failed, null to LiveCallProblem.Failed,
        ).forEach { (code, problem) -> assertEquals(code.toString(), problem, LiveCallProblem.of(code)) }
        assertEquals(LiveCallProblem.CallsLimited, LiveCallProblem.of(VoiceApi.Refused("voice_calls_limited", 429)))
        assertEquals(LiveCallProblem.ProviderUnreachable, LiveCallProblem.of(java.io.IOException("x")))
    }

    @Test fun aSavedOrRemovedKeyReadsTheModelsAgainForTheSameProvider() {
        val old = VoiceKey("openai", "AAAA", true)
        val new = VoiceKey("openai", "BBBB", true)
        assertNotEquals(LiveCallChoice.optionsLoad("openai", listOf(old)), LiveCallChoice.optionsLoad("openai", listOf(new)))
        assertNotEquals(LiveCallChoice.optionsLoad("openai", listOf(old)), LiveCallChoice.optionsLoad("openai", emptyList()))
        assertEquals(LiveCallChoice.optionsLoad("openai", listOf(old)),
            LiveCallChoice.optionsLoad("openai", listOf(old, VoiceKey("google", "CCCC", true))))
    }

    @Test fun theSameKeySavedAgainOrAnotherWithTheSameLastFourReadsTheModelsAgain() {
        val first = VoiceKey.parseOne("{\"key\":{\"provider\":\"openai\",\"last4\":\"WXYZ\",\"status\":\"ok\",\"checkedAt\":\"2026-12-05T12:00:00.000Z\"}}")!!
        val again = VoiceKey.parseOne("{\"key\":{\"provider\":\"openai\",\"last4\":\"WXYZ\",\"status\":\"ok\",\"checkedAt\":\"2026-12-05T12:05:00.000Z\"}}")!!
        assertNotEquals(LiveCallChoice.optionsLoad("openai", listOf(first)), LiveCallChoice.optionsLoad("openai", listOf(again)))
        assertEquals(LiveCallChoice.optionsLoad("openai", listOf(again)), LiveCallChoice.optionsLoad("openai", listOf(again.copy())))
    }

    @Test fun aSampleThePhoneCannotPlayIsAFailureWithItsOwnText() {
        assertEquals(LiveCallProblem.PreviewNotPlayed, LiveCallProblem.of(PreviewPlaybackFailed()))
        assertEquals(R.string.mexerica_live_error_preview, problemText(LiveCallProblem.PreviewNotPlayed))
    }

    @Test fun theRoutesReadOnlyTheErrorCodeAndNeverAskForAProviderTheAppCannotUse() {
        val seen = mutableListOf<String>()
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply {
            createContext("/mexerica-voice/") { exchange ->
                val body = exchange.requestBody.readBytes().decodeToString()
                seen += "${exchange.requestMethod} ${exchange.requestURI.path} $body"
                val (status, type, answer) = when (exchange.requestURI.path) {
                    "/mexerica-voice/realtime/openai/options" -> Triple(429, "application/json",
                        """{"error":{"code":"voice_calls_limited","message":"provider said sk-secret"}}""".toByteArray())
                    "/mexerica-voice/realtime/openai/preview" -> Triple(200, "audio/wav", byteArrayOf(1, 2, 3))
                    else -> Triple(404, "application/json", "{}".toByteArray())
                }
                exchange.responseHeaders.add("Content-Type", type)
                exchange.sendResponseHeaders(status, answer.size.toLong())
                exchange.responseBody.use { it.write(answer) }
            }
            start()
        }
        try {
            val api = VoiceApi("token", OkHttpClient(), "http://127.0.0.1:${server.address.port}")
            val refused = assertThrows(VoiceApi.Refused::class.java) { runBlocking { api.liveOptions("openai") } }
            assertEquals("voice_calls_limited", refused.code)
            assertFalse(refused.message.orEmpty().contains("sk-secret"))
            assertArrayEquals(byteArrayOf(1, 2, 3), runBlocking { api.livePreview("openai", "m1", "v1", "pt-BR") })
            val preview = Json.parseToJsonElement(seen.first { it.startsWith("POST /mexerica-voice/realtime/openai/preview") }.substringAfter("preview ")).jsonObject
            assertEquals("m1", preview["model"]!!.jsonPrimitive.content)
            assertEquals("v1", preview["voice"]!!.jsonPrimitive.content)
            assertEquals("pt-BR", preview["language"]!!.jsonPrimitive.content)
            val before = seen.size
            assertThrows(VoiceApi.Refused::class.java) { runBlocking { api.liveOptions("../keys") } }
            assertThrows(VoiceApi.Refused::class.java) { runBlocking { api.liveOptions("xai") } }
            assertThrows(VoiceApi.Refused::class.java) { runBlocking { api.livePreview("google", null, "v1", "en") } }
            assertEquals(before, seen.size)
        } finally { server.stop(0) }
    }

    @Test fun anAccountBeingDeletedIsToldVoiceCannotBeUsedNotToTryAgain() {
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply {
            createContext("/mexerica-voice/") { exchange ->
                val answer = """{"error":{"code":"account_deletion_pending","message":"This account is being deleted"}}""".toByteArray()
                exchange.responseHeaders.add("Content-Type", "application/json")
                exchange.sendResponseHeaders(409, answer.size.toLong())
                exchange.responseBody.use { it.write(answer) }
            }
            start()
        }
        try {
            val api = VoiceApi("token", OkHttpClient(), "http://127.0.0.1:${server.address.port}")
            listOf<suspend () -> Unit>({ api.liveOptions("openai") }, { api.livePreview("openai", "m1", "v1", "pt-BR") }).forEach { call ->
                val refused = assertThrows(VoiceApi.Refused::class.java) { runBlocking { call() } }
                assertEquals(LiveCallProblem.AccountDeletionPending, LiveCallProblem.of(refused))
                assertEquals(R.string.mexerica_live_error_deleting, problemText(LiveCallProblem.of(refused)))
            }
        } finally {
            server.stop(0)
        }
    }

    @Test fun liveSettingsShowOnlyWithLiveCallsOfferedAndAWorkingKey() {
        val offer = VoiceCapabilities(listOf("realtime"), listOf("openai"), listOf("openai"), emptyList(), emptyList(), 1800, 60)
        val ok = listOf(VoiceKey("openai", "abcd", true))
        assertEquals(listOf("openai"), LiveCallChoice.usable(offer, ok))
        assertEquals(emptyList<String>(), LiveCallChoice.usable(offer, listOf(VoiceKey("openai", "abcd", false))))
        assertEquals(emptyList<String>(), LiveCallChoice.usable(offer.copy(call = listOf("speech")), ok))
        assertEquals(emptyList<String>(), LiveCallChoice.usable(offer.copy(realtime = emptyList()), ok))
        assertEquals(emptyList<String>(), LiveCallChoice.usable(offer.copy(realtime = listOf("google")), listOf(VoiceKey("google", "abcd", true))))
        assertEquals(emptyList<String>(), LiveCallChoice.usable(null, ok))
        assertEquals("openai", LiveCallChoice.provider("xai", listOf("openai")))
        assertNull(LiveCallChoice.provider(null, emptyList()))
    }
}
