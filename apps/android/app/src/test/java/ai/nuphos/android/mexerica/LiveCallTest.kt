package ai.nuphos.android.mexerica

import ai.nuphos.android.mexerica.voice.GeminiTerms
import ai.nuphos.android.mexerica.voice.LiveCall
import ai.nuphos.android.mexerica.voice.LiveCallChoice
import ai.nuphos.android.mexerica.voice.LiveCallProblem
import ai.nuphos.android.mexerica.voice.LiveCallSound
import ai.nuphos.android.mexerica.voice.RelayCallRequest
import ai.nuphos.android.mexerica.voice.RelayMessage
import ai.nuphos.android.mexerica.voice.VoiceApi
import ai.nuphos.android.mexerica.voice.VoiceCapabilities
import ai.nuphos.android.mexerica.voice.VoiceKey
import kotlinx.coroutines.asCoroutineDispatcher
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.OkHttpClient
import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicInteger

class LiveCallTest {
    private class FakeSound(val opens: Boolean = true) : LiveCallSound {
        val played = CopyOnWriteArrayList<Pair<Int, ByteArray>>()
        @Volatile var flushes = 0
        @Volatile var heard = 0
        @Volatile var started = false
        @Volatile var stopped = false
        @Volatile lateinit var frame: (ByteArray) -> Unit
        override fun start() = opens.also { started = it }
        override fun play(seq: Int, pcm: ByteArray) { played += seq to pcm }
        override fun flush() { flushes++ }
        override fun playedSeq() = heard
        override fun playing() = played.isNotEmpty() && heard < played.last().first
        override fun stop() { stopped = true }
    }

    private val executor = Executors.newSingleThreadExecutor()
    private val dispatcher = executor.asCoroutineDispatcher()

    @After fun tearDown() { executor.shutdownNow() }

    private val ticket = """{"call":{"id":"c1","protocol":1,"audio":"pcm16-24k","limits":{"maxCallSeconds":900,"silenceSeconds":60}}}"""
    private val ready = """{"type":"ready","protocol":1,"audio":"pcm16-24k","limits":{"maxCallSeconds":900,"silenceSeconds":60}}"""
    private val request = RelayCallRequest("s1", "openai", "pt-BR", model = "gpt-live", voice = "marin", silenceSeconds = 120)

    private fun waitFor(what: String, check: () -> Boolean) {
        val until = System.currentTimeMillis() + 5_000
        while (!check()) {
            if (System.currentTimeMillis() > until) throw AssertionError("timed out waiting for $what")
            Thread.sleep(20)
        }
    }

    private fun call(server: FakeRelayServer, sound: FakeSound, readyMs: Long = 5_000): LiveCall {
        val api = VoiceApi("token", OkHttpClient(), server.origin)
        return LiveCall(api, { frame -> sound.frame = frame; sound }, dispatcher, readyMs)
    }

    private fun body(request: String) = Json.parseToJsonElement(request.substringAfter("/relay/calls ")).jsonObject

    @Test fun teamScopeTravelsOnBothRelayRequests() {
        FakeRelayServer({ _, _, _ -> 200 to ticket }) { sendText(ready) }.use { server ->
            val call = call(server, FakeSound())
            call.start(request.copy(teamId = "team&other=1"))
            waitFor("live") { call.phase == LiveCall.Phase.Live }
            assertTrue(server.requests[0].startsWith("POST /mexerica-voice/relay/calls?teamId=team%26other%3D1 {"))
            assertEquals("GET /mexerica-voice/relay/calls/c1/socket?teamId=team%26other%3D1", server.requests[1])
            call.hangUp()
        }
    }

    @Test fun aCallFollowsTheRelayProtocolThroughItsPhases() {
        val sound = FakeSound()
        FakeRelayServer({ _, _, _ -> 200 to ticket }) {
            sendText("""{"type":"phase","name":"connecting"}""")
            sendText(ready)
            sendText("""{"type":"phase","name":"live"}""")
        }.use { server ->
            val call = call(server, sound)
            call.start(request)
            waitFor("live") { call.phase == LiveCall.Phase.Live }
            assertTrue(server.requests.first().startsWith("POST /mexerica-voice/relay/calls {"))
            val opened = body(server.requests.first())
            assertEquals("s1", opened["sessionId"]!!.jsonPrimitive.content)
            assertEquals("openai", opened["provider"]!!.jsonPrimitive.content)
            assertEquals("pt-BR", opened["language"]!!.jsonPrimitive.content)
            assertEquals("120", opened["silenceSeconds"]!!.jsonPrimitive.content)
            assertTrue(server.requests[1].startsWith("GET /mexerica-voice/relay/calls/c1/socket"))
            assertEquals("Bearer token", server.headers[1]["authorization"])
            assertTrue(sound.started)

            // The microphone goes up as binary frames of 40 ms.
            sound.frame(ByteArray(1920) { 1 })
            waitFor("audio frame") { server.binaries.size == 1 }
            assertEquals(1920, server.binaries.single().size)

            server.sendText("""{"type":"ping","n":1}""")
            waitFor("pong") { """{"type":"pong","n":1}""" in server.texts }

            // Voice comes as `audio {seq}` and the binary after it; what was heard goes back as `played`.
            server.sendText("""{"type":"audio","seq":1}""")
            server.sendBinary(byteArrayOf(5, 6, 7, 8))
            waitFor("voice played") { sound.played.size == 1 }
            assertEquals(1, sound.played.single().first)
            assertArrayEquals(byteArrayOf(5, 6, 7, 8), sound.played.single().second)
            sound.heard = 1
            waitFor("played 1") { """{"type":"played","seq":1,"ms":0}""" in server.texts }

            // A flush drops what was not heard and tells the server nothing more of it will play.
            server.sendText("""{"type":"audio","seq":2}""")
            server.sendText("""{"type":"flush","seq":2}""")
            server.sendBinary(byteArrayOf(9, 9))
            waitFor("flush") { sound.flushes == 1 && """{"type":"played","seq":2,"ms":0}""" in server.texts }

            // Unknown messages and stray audio are ignored; the call goes on.
            server.sendText("""{"type":"something_new","x":1}""")
            server.sendText("not json")
            server.sendBinary(byteArrayOf(1, 2))
            server.sendText("""{"type":"notice","code":"future_code"}""")
            waitFor("notice") { call.notice == "future_code" }
            assertEquals(LiveCall.Phase.Live, call.phase)
            assertEquals(1, sound.played.size)

            call.toggleMute()
            waitFor("mute") { """{"type":"mute","on":true}""" in server.texts }
            sound.frame(ByteArray(1920))
            server.sendText("""{"type":"ending","reason":"silence","inSeconds":10}""")
            waitFor("warning") { call.warning == LiveCall.Warning("silence", 10) }
            assertEquals(1, server.binaries.size)
            server.sendText("""{"type":"ending_cancelled","reason":"silence"}""")
            waitFor("warning gone") { call.warning == null }
            server.sendText("""{"type":"card","id":"card-1","canAllowByVoice":true}""")
            waitFor("card") { call.card == RelayMessage.Card("card-1", true) }

            server.sendText("""{"type":"ended","reason":"silence"}""")
            waitFor("ended") { call.phase == LiveCall.Phase.Ended }
            assertEquals("silence", call.endReason)
            assertNull(call.problem)
            assertTrue(sound.stopped)
            // The app never sends anything outside the protocol's controls.
            val allowed = setOf("pong", "played", "mute", "hangup")
            server.texts.forEach { text -> assertTrue(text, Json.parseToJsonElement(text).jsonObject["type"]!!.jsonPrimitive.content in allowed) }
        }
    }

    @Test fun aPaceCountsOnlyOnceTheVoiceTookIt() {
        FakeRelayServer({ _, _, _ -> 200 to ticket }) { sendText(ready.dropLast(1) + ""","pace":"normal"}""") }.use { server ->
            val call = call(server, FakeSound())
            val kept = CopyOnWriteArrayList<String>()
            call.start(request)
            waitFor("live") { call.phase == LiveCall.Phase.Live }
            assertEquals(LiveCall.Pace("normal"), call.pace)

            runBlocking(dispatcher) { call.setPace("slow", kept::add) }
            waitFor("asked") { """{"type":"pace","value":"slow"}""" in server.texts }
            assertEquals(LiveCall.Pace("normal", asked = "slow"), call.pace)
            // One at a time: another tap meanwhile asks nothing.
            runBlocking(dispatcher) { call.setPace("fast", kept::add) }
            server.sendText("""{"type":"pace","value":"slow","applied":true}""")
            waitFor("slow") { call.pace == LiveCall.Pace("slow") }
            assertEquals(listOf("slow"), kept.toList())

            runBlocking(dispatcher) { call.setPace("fast", kept::add) }
            server.sendText("""{"type":"pace","value":"fast","applied":false}""")
            waitFor("refused") { call.pace == LiveCall.Pace("slow", refused = true) }
            assertEquals(LiveCall.Phase.Live, call.phase)
            assertEquals(listOf("slow"), kept.toList())
            assertEquals(2, server.texts.count { it.contains("\"pace\"") })
            call.hangUp()
        }
    }

    @Test fun aServerThatDoesNotOfferThePaceIsNeverAskedForIt() {
        FakeRelayServer({ _, _, _ -> 200 to ticket }) { sendText(ready) }.use { server ->
            val call = call(server, FakeSound())
            call.start(request)
            waitFor("live") { call.phase == LiveCall.Phase.Live }
            runBlocking(dispatcher) { call.setPace("slow") }
            assertNull(call.pace)
            call.toggleMute()
            waitFor("mute") { """{"type":"mute","on":true}""" in server.texts }
            assertFalse(server.texts.any { it.contains("\"pace\"") })
            call.hangUp()
        }
    }

    @Test fun hangingUpTellsTheServer() {
        val sound = FakeSound()
        FakeRelayServer({ _, _, _ -> 200 to ticket }) { sendText(ready) }.use { server ->
            val call = call(server, sound)
            call.start(request)
            waitFor("live") { call.phase == LiveCall.Phase.Live }
            call.hangUp()
            waitFor("hangup") { """{"type":"hangup"}""" in server.texts }
            assertEquals(LiveCall.Phase.Ended, call.phase)
            assertEquals("hangup", call.endReason)
            assertTrue(sound.stopped)
        }
    }

    @Test fun hangingUpWhileThePlaceIsAskedForGivesItBack() {
        val asked = CountDownLatch(1)
        val answer = CountDownLatch(1)
        val sound = FakeSound()
        FakeRelayServer({ _, _, _ -> asked.countDown(); answer.await(5, TimeUnit.SECONDS); 200 to ticket }) { closeSocket() }.use { server ->
            val call = call(server, sound)
            call.start(request)
            assertTrue(asked.await(5, TimeUnit.SECONDS))
            runBlocking(dispatcher) { call.hangUp() }
            answer.countDown()
            waitFor("place given back") { """{"type":"hangup"}""" in server.texts }
            assertTrue(server.requests[1].startsWith("GET /mexerica-voice/relay/calls/c1/socket"))
            assertEquals(LiveCall.Phase.Ended, call.phase)
            assertNull(call.problem)
            assertFalse(sound.started)
        }
    }

    @Test fun theNextCallAsksOnlyAfterTheAbandonedPlaceIsGivenBack() {
        val asked = CountDownLatch(1)
        val answer = CountDownLatch(1)
        FakeRelayServer({ _, _, _ -> asked.countDown(); answer.await(5, TimeUnit.SECONDS); 200 to ticket }) { closeSocket() }.use { server ->
            val abandoned = call(server, FakeSound())
            abandoned.start(request)
            assertTrue(asked.await(5, TimeUnit.SECONDS))
            runBlocking(dispatcher) { abandoned.hangUp() }
            val next = call(server, FakeSound())
            next.start(request)
            Thread.sleep(200)
            assertEquals(1, server.requests.size)
            answer.countDown()
            waitFor("second request") { server.requests.count { it.startsWith("POST ") } == 2 }
            assertEquals(listOf("POST", "GET", "POST"), server.requests.take(3).map { it.substringBefore(' ') })
            runBlocking(dispatcher) { next.hangUp() }
        }
    }

    @Test fun aServerThatNeverGetsReadyEndsTheCallWithANotice() {
        val sound = FakeSound()
        FakeRelayServer({ _, _, _ -> 200 to ticket }) { sendText("""{"type":"phase","name":"connecting"}""") }.use { server ->
            val call = call(server, sound, readyMs = 300)
            call.start(request)
            waitFor("ended") { call.phase == LiveCall.Phase.Ended }
            assertEquals(LiveCallProblem.NoAnswer, call.problem)
            assertFalse(sound.started)
        }
    }

    @Test fun soundThatCannotOpenEndsTheCallWithANotice() {
        val sound = FakeSound(opens = false)
        FakeRelayServer({ _, _, _ -> 200 to ticket }) { sendText(ready) }.use { server ->
            val call = call(server, sound)
            call.start(request)
            waitFor("ended") { call.phase == LiveCall.Phase.Ended }
            assertEquals(LiveCallProblem.AudioFailed, call.problem)
            waitFor("hangup") { """{"type":"hangup"}""" in server.texts }
        }
    }

    @Test fun aDroppedLineIsTold() {
        FakeRelayServer({ _, _, _ -> 200 to ticket }) { sendText(ready); Thread.sleep(300); closeSocket() }.use { server ->
            val call = call(server, FakeSound())
            call.start(request)
            waitFor("ended") { call.phase == LiveCall.Phase.Ended }
            assertEquals(LiveCallProblem.ConnectionLost, call.problem)
        }
    }

    @Test fun aModelTheAccountLostFallsBackToTheServerDefault() {
        var first = true
        FakeRelayServer({ _, _, _ ->
            if (first) { first = false; 422 to """{"error":{"code":"voice_model_unavailable"}}""" } else 200 to ticket
        }) { sendText(ready) }.use { server ->
            val call = call(server, FakeSound())
            call.start(request)
            waitFor("live") { call.phase == LiveCall.Phase.Live }
            assertEquals("gpt-live", body(server.requests[0])["model"]!!.jsonPrimitive.content)
            assertNull(body(server.requests[1])["model"])
            assertNull(body(server.requests[1])["voice"])
            call.hangUp()
        }
    }

    @Test fun aGeminiCallWithoutTheTermsAsksForThemAndTheAcceptanceSendsTheVersionRead() {
        val puts = CopyOnWriteArrayList<String>()
        val current = AtomicInteger(1)
        FakeRelayServer({ method, path, body ->
            when {
                path.endsWith("/relay/calls") -> 409 to """{"error":{"code":"voice_gemini_terms_required"}}"""
                method == "PUT" -> {
                    puts += body
                    if (body != """{"version":${current.get()}}""") 409 to """{"error":{"code":"voice_gemini_terms_changed"}}"""
                    else 200 to """{"version":${current.get()},"accepted":true}"""
                }
                else -> 200 to """{"version":${current.get()},"accepted":false}"""
            }
        }).use { server ->
            val sound = FakeSound()
            val call = call(server, sound)
            call.start(request.copy(provider = "google"))
            waitFor("ended") { call.phase == LiveCall.Phase.Ended }
            // Terms not accepted: the acceptance shows and no call is opened.
            assertEquals(LiveCallProblem.GeminiTerms, call.problem)
            assertFalse(server.requests.any { it.startsWith("POST /mexerica-voice/relay/calls") })
            assertFalse(sound.started)
            assertEquals(LiveCallProblem.GeminiTerms, LiveCallProblem.of("voice_gemini_terms_changed"))

            val api = VoiceApi("token", OkHttpClient(), server.origin)
            assertTrue(runBlocking { GeminiTerms.accept(api, 1) }.accepted)
            // A version that changed meanwhile is never taken as accepted: the newer one is read again.
            current.set(2)
            val changed = runBlocking { GeminiTerms.accept(api, 1) }
            assertEquals(2, changed.version)
            assertFalse(changed.accepted)
            // A version whose text this app does not show is never accepted from here.
            assertFalse(runBlocking { GeminiTerms.accept(api, changed.version) }.accepted)
            assertEquals(listOf("""{"version":1}""", """{"version":1}"""), puts.toList())
            assertTrue(server.requests.any { it.startsWith("GET /mexerica-voice/relay/gemini-terms") })
        }
    }

    @Test fun aGeminiCallWithTheTermsAcceptedConnects() {
        val sound = FakeSound()
        FakeRelayServer({ method, path, _ ->
            if (method == "GET" && path.endsWith("/relay/gemini-terms")) 200 to """{"version":1,"accepted":true}""" else 200 to ticket
        }) { sendText(ready) }.use { server ->
            val call = call(server, sound)
            call.start(request.copy(provider = "google"))
            waitFor("live") { call.phase == LiveCall.Phase.Live }
            assertTrue(server.requests[0].startsWith("GET /mexerica-voice/relay/gemini-terms"))
            assertTrue(server.requests[1].startsWith("POST /mexerica-voice/relay/calls"))
            assertTrue(sound.started)
            call.hangUp()
        }
    }

    @Test fun aGeminiCallWhoseTermsCannotBeConfirmedNeverOpens() {
        val answers = listOf(
            500 to """{"error":{"code":"internal"}}""" to null,
            200 to """{"version":1}""" to null,
            200 to "not json" to null,
            200 to """{"version":2,"accepted":true}""" to LiveCallProblem.UpdateApp,
        )
        for ((answer, expected) in answers) {
            val sound = FakeSound()
            FakeRelayServer({ method, path, _ ->
                if (method == "GET" && path.endsWith("/relay/gemini-terms")) answer else 200 to ticket
            }) { sendText(ready) }.use { server ->
                val call = call(server, sound)
                call.start(request.copy(provider = "google"))
                waitFor("ended") { call.phase == LiveCall.Phase.Ended }
                assertTrue("$answer", call.problem != null)
                expected?.let { assertEquals(it, call.problem) }
                assertFalse("$answer", server.requests.any { it.startsWith("POST ") })
                assertFalse("$answer", sound.started)
            }
        }
        // No server at all: the lookup fails and nothing opens.
        val sound = FakeSound()
        val api = VoiceApi("token", OkHttpClient(), "http://127.0.0.1:1")
        val call = LiveCall(api, { sound }, dispatcher, 5_000)
        call.start(request.copy(provider = "google"))
        waitFor("ended") { call.phase == LiveCall.Phase.Ended }
        assertTrue(call.problem != null)
        assertFalse(sound.started)
    }

    @Test fun geminiIsOfferedOnlyWhereTheServerAsksForItsTermsInAKnownVersion() {
        val keys = listOf(VoiceKey("openai", "abcd", true), VoiceKey("google", "abcd", true))
        val relay = VoiceCapabilities.Relay(listOf("google", "openai"), 900, listOf(60), null)
        val offer = VoiceCapabilities(emptyList(), listOf("openai", "google"), emptyList(), emptyList(), emptyList(), 1800, 60, relay = relay)
        // An older server that does not ask for the terms never gets the voice, even with Gemini saved.
        assertEquals(listOf("openai"), LiveCallChoice.usable(offer, keys))
        assertEquals("openai", LiveCallChoice.provider("google", LiveCallChoice.usable(offer, keys)))
        assertEquals(emptyList<String>(), LiveCallChoice.usable(offer, keys.drop(1)))
        val asks = offer.copy(relay = relay.copy(geminiTerms = 1))
        assertEquals(listOf("google", "openai"), LiveCallChoice.usable(asks, keys))
        assertEquals("google", LiveCallChoice.provider("google", LiveCallChoice.usable(asks, keys)))
        assertNull(LiveCallChoice.refusal("google", asks.relay!!))
        // Terms in a version this app cannot show ask for an update instead of a call.
        assertEquals(LiveCallProblem.UpdateApp, LiveCallChoice.refusal("google", relay.copy(geminiTerms = 2)))
        assertNull(LiveCallChoice.refusal("openai", relay.copy(geminiTerms = 2)))
    }

    @Test fun playedIsNeverSentMoreThanTenTimesASecond() {
        val sound = FakeSound()
        FakeRelayServer({ _, _, _ -> 200 to ticket }) { sendText(ready) }.use { server ->
            val call = call(server, sound)
            call.start(request)
            waitFor("live") { call.phase == LiveCall.Phase.Live }
            val started = System.nanoTime()
            for (seq in 1..40) server.sendText("""{"type":"flush","seq":$seq}""")
            sound.heard = 60
            waitFor("last played") { """{"type":"played","seq":60,"ms":0}""" in server.texts }
            val elapsedMs = (System.nanoTime() - started) / 1_000_000
            val seqs = server.texts.filter { it.contains("\"played\"") }
                .map { Json.parseToJsonElement(it).jsonObject["seq"]!!.jsonPrimitive.content.toInt() }
            assertEquals(seqs.sorted().distinct(), seqs)
            assertTrue("$seqs in $elapsedMs ms", seqs.size <= elapsedMs / LiveCall.PLAYED_GAP_MS + 1)
            assertTrue("$seqs", seqs.size < 40)
            call.hangUp()
        }
    }

    @Test fun withoutRelayInTheOfferThereIsNoCallButton() {
        val keys = listOf(VoiceKey("openai", "abcd", true), VoiceKey("google", "abcd", true))
        val base = """"version":1,"call":[],"keys":["openai","google"],"realtime":[],"tts":[],"stt":[],"limits":{"maxCallSeconds":1800,"silenceSeconds":60}"""
        val old = VoiceCapabilities.parse("""{"voice":{$base}}""")!!
        assertNull(old.relay)
        assertEquals(emptyList<String>(), LiveCallChoice.usable(old, keys))
        val relay = """"relay":{"protocol":1,"providers":["openai","google","xai"],"audio":["pcm16-24k"],"maxCallSeconds":900,"silenceChoices":[30,60,120,300],"geminiTerms":1,"later":true}"""
        val offer = VoiceCapabilities.parse("""{"voice":{$base,$relay}}""")!!
        assertEquals(listOf("openai", "google"), LiveCallChoice.usable(offer, keys))
        assertEquals(listOf("openai"), LiveCallChoice.usable(offer, keys.take(1)))
        assertEquals(listOf(30, 60, 120, 300), offer.relay!!.silenceChoices)
        assertEquals(1, offer.relay!!.geminiTerms)
        assertEquals(120, LiveCallChoice.silence("120", offer.relay!!))
        assertNull(LiveCallChoice.silence("90", offer.relay!!))
        // A protocol or audio this app does not speak is no offer, and plain HTTP shows nothing.
        val v2 = relay.replace("\"protocol\":1", "\"protocol\":2")
        assertNull(VoiceCapabilities.parse("""{"voice":{$base,$v2}}""")!!.relay)
        val g711 = relay.replace("pcm16-24k", "g711")
        assertNull(VoiceCapabilities.parse("""{"voice":{$base,$g711}}""")!!.relay)
        assertNull(offer.forOrigin("http://example.invalid").relay)
    }

    @Test fun serverMessagesParseAndUnknownOnesAreNull() {
        assertEquals(RelayMessage.Ready(1, "pcm16-24k", 900, 60), RelayMessage.parse(ready))
        assertEquals(RelayMessage.Ended("limit"), RelayMessage.parse("""{"type":"ended","reason":"limit"}"""))
        assertEquals(RelayMessage.EndingCancelled, RelayMessage.parse("""{"type":"ending_cancelled","reason":"silence"}"""))
        assertEquals(RelayMessage.Ready(1, "pcm16-24k", 900, 60, "slow"), RelayMessage.parse(ready.dropLast(1) + ""","pace":"slow"}"""))
        assertEquals(RelayMessage.Ready(1, "pcm16-24k", 900, 60), RelayMessage.parse(ready.dropLast(1) + ""","pace":"warp"}"""))
        assertEquals(RelayMessage.Pace("fast", false), RelayMessage.parse("""{"type":"pace","value":"fast"}"""))
        assertNull(RelayMessage.parse("""{"type":"pace","value":"warp","applied":true}"""))
        assertNull(RelayMessage.parse("""{"type":"later"}"""))
        assertNull(RelayMessage.parse("""{"type":"audio","seq":"1"}"""))
        assertNull(RelayMessage.parse("[1]"))
    }
}
