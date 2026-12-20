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
import ai.nuphos.android.mexerica.voice.providerNote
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
            """{"options":{"provider":"openai","models":["gpt-live-1.2","gpt-live-1.1","gpt-live-1"],"defaultModel":"gpt-live-1.2","voices":["marin","cedar"],"defaultVoice":"marin"}}""",
        )!!
        assertEquals(listOf("gpt-live-1.2", "gpt-live-1.1", "gpt-live-1"), options.models)
        assertEquals("gpt-live-1.1", options.model("gpt-live-1.1"))
        assertEquals("gpt-live-1", options.model("gpt-live-1"))
        assertEquals("gpt-live-1.2", options.model("gpt-realtime"))
        assertEquals("gpt-live-1.2", options.model(null))
        assertEquals("cedar", options.voice("cedar"))
        assertEquals("marin", options.voice("gone"))
        assertNull(LiveCallOptions.parse("""{"options":{"provider":"openai","models":[],"voices":["marin"]}}"""))
        assertNull(LiveCallOptions.parse("""{"options":{"provider":"elsewhere","models":["m"],"voices":["v"]}}"""))
        assertNull(LiveCallOptions.parse("not json"))
        val fixed = LiveCallOptions.parse("""{"options":{"provider":"openai","models":["a","b c"],"defaultModel":"zzz","voices":["v"]}}""")!!
        assertEquals(listOf("a"), fixed.models)
        assertEquals("a", fixed.defaultModel)
    }

    @Test fun theServerPicksTheDefaultVoiceAmongAll38GptLiveVoicesOrTheGeminiOnes() {
        val voices = listOf(
            "marin", "cedar", "alloy", "ash", "ballad", "coral", "echo", "sage", "shimmer", "verse",
            "pearl", "quartz", "ripple", "halo", "vesper", "willow", "stone", "gleam", "meridian", "bossa",
            "tempo", "beacon", "delta", "cinder", "calandria", "compas", "hornero", "luciernaga",
            "destello", "nuri", "juni", "flitz", "brise", "sillage", "nira", "harema", "shida", "noeul",
        )
        val openai = LiveCallOptions.parse(
            """{"options":{"provider":"openai","models":["gpt-live-1.1"],"defaultModel":"gpt-live-1.1","voices":${voices.joinToString(",", "[", "]") { "\"$it\"" }},"defaultVoice":"marin"}}""",
        )!!
        assertEquals(38, openai.voices.size)
        assertEquals(voices, openai.voices)
        assertEquals("marin", openai.voice(null))
        val google = LiveCallOptions.parse(
            """{"options":{"provider":"google","models":["gemini-4-live","gemini-3.8-live"],"defaultModel":"gemini-4-live","voices":["Zephyr","Kore","Puck"],"defaultVoice":"Kore"}}""",
        )!!
        assertEquals(LiveCallOptions.GOOGLE, google.provider)
        assertEquals("gemini-4-live", google.model(null))
        assertEquals("Kore", google.voice(null))
        assertEquals("Puck", google.voice("Puck"))
    }

    @Test fun eachProviderCarriesItsNoteAndAnyOtherNone() {
        assertEquals(R.string.mexerica_live_openai_text_model, providerNote(LiveCallOptions.OPENAI))
        assertEquals(R.string.mexerica_live_google_free_tier, providerNote(LiveCallOptions.GOOGLE))
        assertNull(providerNote("xai"))
    }

    @Test fun everyServerCodeHasItsOwnProblemAndUnknownOnesAreGeneric() {
        mapOf(
            "voice_key_missing" to LiveCallProblem.KeyMissing, "voice_key_invalid" to LiveCallProblem.KeyInvalid,
            "voice_model_unavailable" to LiveCallProblem.ModelUnavailable, "voice_voice_unavailable" to LiveCallProblem.VoiceUnavailable,
            "voice_calls_limited" to LiveCallProblem.CallsLimited, "voice_provider_limited" to LiveCallProblem.ProviderLimited,
            "voice_call_active" to LiveCallProblem.CallActive,
            "voice_provider_unreachable" to LiveCallProblem.ProviderUnreachable, "voice_no_realtime_model" to LiveCallProblem.NoRealtimeModel,
            "not_found" to LiveCallProblem.NotAvailable, "ai_consent_required" to LiveCallProblem.ConsentRequired,
            "account_deletion_pending" to LiveCallProblem.AccountDeletionPending,
            "something new" to LiveCallProblem.Failed, null to LiveCallProblem.Failed,
        ).forEach { (code, problem) -> assertEquals(code.toString(), problem, LiveCallProblem.of(code)) }
        assertEquals(LiveCallProblem.CallsLimited, LiveCallProblem.of(VoiceApi.Refused("voice_calls_limited", 429)))
        assertEquals(R.string.mexerica_live_error_call_active, problemText(LiveCallProblem.of(VoiceApi.Refused("voice_call_active", 409))))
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
                    "/mexerica-voice/realtime/google/preview" -> Triple(200, "audio/wav", byteArrayOf(4, 5))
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
            assertThrows(VoiceApi.Refused::class.java) { runBlocking { api.livePreview("xai", null, "v1", "en") } }
            assertEquals(before, seen.size)
            assertArrayEquals(byteArrayOf(4, 5), runBlocking { api.livePreview("google", "gemini-4-live", "Kore", "pt-BR") })
            assertEquals("POST /mexerica-voice/realtime/google/preview", seen.last().substringBefore(" {"))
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
        val relay = VoiceCapabilities.Relay(listOf("openai"), 900, listOf(30, 60), 1)
        val offer = VoiceCapabilities(emptyList(), listOf("openai"), emptyList(), emptyList(), emptyList(), 1800, 60, relay = relay)
        val ok = listOf(VoiceKey("openai", "abcd", true))
        assertEquals(listOf("openai"), LiveCallChoice.usable(offer, ok))
        assertEquals(emptyList<String>(), LiveCallChoice.usable(offer, listOf(VoiceKey("openai", "abcd", false))))
        assertEquals(emptyList<String>(), LiveCallChoice.usable(offer.copy(relay = null), ok))
        // Google is placed by this app too, but only where the server offers it and its key works.
        assertEquals(emptyList<String>(), LiveCallChoice.usable(offer, listOf(VoiceKey("google", "abcd", true))))
        val google = offer.copy(relay = relay.copy(providers = listOf("google")))
        assertEquals(listOf("google"), LiveCallChoice.usable(google, listOf(VoiceKey("google", "abcd", true))))
        assertEquals(emptyList<String>(), LiveCallChoice.usable(google, listOf(VoiceKey("google", "abcd", false))))
        assertEquals(
            listOf("google", "openai"),
            LiveCallChoice.usable(offer.copy(relay = relay.copy(providers = listOf("google", "xai", "openai"))), ok + VoiceKey("google", "abcd", true) + VoiceKey("xai", "abcd", true)),
        )
        assertEquals(emptyList<String>(), LiveCallChoice.usable(null, ok))
        assertEquals("openai", LiveCallChoice.provider("xai", listOf("openai")))
        assertNull(LiveCallChoice.provider(null, emptyList()))
    }
}
