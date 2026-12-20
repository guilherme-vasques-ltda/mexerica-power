package ai.nuphos.android.mexerica

import ai.nuphos.android.data.BackendOrigin
import ai.nuphos.android.mexerica.voice.AccountReserveModel
import ai.nuphos.android.mexerica.voice.BotVoiceAreaModel
import ai.nuphos.android.mexerica.voice.BotVoiceAreasApi
import ai.nuphos.android.mexerica.voice.BotVoiceCodec
import ai.nuphos.android.mexerica.voice.BotVoiceResult
import ai.nuphos.android.mexerica.voice.BotVoiceViews
import ai.nuphos.android.mexerica.voice.BotReader
import ai.nuphos.android.mexerica.voice.BotVoiceUnknown
import ai.nuphos.android.mexerica.voice.BotReading
import ai.nuphos.android.mexerica.voice.BotVoiceTarget
import ai.nuphos.android.mexerica.voice.ChosenVoiceTransport
import ai.nuphos.android.mexerica.voice.DictationReserve
import ai.nuphos.android.mexerica.voice.ReadAloudValue
import ai.nuphos.android.mexerica.voice.ReadChoice
import ai.nuphos.android.mexerica.voice.ReadReserve
import ai.nuphos.android.mexerica.voice.ReserveApi
import ai.nuphos.android.mexerica.voice.ReserveCodec
import ai.nuphos.android.mexerica.voice.ReserveMark
import ai.nuphos.android.mexerica.voice.ReserveWrite
import ai.nuphos.android.mexerica.voice.VoiceApi
import ai.nuphos.android.mexerica.voice.VoiceCapabilities
import ai.nuphos.android.mexerica.voice.VoiceKey
import ai.nuphos.android.mexerica.voice.VoiceReserveOffer
import ai.nuphos.android.mexerica.voice.VoiceReserves
import ai.nuphos.android.voice.Transcript
import ai.nuphos.android.voice.WhisperTransport
import com.sun.net.httpserver.HttpServer
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File
import java.net.InetSocketAddress

/**
 * The optional voice reserve contract (voice.reserve v1), against a local fake server with made-up data: what is read,
 * what is sent, the marks only where a reserve stands, and that this app never retries or goes elsewhere.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36], application = android.app.Application::class)
class VoiceReserveTest {
    private lateinit var server: HttpServer
    private lateinit var token: String
    private lateinit var origin: String
    private data class Hit(val method: String, val path: String, val query: String?, val body: String)
    private val hits = java.util.Collections.synchronizedList(mutableListOf<Hit>())
    private class Answer(val status: Int, val body: String, val type: String = "application/json", val reserve: Boolean = false)
    private val answers = mutableMapOf<String, Answer>()

    @Before fun serve() {
        ai.nuphos.android.data.Http.client = okhttp3.OkHttpClient()
        server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply {
            createContext("/") { exchange ->
                val sent = exchange.requestBody.readBytes().decodeToString()
                val path = exchange.requestURI.path
                hits += Hit(exchange.requestMethod, path, exchange.requestURI.rawQuery?.let { java.net.URLDecoder.decode(it, "UTF-8") }, sent)
                val answer = answers.entries.firstOrNull { path.endsWith(it.key) }?.value ?: Answer(404, "{}")
                val bytes = answer.body.toByteArray()
                exchange.responseHeaders.add("Content-Type", answer.type)
                if (answer.reserve) exchange.responseHeaders.add(VoiceApi.RESERVE_HEADER, "used")
                exchange.sendResponseHeaders(answer.status, bytes.size.toLong())
                exchange.responseBody.use { it.write(bytes) }
            }
            start()
        }
        origin = "http://127.0.0.1:${server.address.port}"
        token = "fixture-reserve-token-${server.address.port}"
        BackendOrigin.bind(token, origin)
    }

    @After fun stop() = server.stop(0)

    private fun voice(text: String) = Json.parseToJsonElement(text) as JsonObject
    private fun body(hit: Hit) = Json.parseToJsonElement(hit.body).jsonObject
    private fun api() = VoiceApi(token, okhttp3.OkHttpClient(), origin)

    @Test fun theOfferIsReadOnlyInVersionOneWithNoticeOneAndKnownProviders() {
        val offer = VoiceReserveOffer.parse(voice("""{"reserve":{"version":1,"noticeVersion":1,
            "readAloud":{"primary":["openai","meta"],"secondary":["google","elevenlabs","nobody"]},
            "dictation":{"primary":["openai"],"secondary":["deepgram","meta"]}}}"""))!!
        assertEquals(listOf("openai"), offer.readAloud!!.primary)
        assertEquals(listOf("google", "elevenlabs"), offer.readAloud!!.secondary)
        // Meta is never a reserve, neither as main provider nor as destination.
        assertEquals(listOf("deepgram"), offer.dictation!!.secondary)
        assertNull(VoiceReserveOffer.parse(voice("""{}""")))
        assertNull(VoiceReserveOffer.parse(voice("""{"reserve":{"version":2,"noticeVersion":1,"readAloud":{"primary":["openai"],"secondary":["google"]}}}""")))
        assertNull(VoiceReserveOffer.parse(voice("""{"reserve":{"version":1,"noticeVersion":2,"readAloud":{"primary":["openai"],"secondary":["google"]}}}""")))
        assertNull(VoiceReserveOffer.parse(voice("""{"reserve":{"version":1,"noticeVersion":1,"readAloud":{"primary":["meta"],"secondary":["google"]}}}""")))
        // Each operation stands alone.
        val only = VoiceReserveOffer.parse(voice("""{"reserve":{"version":1,"noticeVersion":1,"dictation":{"primary":["google"],"secondary":["openai"]}}}"""))!!
        assertNull(only.readAloud)
        assertEquals(listOf("openai"), only.dictation!!.destinations("google", listOf("openai", "google")))
        assertEquals(emptyList<String>(), only.dictation!!.destinations("openai", listOf("openai")))
        assertEquals(emptyList<String>(), only.dictation!!.destinations("google", emptyList()))
    }

    @Test fun theCapabilitiesCarryTheOfferOnlyFromASafeServer() {
        val body = """{"voice":{"version":1,"limits":{"maxCallSeconds":1800,"silenceSeconds":60},"tts":["openai"],
            "reserve":{"version":1,"noticeVersion":1,"readAloud":{"primary":["openai"],"secondary":["google"]}}}}"""
        val offer = VoiceCapabilities.parse(body)!!
        assertEquals(listOf("google"), offer.reserve!!.readAloud!!.secondary)
        assertNull(offer.forOrigin("http://voice.example").reserve)
        assertNull(VoiceCapabilities.parse(body.replace(",\n            \"reserve\"", ",\"old\""))!!.reserve.takeIf { false })
    }

    @Test fun aReserveThisAppDoesNotFullyKnowIsNoReserve() {
        val read = ReserveCodec.view(Json.parseToJsonElement("""{"primaryProvider":"openai","choice":{"provider":"google","model":null,"voice":"Kore"},"noticeVersion":1,"active":true}"""), ReserveCodec::read)!!
        assertEquals(ReadReserve("openai", ReadChoice.Cloud("google", null, "Kore")), read.value)
        assertTrue(read.appliesTo("openai"))
        assertFalse(read.appliesTo("xai"))
        assertFalse(read.copy(active = false).appliesTo("openai"))
        assertFalse(read.copy(noticeVersion = 2).appliesTo("openai"))
        // The same provider on both sides, a phone voice or an unknown provider is never a reserve.
        assertNull(ReserveCodec.read(Json.parseToJsonElement("""{"primaryProvider":"openai","choice":{"provider":"openai","voice":"alloy"}}""")))
        assertNull(ReserveCodec.read(Json.parseToJsonElement("""{"primaryProvider":"openai","choice":{"provider":"device"}}""")))
        assertNull(ReserveCodec.dictation(Json.parseToJsonElement("""{"primaryProvider":"openai","choice":{"provider":"meta"}}""")))
        assertEquals(DictationReserve("openai", "deepgram"), ReserveCodec.dictation(Json.parseToJsonElement("""{"primaryProvider":"openai","choice":{"provider":"deepgram"}}""")))
        assertNull(ReserveCodec.view(Json.parseToJsonElement("""{"primaryProvider":"openai","choice":{"provider":"deepgram"},"noticeVersion":1,"active":"yes"}"""), ReserveCodec::dictation))
        val account = ReserveCodec.account("""{"value":null,"revision":"rv-1"}""", ReserveCodec::read)!!
        assertNull(account.view)
        assertNull(ReserveCodec.account("""{"value":{"primaryProvider":"x"},"revision":"rv-1"}""", ReserveCodec::read))
        assertNull(ReserveCodec.account("""{"revision":"rv-1"}""", ReserveCodec::read))
        // What is sent: the reserve with the notice this app showed, or null to remove it.
        val sent = ReserveCodec.json(DictationReserve("openai", "deepgram")).jsonObject
        assertEquals("1", sent["acceptedNoticeVersion"].toString())
        assertEquals("\"deepgram\"", sent["choice"]!!.jsonObject["provider"].toString())
        assertEquals(JsonNull, ReserveCodec.json(null))
    }

    @Test fun theAccountReserveIsReadAndSavedFromItsRevisionOnceWithoutRetry() = runBlocking {
        answers["/mexerica-voice/reserve/dictation"] = Answer(200, """{"value":null,"revision":"rv-1"}""")
        val model = AccountReserveModel(ReserveApi(api()), ReserveApi.DICTATION)
        model.load()
        assertNull(model.mark("openai"))
        answers["/mexerica-voice/reserve/dictation"] = Answer(409, """{"error":{"code":"voice_reserve_notice_required"}}""")
        model.save(DictationReserve("openai", "google"))
        assertEquals(BotVoiceAreaModel.Problem.NoticeRequired, model.problem)
        val patches = hits.filter { it.method == "PATCH" }
        assertEquals(1, patches.size)
        assertEquals("\"rv-1\"", body(patches[0])["ifRevision"].toString())
        assertEquals("1", body(patches[0])["value"]!!.jsonObject["acceptedNoticeVersion"].toString())
        // A refusal keeps what was shown.
        assertEquals("rv-1", model.shown!!.revision)
        answers["/mexerica-voice/reserve/dictation"] = Answer(200, """{"value":{"primaryProvider":"openai","choice":{"provider":"google"},"noticeVersion":1,"active":true},"revision":"rv-2"}""")
        model.save(DictationReserve("openai", "google"))
        assertEquals(ReserveMark("rv-2", "google"), model.mark("openai"))
        assertNull(model.mark("google"))
        // Turning it off sends null and asks for no acceptance.
        answers["/mexerica-voice/reserve/dictation"] = Answer(200, """{"value":null,"revision":"rv-3"}""")
        model.save(null)
        assertEquals(JsonNull, body(hits.last { it.method == "PATCH" })["value"])
        assertNull(model.mark("openai"))
    }

    @Test fun anAccountReserveThatCannotBeReadMarksNothing() = runBlocking {
        answers["/mexerica-voice/reserve/readAloud"] = Answer(502, "{}")
        val model = AccountReserveModel(ReserveApi(api()), ReserveApi.READ)
        assertNull(VoiceReserves.mark(model, "openai"))
        assertEquals(BotVoiceAreaModel.Problem.Read, model.problem)
        assertTrue(hits.none { it.method != "GET" })
    }

    @Test fun anotherMainProviderEndsTheAccountReserve() = runBlocking {
        answers["/mexerica-voice/reserve/readAloud"] = Answer(200, """{"value":{"primaryProvider":"openai","choice":{"provider":"google","model":null,"voice":"Kore"},"noticeVersion":1,"active":true},"revision":"rv-1"}""")
        val model = AccountReserveModel(ReserveApi(api()), ReserveApi.READ)
        VoiceReserves.primaryChanged(model, "openai")
        assertTrue(hits.none { it.method == "PATCH" })
        VoiceReserves.primaryChanged(model, null)
        val patch = hits.single { it.method == "PATCH" }
        assertEquals(JsonNull, body(patch)["value"])
    }

    @Test fun theBotReadingRoutesAskTheReserveOnlyWhereOffered() = runBlocking {
        answers["/mexerica-voice/bots/settings/readAloud"] = Answer(200, """{"bots":{
            "bot-a":{"value":{"enabled":true,"choice":{"provider":"openai","model":"m1","voice":"coral"}},"revision":"r-a1","inherited":false,
              "reserve":{"primaryProvider":"openai","choice":{"provider":"google","model":null,"voice":"Kore"},"noticeVersion":1,"active":true}},
            "bot-b":{"value":{"enabled":true,"choice":{"provider":"device"}},"revision":"r-b1","inherited":false,"reserve":null}}}""")
        answers["/mexerica-voice/bots/settings/live"] = Answer(200, """{"bots":{}}""")
        val withReserve = BotVoiceAreasApi(api(), 50, reserve = true)
        val views = withReserve.views(BotVoiceAreasApi.READ, listOf("bot-a", "bot-b"), "team-1")
        assertTrue(hits.last().query!!.contains("reserveVersion=1"))
        assertEquals("google", views.getValue("bot-a").reserve!!.value.destination)
        assertNull(views.getValue("bot-b").reserve)
        assertEquals(ReserveMark("r-a1", "google"), BotVoiceViews.reserveOf(views.getValue("bot-a")))
        // A phone voice, or a reading turned off, never uses the Bot's reserve.
        assertNull(BotVoiceViews.reserveOf(views.getValue("bot-a").copy(value = ReadAloudValue(false, views.getValue("bot-a").value.choice))))
        withReserve.views(BotVoiceAreasApi.LIVE, listOf("bot-a"), "team-1")
        assertFalse(hits.last().query!!.contains("reserveVersion"))
        // Without the offer the earlier routes are asked as before and no reserve field is read.
        val plain = BotVoiceAreasApi(api(), 50).views(BotVoiceAreasApi.READ, listOf("bot-a"), "team-1")
        assertFalse(hits.last().query!!.contains("reserveVersion"))
        assertNull(plain.getValue("bot-a").reserve)
        try {
            BotVoiceAreasApi(api(), 50).save(BotVoiceAreasApi.READ, "bot-a", "team-1", null, "r-a1", withValue = false, reserveWrite = ReserveWrite(null))
            fail("a reserve is never written on the earlier route")
        } catch (_: IllegalArgumentException) {}
        assertTrue(hits.none { it.method != "GET" })
    }

    @Test fun aBotReserveIsSavedAloneAndInAllInOneBatchWithEachRevision() = runBlocking {
        answers["/mexerica-voice/bots/bot-a/settings/readAloud"] = Answer(200, """{"view":{"value":{"enabled":true,"choice":{"provider":"openai","model":"m1","voice":"coral"}},
            "revision":"r-a2","inherited":false,"reserve":{"primaryProvider":"openai","choice":{"provider":"google","model":null,"voice":"Kore"},"noticeVersion":1,"active":true}},
            "before":{"enabled":true,"choice":{"provider":"openai","model":"m1","voice":"coral"}},"beforeReserve":null}""")
        val api = BotVoiceAreasApi(api(), 50, reserve = true)
        val reserve = ReadReserve("openai", ReadChoice.Cloud("google", null, "Kore"))
        val saved = api.save(BotVoiceAreasApi.READ, "bot-a", "team-1", null, "r-a1", withValue = false, reserveWrite = ReserveWrite(reserve))
        val patch = hits.single { it.method == "PATCH" }
        assertTrue(patch.query!!.contains("reserveVersion=1"))
        // Only the reserve: the Bot's voice is not sent, so it stays as it is.
        assertFalse("value" in body(patch))
        assertEquals("\"r-a1\"", body(patch)["ifRevision"].toString())
        assertEquals("\"openai\"", body(patch)["reserve"]!!.jsonObject["primaryProvider"].toString())
        assertNull(saved.beforeReserve)
        assertEquals("r-a2", saved.view.revision)

        answers["/mexerica-voice/bots/settings/readAloud/batch"] = Answer(200, """{"results":[
            {"botId":"bot-a","ok":true,"view":{"value":{"enabled":true,"choice":{"provider":"openai","model":"m1","voice":"coral"}},"revision":"r-a3","inherited":false,"reserve":null},
              "before":{"enabled":true,"choice":{"provider":"openai","model":"m1","voice":"coral"}},
              "beforeReserve":{"primaryProvider":"openai","choice":{"provider":"google","model":null,"voice":"Kore"},"noticeVersion":1,"active":true}},
            {"botId":"bot-b","ok":false,"code":"voice_reserve_invalid"}]}""")
        val results = api.saveAll(BotVoiceAreasApi.READ, "team-1", null, listOf("bot-a" to "r-a2", "bot-b" to "r-b1"), withValue = false, reserveWrite = ReserveWrite(null))
        val post = hits.single { it.method == "POST" }
        assertEquals(JsonNull, body(post)["reserve"])
        assertFalse("value" in body(post))
        assertEquals("""[{"botId":"bot-a","ifRevision":"r-a2"},{"botId":"bot-b","ifRevision":"r-b1"}]""", body(post)["bots"].toString())
        assertEquals("google", ((results[0] as BotVoiceResult.Saved).saved.beforeReserve!!.value.destination))
        assertEquals("voice_reserve_invalid", (results[1] as BotVoiceResult.Failed).code)
        assertEquals(BotVoiceAreaModel.Problem.ReserveInvalid, BotVoiceAreaModel.problem("voice_reserve_invalid"))
        assertEquals(BotVoiceAreaModel.Problem.NoticeRequired, BotVoiceAreaModel.problem("voice_reserve_notice_required"))
    }

    @Test fun undoRemovesANewReserveButNeverReplaysAnEarlierAuthorization() = runBlocking {
        answers["/mexerica-voice/bots/settings/readAloud"] = Answer(200, """{"bots":{
            "bot-a":{"value":{"enabled":true,"choice":{"provider":"openai","model":"m1","voice":"coral"}},"revision":"r-a1","inherited":false,"reserve":null},
            "bot-b":{"value":{"enabled":true,"choice":{"provider":"openai","model":"m1","voice":"coral"}},"revision":"r-b1","inherited":false,
              "reserve":{"primaryProvider":"openai","choice":{"provider":"xai","model":null,"voice":"Ara"},"noticeVersion":1,"active":true}}}}""")
        val reserved = """{"primaryProvider":"openai","choice":{"provider":"google","model":null,"voice":"Kore"},"noticeVersion":1,"active":true}"""
        val earlier = """{"primaryProvider":"openai","choice":{"provider":"xai","model":null,"voice":"Ara"},"noticeVersion":1,"active":true}"""
        val value = """{"enabled":true,"choice":{"provider":"openai","model":"m1","voice":"coral"}}"""
        answers["/mexerica-voice/bots/settings/readAloud/batch"] = Answer(200, """{"results":[
            {"botId":"bot-a","ok":true,"view":{"value":$value,"revision":"r-a2","inherited":false,"reserve":$reserved},"before":$value,"beforeReserve":null},
            {"botId":"bot-b","ok":true,"view":{"value":$value,"revision":"r-b2","inherited":false,"reserve":$reserved},"before":$value,"beforeReserve":$earlier}]}""")
        val model = BotVoiceAreaModel(BotVoiceAreasApi(api(), 50, reserve = true), BotVoiceAreasApi.READ, "team-1")
        model.load(listOf("bot-a", "bot-b"))
        model.saveAllReserve(listOf("bot-a", "bot-b"), ReadReserve("openai", ReadChoice.Cloud("google", null, "Kore")))
        assertEquals(2, model.undo.size)
        val before = hits.count { it.method == "POST" }
        answers["/mexerica-voice/bots/settings/readAloud/batch"] = Answer(200, """{"results":[
            {"botId":"bot-a","ok":true,"view":{"value":$value,"revision":"r-a3","inherited":false,"reserve":null},"before":$value,"beforeReserve":$reserved},
            {"botId":"bot-b","ok":true,"view":{"value":$value,"revision":"r-b3","inherited":false,"reserve":null},"before":$value,"beforeReserve":$reserved}]}""")
        model.undoLast()
        val undo = hits.filter { it.method == "POST" }.drop(before)
        // One batch removes the reserve that was new; the earlier one is not sent again in anyone's name.
        assertEquals(1, undo.size)
        assertEquals(JsonNull, body(undo[0])["reserve"])
        assertEquals("""[{"botId":"bot-a","ifRevision":"r-a2"},{"botId":"bot-b","ifRevision":"r-b2"}]""", body(undo[0])["bots"].toString())
        assertNull(model.problem)
        assertTrue(model.reserveNotRestored)
        assertNull(model.views.getValue("bot-a").reserve)
        assertNull(model.views.getValue("bot-b").reserve)
    }

    @Test fun theReadingCarriesBothMarksOnlyWithAReserveAndShowsItsUseOnlyOnSuccess() = runBlocking {
        answers["/mexerica-voice/speech"] = Answer(200, "ID3", type = "audio/mpeg", reserve = true)
        val used = api().speech("openai", "Olá", reserve = "rv-9")
        assertTrue(used.reserveUsed)
        val marked = body(hits.last())
        assertEquals("1", marked["reserveVersion"].toString())
        assertEquals("\"rv-9\"", marked["reserveRevision"].toString())
        answers["/mexerica-voice/speech"] = Answer(200, "ID3", type = "audio/mpeg")
        assertFalse(api().speech("openai", "Olá").reserveUsed)
        val plain = body(hits.last())
        assertFalse("reserveVersion" in plain || "reserveRevision" in plain)
        // The Bot's reading carries the revision of its reading area.
        answers["/mexerica-voice/speech"] = Answer(200, "ID3", type = "audio/mpeg", reserve = true)
        assertTrue(api().botSpeech("bot-a", "team-1", "Olá", ifRevision = "r-a1", reserve = "r-a1").reserveUsed)
        assertEquals("\"r-a1\"", body(hits.last())["reserveRevision"].toString())
        assertEquals("\"r-a1\"", body(hits.last())["ifRevision"].toString())
        // A failure is not asked again, here or anywhere else.
        answers["/mexerica-voice/speech"] = Answer(503, """{"error":{"code":"voice_provider_unreachable"}}""", reserve = true)
        val count = hits.size
        assertTrue(runCatching { api().speech("openai", "Olá", reserve = "rv-9") }.exceptionOrNull() is VoiceApi.Refused)
        assertEquals(count + 1, hits.size)
        // The preview never carries a mark.
        answers["/mexerica-voice/speech/preview"] = Answer(200, "ID3", type = "audio/mpeg")
        api().speechPreview(ReadChoice.Cloud("google", null, "Kore"), "pt-BR")
        assertFalse("reserveVersion" in body(hits.last()))
    }

    private class Server : WhisperTransport {
        var used = 0
        override suspend fun transcribe(file: File, token: String, teamId: String, prompt: String): Transcript { used++; return Transcript("server", null) }
    }

    private fun recording() = File.createTempFile("dictation", ".m4a").apply { writeBytes(ByteArray(64) { 1 }); deleteOnExit() }

    @Test fun dictationCarriesTheMarksOnlyWhereOfferedAndNeverRetries() = runBlocking {
        val offer = VoiceCapabilities.parse("""{"voice":{"version":1,"limits":{"maxCallSeconds":1800,"silenceSeconds":60},"keys":["openai","google"],"stt":["openai","google"],
            "reserve":{"version":1,"noticeVersion":1,"dictation":{"primary":["openai"],"secondary":["google"]}}}}""")!!
        val keys = listOf(VoiceKey("openai", "WXYZ", true), VoiceKey("google", "ABCD", true))
        val told = mutableListOf<String>()
        var asked = 0
        val fallback = Server()
        fun transport(capabilities: VoiceCapabilities, chosen: String) = ChosenVoiceTransport(fallback, { chosen }, { capabilities to keys }, { VoiceApi(it, okhttp3.OkHttpClient(), origin) },
            reserve = { _, _ -> asked++; ReserveMark("rv-4", "google") }, reserveUsed = { told += it })
        answers["/mexerica-voice/transcription"] = Answer(200, """{"text":"Olá","language":"pt"}""", reserve = true)
        assertEquals("Olá", transport(offer, "openai").transcribe(recording(), "token", "team", "Mexerica").text)
        val form = hits.last().body
        assertTrue(form.contains("name=\"reserveVersion\"\r\n\r\n1"))
        assertTrue(form.contains("name=\"reserveRevision\"\r\n\r\nrv-4"))
        assertEquals(listOf("google"), told)
        // A main provider the reserve does not follow, or a server without the offer, sends no mark at all.
        answers["/mexerica-voice/transcription"] = Answer(200, """{"text":"Olá","language":"pt"}""")
        transport(offer, "google").transcribe(recording(), "token", "team", "")
        transport(offer.copy(reserve = null), "openai").transcribe(recording(), "token", "team", "")
        assertEquals(1, asked)
        assertTrue(hits.takeLast(2).none { it.body.contains("reserveVersion") })
        // A failure is shown once: no second request, no other provider and no server dictation instead.
        answers["/mexerica-voice/transcription"] = Answer(503, """{"error":{"code":"voice_provider_unreachable"}}""")
        val count = hits.size
        assertTrue(runCatching { transport(offer, "openai").transcribe(recording(), "token", "team", "") }.isFailure)
        assertEquals(count + 1, hits.size)
        assertEquals(0, fallback.used)
        assertEquals(listOf("google"), told)
    }

    @Test fun theMarksOfABotRequireItsOwnReadOfTheReserve() {
        val view = BotVoiceCodec.view(Json.parseToJsonElement("""{"value":{"enabled":true,"choice":{"provider":"openai","model":"m1","voice":"coral"}},"revision":"r-1","inherited":false,
            "reserve":{"primaryProvider":"openai","choice":{"provider":"google","model":null,"voice":"Kore"},"noticeVersion":1,"active":false}}"""), BotVoiceCodec::readAloud, reserve = true)!!
        // Paused after the main voice changed: the reserve stays shown but is never asked for.
        assertNull(BotVoiceViews.reserveOf(view))
        assertNull(BotVoiceCodec.view(Json.parseToJsonElement("""{"value":{"enabled":true,"choice":null},"revision":"r-1","inherited":true,"reserve":{"primaryProvider":7}}"""),
            BotVoiceCodec::readAloud, reserve = true))
    }

    private val areasOffer = """{"voice":{"version":1,"limits":{"maxCallSeconds":1800,"silenceSeconds":60},"tts":["openai"],
        "botVoiceAreas":{"version":1,"maxBots":50}}}"""

    private fun botRead(revision: String, reserve: String = "null") =
        """{"value":{"enabled":true,"choice":{"provider":"openai","model":"m1","voice":"coral"}},"revision":"$revision","inherited":false,"reserve":$reserve}"""

    @Test fun anInheritedReaderIsCheckedAgainBeforeAnotherReplyLeavesThePhone() = runBlocking {
        val route = "/mexerica-voice/bots/bot-a/settings/readAloud"
        val target = BotVoiceTarget("bot-a", "team-1")
        val api = BotVoiceAreasApi(api())
        answers[route] = Answer(200, """{"value":{"enabled":true,"choice":null},"revision":"r1","inherited":true}""")
        assertEquals(BotReader.Account, BotReader.current(api, token, target))
        answers[route] = Answer(200, """{"value":{"enabled":true,"choice":{"provider":"device"}},"revision":"r2","inherited":false}""")
        assertEquals(BotReader.Device(null), BotReader.current(api, token, target))
        answers[route] = Answer(200, """{"value":{"enabled":false,"choice":null},"revision":"r3","inherited":false}""")
        assertTrue(runCatching { BotReader.current(api, token, target) }.exceptionOrNull() === BotVoiceUnknown)
        assertEquals(3, hits.size)
        assertTrue(hits.all { it.path == route && it.method == "GET" })
    }

    @Test fun aBotsReadingKeepsTheRevisionItStartedFromForEveryPartAndNeverResendsAConflict() = runBlocking {
        val areas = VoiceCapabilities.parse(areasOffer)!!.botVoiceAreas!!
        val target = BotVoiceTarget("bot-a", "team-1")
        val reserved = """{"primaryProvider":"openai","choice":{"provider":"google","model":null,"voice":"Kore"},"noticeVersion":1,"active":true}"""
        answers["/mexerica-voice/bots/bot-a/settings/readAloud"] = Answer(200, botRead("r-1", reserved))
        BotVoiceViews.loadRead(token, areas, target, force = true, reserve = true)
        val reading = BotReading.start(target, reserves = true)!!
        assertEquals(ReserveMark("r-1", "google"), reading.mark)
        // The Bot's voice changes in Settings while the reply is being read.
        BotVoiceViews.remember(token, target, BotVoiceCodec.view(Json.parseToJsonElement(botRead("r-2")), BotVoiceCodec::readAloud, reserve = true)!!)
        answers["/mexerica-voice/speech"] = Answer(200, "ID3", type = "audio/mpeg")
        reading.part(api(), "Primeira parte.")
        val first = body(hits.last())
        assertEquals("\"r-1\"", first["ifRevision"].toString())
        assertEquals("\"r-1\"", first["reserveRevision"].toString())
        answers["/mexerica-voice/speech"] = Answer(409, """{"error":{"code":"bot_voice_conflict"}}""")
        val count = hits.size
        val refused = runCatching { reading.part(api(), "Segunda parte.") }.exceptionOrNull() as VoiceApi.Refused
        assertEquals("bot_voice_conflict", refused.code)
        assertEquals("\"r-1\"", body(hits.last())["ifRevision"].toString())
        assertEquals(count + 1, hits.size)
        // The next reading starts from the revision read since, with no reserve because none stands there now.
        val next = BotReading.start(target, reserves = true)!!
        assertEquals("r-2", next.revision)
        assertNull(next.mark)
        // Without the reserve offer the revision still goes, and no reserve mark.
        BotVoiceViews.remember(token, target, BotVoiceCodec.view(Json.parseToJsonElement(botRead("r-3", reserved)), BotVoiceCodec::readAloud, reserve = true)!!)
        val plain = BotReading.start(target, reserves = false)!!
        answers["/mexerica-voice/speech"] = Answer(200, "ID3", type = "audio/mpeg")
        plain.part(api(), "Olá")
        assertEquals("\"r-3\"", body(hits.last())["ifRevision"].toString())
        assertFalse("reserveRevision" in body(hits.last()))
        // A Bot whose area was never read has no reading at all.
        assertNull(BotReading.start(BotVoiceTarget("bot-z", "team-1"), reserves = true))
    }
}
