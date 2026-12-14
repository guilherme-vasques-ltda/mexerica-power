package ai.nuphos.android.mexerica

import ai.nuphos.android.mexerica.voice.GeminiBot
import ai.nuphos.android.mexerica.voice.GeminiBotChoice
import ai.nuphos.android.mexerica.voice.LiveCallProblem
import ai.nuphos.android.mexerica.voice.VoiceApi
import ai.nuphos.android.mexerica.voice.VoiceCapabilities
import kotlinx.coroutines.runBlocking
import okhttp3.OkHttpClient
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class LiveCallGeminiBotTest {
    private val relay = VoiceCapabilities.Relay(listOf("google"), 900, listOf(60), geminiTerms = 1, geminiBot = 1)
    private val accepted = 200 to """{"version":1,"accepted":true}"""

    private fun api(server: FakeRelayServer) = VoiceApi("token", OkHttpClient(), server.origin)

    private fun step(relay: VoiceCapabilities.Relay, terms: Pair<Int, String>, bot: Pair<Int, String>): Pair<GeminiBot.Step, List<String>> =
        FakeRelayServer({ _, path, _ -> if (path.endsWith("/relay/gemini-bot")) bot else terms }).use { server ->
            runBlocking { GeminiBot.beforeCall(api(server), relay) } to server.requests.toList()
        }

    @Test fun theQuestionShowsOnlyWhileThePersonNeverAnsweredTheTextThisAppShows() {
        assertEquals(GeminiBot.Step.Ask, GeminiBot.step(GeminiBotChoice(1, decided = false, allowed = false)))
        assertEquals(GeminiBot.Step.Call, GeminiBot.step(GeminiBotChoice(1, decided = true, allowed = true)))
        assertEquals(GeminiBot.Step.Call, GeminiBot.step(GeminiBotChoice(1, decided = true, allowed = false)))
        // A choice this app cannot show, or none read, is never asked: the call only talks.
        assertEquals(GeminiBot.Step.Call, GeminiBot.step(GeminiBotChoice(2, decided = false, allowed = false)))
        assertEquals(GeminiBot.Step.Call, GeminiBot.step(null))
    }

    @Test fun anUndecidedChoiceAsksAfterTheTermsAndADecidedOneCallsAtOnce() {
        val (ask, asked) = step(relay, accepted, 200 to """{"version":1,"decided":false,"allowed":false}""")
        assertEquals(GeminiBot.Step.Ask, ask)
        assertEquals(listOf("GET /mexerica-voice/relay/gemini-bot", "GET /mexerica-voice/relay/gemini-terms"), asked)
        for (allowed in listOf(true, false)) {
            val (decided, read) = step(relay, accepted, 200 to """{"version":1,"decided":true,"allowed":$allowed}""")
            assertEquals(GeminiBot.Step.Call, decided)
            assertEquals(listOf("GET /mexerica-voice/relay/gemini-bot"), read)
        }
        // Terms still to accept, or unreadable: the call goes on to ask for them, and the question waits.
        for (terms in listOf(200 to """{"version":1,"accepted":false}""", 200 to """{"version":2,"accepted":true}""", 500 to "{}")) {
            assertEquals("$terms", GeminiBot.Step.Call, step(relay, terms, 200 to """{"version":1,"decided":false,"allowed":false}""").first)
        }
    }

    @Test fun anOlderServerOrAFailedReadNeverHoldsTheCallBack() {
        // No announcement, or one in another version: the route is not even asked.
        for (announced in listOf(null, 2)) {
            val (step, requests) = step(relay.copy(geminiBot = announced), accepted, 200 to """{"version":1,"decided":false,"allowed":false}""")
            assertEquals(GeminiBot.Step.Call, step)
            assertEquals(emptyList<String>(), requests)
        }
        val broken = listOf(
            404 to """{"error":{"code":"not_found"}}""",
            500 to """{"error":{"code":"internal"}}""",
            200 to "not json",
            200 to """{"version":1}""",
            200 to """{"version":2,"decided":false,"allowed":false}""",
        )
        for (answer in broken) assertEquals("$answer", GeminiBot.Step.Call, step(relay, accepted, answer).first)
        // No server at all.
        val gone = VoiceApi("token", OkHttpClient(), "http://127.0.0.1:1")
        assertEquals(GeminiBot.Step.Call, runBlocking { GeminiBot.beforeCall(gone, relay) })
    }

    @Test fun theAnswerIsReadStrictlyAndOnlyADecidedPlainTrueAllows() {
        assertEquals(GeminiBotChoice(1, true, true), GeminiBotChoice.parse("""{"version":1,"decided":true,"allowed":true,"later":1}"""))
        assertEquals(GeminiBotChoice(1, true, false), GeminiBotChoice.parse("""{"version":1,"decided":true,"allowed":false}"""))
        assertEquals(GeminiBotChoice(1, false, false), GeminiBotChoice.parse("""{"version":1,"decided":false,"allowed":false}"""))
        // Allowed without a decision, or as anything but a plain true, is a no.
        assertEquals(GeminiBotChoice(1, false, false), GeminiBotChoice.parse("""{"version":1,"decided":false,"allowed":true}"""))
        for (allowed in listOf("\"true\"", "1", "null", "{}")) {
            assertFalse(allowed, GeminiBotChoice.parse("""{"version":1,"decided":true,"allowed":$allowed}""")!!.allowed)
        }
        assertFalse(GeminiBotChoice.parse("""{"version":1,"decided":true}""")!!.allowed)
        val unreadable = listOf(
            "", "not json", "[]", "{}", """{"decided":true,"allowed":true}""", """{"version":0,"decided":true,"allowed":true}""",
            """{"version":"1","decided":true,"allowed":true}""", """{"version":1,"allowed":true}""",
            """{"version":1,"decided":"true","allowed":true}""", """{"version":1,"decided":1,"allowed":true}""",
        )
        for (body in unreadable) assertNull(body, GeminiBotChoice.parse(body))
    }

    @Test fun onlyTheVersionThisAppShowsAndAPlainYesOrNoAreSent() {
        var current = 1
        FakeRelayServer({ method, _, body ->
            when {
                method != "PUT" -> 200 to """{"version":$current,"decided":false,"allowed":false}"""
                !body.startsWith("""{"version":$current,""") -> 409 to """{"error":{"code":"voice_gemini_bot_changed"}}"""
                else -> 200 to """{"version":$current,"decided":true,"allowed":${body.endsWith("true}")}}"""
            }
        }).use { server ->
            val api = api(server)
            assertEquals(GeminiBotChoice(1, true, true), runBlocking { api.chooseGeminiBot(GeminiBot.VERSION, true) })
            assertEquals(GeminiBotChoice(1, true, false), runBlocking { api.chooseGeminiBot(GeminiBot.VERSION, false) })
            // A version whose text this app does not show is refused here and never reaches the server.
            for (version in listOf(0, 2)) {
                val refused = runCatching { runBlocking { api.chooseGeminiBot(version, true) } }.exceptionOrNull() as VoiceApi.Refused
                assertEquals(LiveCallProblem.UpdateApp, LiveCallProblem.of(refused))
            }
            // The choice changed on the server meanwhile: the answer is not kept as given.
            current = 2
            val changed = runCatching { runBlocking { api.chooseGeminiBot(GeminiBot.VERSION, true) } }.exceptionOrNull() as VoiceApi.Refused
            assertEquals("voice_gemini_bot_changed", changed.code)
            assertEquals(409, changed.status)
            assertEquals(
                listOf(
                    """PUT /mexerica-voice/relay/gemini-bot {"version":1,"allowed":true}""",
                    """PUT /mexerica-voice/relay/gemini-bot {"version":1,"allowed":false}""",
                    """PUT /mexerica-voice/relay/gemini-bot {"version":1,"allowed":true}""",
                ),
                server.requests.toList(),
            )
        }
    }

    @Test fun theOfferCarriesTheChoiceVersionOnlyWhereTheServerAnnouncesIt() {
        val base = """"version":1,"call":[],"keys":["google"],"realtime":[],"tts":[],"stt":[],"limits":{"maxCallSeconds":1800,"silenceSeconds":60}"""
        fun relay(extra: String) = VoiceCapabilities.parse(
            """{"voice":{$base,"relay":{"protocol":1,"providers":["google"],"audio":["pcm16-24k"],"maxCallSeconds":900,"silenceChoices":[60],"geminiTerms":1$extra}}}""",
        )!!.relay!!
        assertEquals(1, relay(""","geminiBot":1""").geminiBot)
        assertTrue(GeminiBot.known(relay(""","geminiBot":1""").geminiBot))
        // An older server, or a version this app cannot show: no question and no card, the call stays as it was.
        assertNull(relay("").geminiBot)
        assertEquals(1, relay("").geminiTerms)
        for (other in listOf("0", "\"1\"", "true", "null")) assertNull(other, relay(""","geminiBot":$other""").geminiBot)
        assertFalse(GeminiBot.known(relay(""","geminiBot":2""").geminiBot))
    }
}
