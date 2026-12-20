package ai.nuphos.android.mexerica

import ai.nuphos.android.data.BackendOrigin
import ai.nuphos.android.mexerica.bottools.BotTools
import ai.nuphos.android.mexerica.voice.BotCall
import ai.nuphos.android.mexerica.voice.BotReader
import ai.nuphos.android.mexerica.voice.BotVoiceArea
import ai.nuphos.android.mexerica.voice.BotVoiceAreaModel
import ai.nuphos.android.mexerica.voice.BotVoiceAreasApi
import ai.nuphos.android.mexerica.voice.BotVoiceAreasOffer
import ai.nuphos.android.mexerica.voice.BotVoiceCodec
import ai.nuphos.android.mexerica.voice.BotVoiceResult
import ai.nuphos.android.mexerica.voice.BotVoiceTarget
import ai.nuphos.android.mexerica.voice.LiveValue
import ai.nuphos.android.mexerica.voice.LiveVoiceChoice
import ai.nuphos.android.mexerica.voice.ReadAloudValue
import ai.nuphos.android.mexerica.voice.ReadChoice
import ai.nuphos.android.mexerica.voice.ReadTuning
import ai.nuphos.android.mexerica.voice.RelayCallRequest
import ai.nuphos.android.mexerica.voice.VoiceApi
import ai.nuphos.android.mexerica.voice.VoiceCapabilities
import ai.nuphos.android.mexerica.voice.VoiceControl
import com.sun.net.httpserver.HttpServer
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.net.InetSocketAddress

/** The Bot voice areas contract (voice.botVoiceAreas v1): what is read, what is sent, and that nothing falls back. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36], application = android.app.Application::class)
class BotVoiceAreasTest {
    private lateinit var server: HttpServer
    private lateinit var token: String
    private data class Hit(val method: String, val path: String, val query: String?, val body: String)
    private val hits = java.util.Collections.synchronizedList(mutableListOf<Hit>())
    private val answers = mutableMapOf<String, Pair<Int, String>>()

    @Before fun serve() {
        ai.nuphos.android.data.Http.client = okhttp3.OkHttpClient()
        server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply {
            createContext("/") { exchange ->
                val sent = exchange.requestBody.readBytes().decodeToString()
                val path = exchange.requestURI.path
                hits += Hit(exchange.requestMethod, path, exchange.requestURI.rawQuery?.let { java.net.URLDecoder.decode(it, "UTF-8") }, sent)
                val (status, body) = answers.entries.firstOrNull { path.endsWith(it.key) }?.value ?: (404 to "{}")
                val bytes = body.toByteArray()
                exchange.sendResponseHeaders(status, bytes.size.toLong())
                exchange.responseBody.use { it.write(bytes) }
            }
            start()
        }
        token = "fixture-bot-voice-token-${server.address.port}"
        BackendOrigin.bind(token, "http://127.0.0.1:${server.address.port}")
    }

    @After fun stop() = server.stop(0)

    private fun json(text: String) = Json.parseToJsonElement(text)
    private fun voice(text: String) = Json.parseToJsonElement(text) as JsonObject

    @Test fun theOfferIsReadOnlyInVersionOneWithItsAnnouncedControls() {
        val offer = BotVoiceAreasOffer.parse(voice("""{"botVoiceAreas":{"version":1,"maxBots":50,"tools":{"translation":false},
            "tuning":{"readAloud":[{"provider":"elevenlabs","controls":{"stability":{"min":0,"max":1,"step":0.05},"loudness":{"min":0,"max":1,"step":0.1}}},
              {"provider":"xai","model":null,"controls":{"speed":{"min":0.5,"max":2,"step":0.05}}},
              {"provider":"nobody","controls":{"speed":{"min":0.5,"max":2,"step":0.05}}}],
             "live":[{"provider":"openai","model":"gpt-live-1.2","controls":{"tone":{"values":["calm","shouting"]},"pace":{"values":["slow"]}}}]}}}"""))!!
        assertEquals(50, offer.maxBots)
        assertEquals(false, offer.translation)
        // A control or provider not announced, or not known here, is never offered.
        assertEquals(setOf("stability"), offer.controls(BotVoiceArea.ReadAloud, "elevenlabs", "eleven_v3").keys)
        assertEquals(VoiceControl.Range(0.5, 2.0, 0.05), offer.controls(BotVoiceArea.ReadAloud, "xai", null)["speed"])
        assertTrue(offer.controls(BotVoiceArea.ReadAloud, "xai", "other").isEmpty())
        assertTrue(offer.controls(BotVoiceArea.ReadAloud, "nobody", null).isEmpty())
        assertEquals(VoiceControl.Values(listOf("calm")), offer.controls(BotVoiceArea.Live, "openai", "gpt-live-1.2")["tone"])
        assertTrue(offer.controls(BotVoiceArea.Live, "openai", "another").isEmpty())

        assertNull(BotVoiceAreasOffer.parse(voice("""{}""")))
        assertNull(BotVoiceAreasOffer.parse(voice("""{"botVoiceAreas":{"version":2,"maxBots":50,"tuning":{}}}""")))
        assertNull(BotVoiceAreasOffer.parse(voice("""{"botVoiceAreas":{"version":"1","maxBots":50}}""")))
    }

    @Test fun anInsecureServerNeverGetsTheBotAreas() {
        val read = VoiceCapabilities.read("""{"voice":{"version":1,"settingsV2":true,"call":["speech"],"keys":["openai"],"realtime":[],"tts":["openai"],"stt":["openai"],
            "speechVoices":["openai"],"limits":{"maxCallSeconds":1800,"silenceSeconds":60},"botVoiceAreas":{"version":1,"maxBots":50,"tuning":{}}}}""")!!
        assertTrue(read.botVoiceAreas != null)
        assertNull(read.forOrigin("http://example.test").botVoiceAreas)
    }

    @Test fun eachAreaRoundTripsAndAnUnknownValueIsNoValue() {
        val cloud = ReadAloudValue(true, ReadChoice.Cloud("xai", null, "eve", ReadTuning(speed = 1.15, tone = "calm")))
        assertEquals(json("""{"enabled":true,"choice":{"provider":"xai","model":null,"voice":"eve","tuning":{"speed":1.15,"tone":"calm"}}}"""), BotVoiceCodec.json(cloud))
        assertEquals(cloud, BotVoiceCodec.readAloud(BotVoiceCodec.json(cloud)))
        assertEquals(ReadAloudValue(false, ReadChoice.Device("Luciana")), BotVoiceCodec.readAloud(json("""{"enabled":false,"choice":{"provider":"device","voice":"Luciana"}}""")))
        assertNull(BotVoiceCodec.readAloud(json("""{"enabled":true,"choice":{"provider":"somewhere","voice":"x"}}""")))
        assertNull(BotVoiceCodec.readAloud(json("""{"choice":null}""")))

        val live = LiveValue(true, LiveVoiceChoice("openai", "gpt-live-1.2", "marin", "calm", "slow"), 120)
        assertEquals(json("""{"enabled":true,"choice":{"provider":"openai","model":"gpt-live-1.2","voice":"marin","tone":"calm","pace":"slow"},"silenceSeconds":120}"""), BotVoiceCodec.json(live))
        assertEquals(live, BotVoiceCodec.live(BotVoiceCodec.json(live)))
        assertNull(BotVoiceCodec.live(json("""{"enabled":true,"choice":{"provider":"xai","model":"m","voice":"v"}}""")))

        assertEquals(BotTools(true, false), BotVoiceCodec.tools(json("""{"transcription":true,"translation":false}""")))
        assertNull(BotVoiceCodec.tools(json("""{"transcription":"yes","translation":false}""")))
    }

    @Test fun readsSendTheTeamAndANotOwnedBotIsNothing() = runBlocking {
        answers["/mexerica-voice/bots/bot-a/settings/live"] = 200 to """{"value":{"enabled":false,"choice":null},"revision":"r1","inherited":true}"""
        val api = BotVoiceAreasApi(VoiceApi(token), 2)
        val view = api.view(BotVoiceAreasApi.LIVE, "bot-a", "team 1")!!
        assertEquals(LiveValue(false, null), view.value)
        assertEquals("r1", view.revision)
        assertEquals("teamId=team 1", hits.single().query)
        // 404 is a Bot this person does not own here: nothing, never someone else's voice.
        assertNull(api.view(BotVoiceAreasApi.LIVE, "bot-z", "team-1"))
        try { api.view(BotVoiceAreasApi.LIVE, "../keys", "team-1"); fail() } catch (_: IllegalArgumentException) {}
    }

    @Test fun manyBotsAreAskedInPagesOfTheAnnouncedSize() = runBlocking {
        answers["/mexerica-voice/bots/settings/tools"] = 200 to """{"bots":{"a":{"value":{"transcription":true,"translation":false},"revision":"ra","inherited":false}}}"""
        val views = BotVoiceAreasApi(VoiceApi(token), 2).views(BotVoiceAreasApi.TOOLS, listOf("a", "b", "c", "a"), "team-1")
        assertEquals(setOf("a"), views.keys)
        assertEquals(listOf("teamId=team-1&ids=a,b", "teamId=team-1&ids=c"), hits.map { it.query })
    }

    @Test fun aChangeCarriesItsRevisionAndIsSentOnce() = runBlocking {
        answers["/mexerica-voice/bots/bot-a/settings/live"] = 409 to """{"error":{"code":"bot_voice_conflict"}}"""
        try {
            BotVoiceAreasApi(VoiceApi(token)).save(BotVoiceAreasApi.LIVE, "bot-a", "team-1", LiveValue(false, null), "r1")
            fail()
        } catch (e: VoiceApi.Refused) { assertEquals(409, e.status) }
        val sent = hits.single()
        assertEquals("PATCH", sent.method)
        assertEquals(json("""{"value":{"enabled":false,"choice":null},"ifRevision":"r1"}"""), json(sent.body))
    }

    @Test fun applyToAllIsOneBatchPerPageAndEachResultStandsAlone() = runBlocking {
        answers["/mexerica-voice/bots/settings/tools/batch"] = 200 to """{"results":[
            {"botId":"a","ok":true,"view":{"value":{"transcription":true,"translation":false},"revision":"ra2","inherited":false},"before":null},
            {"botId":"b","ok":false,"code":"voice_key_missing"}]}"""
        val results = BotVoiceAreasApi(VoiceApi(token)).saveAll(BotVoiceAreasApi.TOOLS, "team-1", BotTools(true, false), listOf("a" to "ra", "b" to "rb"))
        assertEquals(1, hits.size)
        assertEquals(json("""{"value":{"transcription":true,"translation":false},"bots":[{"botId":"a","ifRevision":"ra"},{"botId":"b","ifRevision":"rb"}]}"""), json(hits.single().body))
        assertTrue(results[0] is BotVoiceResult.Saved)
        assertEquals("voice_key_missing", (results[1] as BotVoiceResult.Failed).code)
        // Results out of the order asked are not trusted.
        try {
            BotVoiceAreasApi(VoiceApi(token)).saveAll(BotVoiceAreasApi.TOOLS, "team-1", null, listOf("b" to "rb", "a" to "ra")); fail()
        } catch (_: java.io.IOException) {}
    }

    @Test fun eachCodeBecomesAPlainProblem() {
        assertEquals(BotVoiceAreaModel.Problem.Conflict, BotVoiceAreaModel.problem("bot_voice_conflict"))
        assertEquals(BotVoiceAreaModel.Problem.KeyMissing, BotVoiceAreaModel.problem("voice_key_missing"))
        assertEquals(BotVoiceAreaModel.Problem.Invalid, BotVoiceAreaModel.problem("voice_choice_invalid"))
        assertEquals(BotVoiceAreaModel.Problem.Gone, BotVoiceAreaModel.problem("not_found"))
        assertEquals(BotVoiceAreaModel.Problem.Gone, BotVoiceAreaModel.problem("account_deletion_pending"))
        assertEquals(BotVoiceAreaModel.Problem.Failed, BotVoiceAreaModel.problem("something_new"))
    }

    @Test fun theBotsReadingFollowsItsAreaAndOffReadsNothing() {
        val target = BotVoiceTarget("bot-a", "team-1")
        assertNull(BotReader.of(ReadAloudValue(false, ReadChoice.Cloud("xai", null, "eve")), target))
        assertEquals(BotReader.Account, BotReader.of(ReadAloudValue(true, null), target))
        assertEquals(BotReader.Device("Luciana"), BotReader.of(ReadAloudValue(true, ReadChoice.Device("Luciana")), target))
        assertEquals(BotReader.Bot(target), BotReader.of(ReadAloudValue(true, ReadChoice.Cloud("xai", null, "eve")), target))
    }

    @Test fun aCallNeverSwapsTheBotsProviderAndAsksForItsSettings() {
        val mine = LiveValue(true, LiveVoiceChoice("google", "gemini-live", "Kore"), 300)
        assertNull(BotCall.provider(mine, usable = listOf("openai"), account = "openai"))
        assertEquals("google", BotCall.provider(mine, usable = listOf("openai", "google"), account = "openai"))
        assertNull(BotCall.provider(mine.copy(enabled = false), usable = listOf("openai", "google"), account = "openai"))
        assertEquals("openai", BotCall.provider(LiveValue(true, null), usable = listOf("openai"), account = "openai"))

        val base = RelayCallRequest(sessionId = "bot-a", provider = "openai", model = "gpt-live-1.2", voice = "marin", language = "pt-BR", silenceSeconds = 60)
        val call = BotCall.request(mine, "google", base, silenceChoices = listOf(60, 120))
        assertTrue(call.useBotSettings)
        assertEquals("gemini-live", call.model)
        assertEquals("Kore", call.voice)
        assertEquals(60, call.silenceSeconds)
        assertTrue(!base.useBotSettings)
    }
}
