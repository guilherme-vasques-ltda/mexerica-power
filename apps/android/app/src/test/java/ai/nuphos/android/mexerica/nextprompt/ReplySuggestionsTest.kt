package ai.nuphos.android.mexerica.nextprompt

import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.data.NuphosApi
import ai.nuphos.android.model.ChannelPost
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertIsOff
import androidx.compose.ui.test.assertIsOn
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.time.Instant

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36], application = android.app.Application::class)
class ReplySuggestionsTest {
    @get:Rule val compose = createComposeRule()
    private val now = Instant.parse("2026-12-23T12:00:00Z")

    private fun post(id: String, agent: Boolean = true, at: Instant? = now, record: Boolean = false, sending: Boolean = false) =
        ChannelPost(id, if (agent) "bot" else "ana", agent, "Nome", text = "Oi", sentAt = at, isRecord = record, sending = sending)

    private class Server(var on: Boolean = true, var ai: String = "ready") {
        val asked = mutableListOf<String?>()
        val api = ReplySuggestionsApi { method, _, body ->
            when (method) {
                "GET" -> """{"version":1,"enabled":$on,"ai":"$ai"}"""
                "PUT" -> { on = body!!["enabled"]!!.boolValue!!; """{"version":1,"enabled":$on}""" }
                else -> {
                    val id = body!!["messageId"]?.stringValue
                    asked += id
                    """{"version":1,"messageId":"$id","suggestions":["Qual o prazo?","Prefiro a azul"]}"""
                }
            }
        }
    }

    @Test fun onlyARecentBotMessageThatIsTheLastThingSaidCanBeAnswered() {
        assertEquals("m2", ReplySuggestions.answerable(listOf(post("m1", agent = false), post("m2")), now))
        for (last in listOf(post("m", agent = false), post("m", record = true), post("m", sending = true), post("m", at = null),
            post("m", at = now.minusSeconds(25 * 3600))))
            assertNull(ReplySuggestions.answerable(listOf(post("m0"), last), now))
        assertNull(ReplySuggestions.answerable(emptyList(), now))
    }

    @Test fun anOlderServerOrAnUnknownAnswerHasNoSwitch() = runBlocking {
        assertNull(ReplySuggestionsApi { _, _, _ -> throw NuphosApi.Failure.Http(404, null) }.read("team"))
        for (raw in listOf("{}", """{"version":2,"enabled":true,"ai":"ready"}""", """{"version":1,"enabled":true,"ai":"other"}"""))
            assertNull(ReplySuggestionsApi { _, _, _ -> raw }.read("team"))
        var seen: List<Any?>? = null
        val api = ReplySuggestionsApi { method, query, body -> seen = listOf(method, query, body); """{"version":1,"enabled":true,"ai":"missing"}""" }
        assertEquals(ReplySwitch(true, ReplyAi.Missing), api.read("team"))
        assertEquals(listOf("GET", listOf("teamId" to "team"), null), seen)
    }

    @Test fun suggestionsBelongToTheMessageAskedAboutAndAreAtMostThree() = runBlocking {
        val reply = { id: String -> """{"version":1,"messageId":"$id","suggestions":["a"," ","b","c","d"]}""" }
        assertEquals(listOf("a", "b", "c"), ReplySuggestionsApi { _, _, _ -> reply("m1") }.suggest("chat", "m1"))
        assertEquals(emptyList<String>(), ReplySuggestionsApi { _, _, _ -> reply("m0") }.suggest("chat", "m1"))
    }

    @Test fun asksOnceForTheSettledMessageAndNeverWhileSomethingElseWaits() {
        val server = Server()
        var posts by mutableStateOf(listOf(post("m1", at = Instant.now())))
        var free by mutableStateOf(true)
        var working by mutableStateOf(false)
        var offer: ReplyOffer? = null
        // The clock moves only by hand, or the first message would settle before the second one arrives.
        compose.mainClock.autoAdvance = false
        compose.setContent { offer = rememberReplyOffer("ana-1", "team", "chat", posts, free, working, server.api) }
        val shown = { change: () -> Unit ->
            compose.runOnIdle(change)
            // The write reaches the composition first, then the frames redraw it.
            compose.waitForIdle()
            repeat(3) { compose.mainClock.advanceTimeByFrame() }
            compose.waitForIdle()
        }
        // The Bot is still closing its turn: its message is asked about at once and shown once it is done.
        shown { working = true; posts = posts + post("m2", at = Instant.now()) }
        compose.runOnIdle { assertEquals(listOf<String?>("m2"), server.asked); assertNull(offer) }
        shown { working = false }
        compose.runOnIdle {
            assertEquals(listOf<String?>("m2"), server.asked)
            assertEquals(ReplyOffer("m2", listOf("Qual o prazo?", "Prefiro a azul")), offer)
        }
        shown { free = false }
        shown { assertNull(offer); free = true }
        compose.mainClock.advanceTimeBy(2_000)
        shown { assertEquals("m2", offer?.messageId); posts = posts + post("mine", agent = false, at = Instant.now()) }
        compose.runOnIdle { assertNull(offer); assertEquals(1, server.asked.size) }
    }

    @Test fun offOrWithoutAnAiNothingIsAsked() {
        for ((index, server) in listOf(Server(on = false), Server(ai = "missing"), Server(ai = "unsupported")).withIndex()) {
            runBlocking { ReplySuggestions.load("off-$index", "team", server.api) }
        }
        val servers = listOf(Server(on = false), Server(ai = "missing"), Server(ai = "unsupported"))
        compose.setContent {
            servers.forEachIndexed { index, server ->
                assertNull(rememberReplyOffer("off-$index", "team", "chat", listOf(post("m", at = Instant.now())), true, false, server.api))
            }
        }
        compose.mainClock.advanceTimeBy(5_000)
        compose.runOnIdle { servers.forEach { assertTrue(it.asked.isEmpty()) } }
    }

    @Test fun choosingOnlyFillsAndTurningOffWaitsForTheServer() {
        val used = mutableListOf<String>()
        var dismissed = 0
        var saved: Boolean? = null
        compose.setContent { MaterialTheme { ReplyControls(ReplyOffer("m", listOf("Qual o prazo?", "Prefiro a azul")),
            onUse = { used += it; true }, onDismiss = { dismissed++ }, setEnabled = { saved = it; false }) } }
        compose.onNodeWithText("These suggestions use your own AI.").assertExists()
        compose.onNodeWithTag("reply-option-1").performClick()
        compose.runOnIdle { assertEquals(listOf("Prefiro a azul"), used) }
        compose.onNodeWithTag("reply-dismiss").performClick()
        compose.runOnIdle { assertEquals(1, dismissed) }
        compose.onNodeWithTag("reply-options").performClick()
        compose.onNodeWithTag("reply-turn-off").performClick()
        compose.runOnIdle { assertEquals(false, saved) }
        compose.onNodeWithTag("reply-error").assertExists()
    }

    @Test fun theSettingSaysWhatIsMissingAndFollowsTheServer() {
        val server = Server(ai = "missing")
        runBlocking { ReplySuggestions.load("ana-2", "team", server.api) }
        compose.setContent { MaterialTheme {
            ReplySuggestionsRow(ReplySuggestions.of("ana-2")!!, shown = true) { ReplySuggestions.set("ana-2", it, server.api) }
        } }
        compose.onNodeWithTag("reply-setting-note").assertExists()
        compose.onNodeWithTag("mexerica-replies-setting").assertIsOn().performClick()
        compose.onNodeWithTag("mexerica-replies-setting").assertIsOff()
        compose.runOnIdle { assertFalse(server.on) }
    }
}
