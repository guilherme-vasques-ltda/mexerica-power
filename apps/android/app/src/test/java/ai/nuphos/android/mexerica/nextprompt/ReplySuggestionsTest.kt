package ai.nuphos.android.mexerica.nextprompt

import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.data.NuphosApi
import ai.nuphos.android.model.ChannelPost
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.input.InputTransformation
import androidx.compose.foundation.text.input.TextFieldState
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.assertIsOff
import androidx.compose.ui.test.assertIsOn
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.text.TextRange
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

    @Test fun settingsStayInTheirTeamAndAreSavedOnlyAfterConfirmation() = runBlocking {
        val me = "prefs-user"
        val selected = ReplySelection("work", "quick")
        val prefs = ReplyPreferences(selected, "Frases curtas", true)
        val model = """{"runtimeId":"work","model":"quick","label":"Office · Quick"}"""
        val initial = """{"version":1,"enabled":true,"ai":"ready","preferences":{"selection":null,"prompt":"","personalize":false},"models":[$model],"revision":"a"}"""
        val first = ReplySuggestionsApi { _, _, _ -> initial }
        ReplySuggestions.load(me, "one", first)
        ReplySuggestions.load(me, "two", first)
        assertEquals(ReplyModel(selected, "Office · Quick"), ReplySuggestions.of(me, "one")!!.models.single())
        assertFalse(ReplySuggestions.configure(me, "one", prefs, first))
        assertEquals("a", ReplySuggestions.of(me, "one")!!.revision)
        val changed = ReplySuggestionsApi { method, query, body ->
            assertEquals("PUT", method)
            assertTrue(query.isEmpty())
            assertEquals("one", body!!["teamId"]?.stringValue)
            val sent = body["preferences"]!!
            assertEquals("work", sent["selection"]?.get("runtimeId")?.stringValue)
            assertEquals("quick", sent["selection"]?.get("model")?.stringValue)
            assertEquals(prefs.prompt, sent["prompt"]?.stringValue)
            assertEquals(true, sent["personalize"]?.boolValue)
            """{"version":1,"enabled":true,"ai":"ready","preferences":${sent.compact},"models":[$model],"revision":"b"}"""
        }
        assertTrue(ReplySuggestions.configure(me, "one", prefs, changed))
        assertEquals(prefs, ReplySuggestions.of(me, "one")!!.preferences)
        assertEquals("b", ReplySuggestions.of(me, "one")!!.revision)
        assertEquals("a", ReplySuggestions.of(me, "two")!!.revision)
        assertNull(ReplySuggestions.of("other", "one"))
        val reset = ReplySuggestionsApi { _, _, body ->
            assertEquals(JsonValue.Null, body!!["preferences"]?.get("selection"))
            initial
        }
        assertTrue(ReplySuggestions.configure(me, "one", ReplyPreferences(null, "", false), reset))
        assertNull(ReplySuggestions.of(me, "one")!!.preferences!!.selection)
    }

    @Test fun spaceOnlyFillsAnEmptyEditorWithTheStillVisibleSuggestion() {
        val offer = NextPromptOffer("chat", "m", "Qual o prazo?")
        var live: NextPromptOffer? = offer
        val state = TextFieldState()
        compose.setContent {
            BasicTextField(state, Modifier.testTag("editor"), inputTransformation = InputTransformation {
                acceptSpace(offer) { live }
            })
        }
        val editor = compose.onNodeWithTag("editor")
        editor.performTextInput(" ")
        compose.runOnIdle {
            assertEquals(offer.text, state.text.toString())
            assertEquals(TextRange(offer.text.length), state.selection)
        }
        editor.performTextInput(" ")
        compose.runOnIdle {
            assertEquals(offer.text + " ", state.text.toString())
            state.edit { replace(0, length, "") }
            live = offer.copy(id = "new")
        }
        editor.performTextInput(" ")
        compose.runOnIdle {
            assertEquals(" ", state.text.toString())
            state.edit { replace(0, length, "") }
            live = offer
        }
        editor.performTextInput(" oi")
        compose.runOnIdle { assertEquals(" oi", state.text.toString()) }
    }

    @Test fun modelInstructionsAndStyleAreSavedTogether() {
        val model = ReplyModel(ReplySelection("work", "quick"), "Office · Quick")
        val initial = ReplyPreferences(null, "", false)
        var saved by mutableStateOf(initial)
        compose.setContent { MaterialTheme {
            ReplyPreferencesEditor(saved, listOf(model)) { saved = it; true }
        } }
        compose.onNodeWithTag("reply-model").performClick()
        compose.onNodeWithText(model.label).performClick()
        compose.onNodeWithTag("reply-instructions").performTextInput("Frases curtas")
        compose.onNodeWithTag("reply-style").performClick()
        compose.runOnIdle { assertEquals(initial, saved) }
        compose.onNodeWithTag("reply-save").performClick()
        compose.runOnIdle { assertEquals(ReplyPreferences(model.selection, "Frases curtas", true), saved) }
    }

    @Test fun aNewRevisionDiscardsThePreviousReplyEvenWhenTheMessageDidNotChange() {
        val posts = listOf(post("m", at = Instant.now()))
        var received: ReplyOffer? = null
        var revision = "first"
        val api = ReplySuggestionsApi { method, _, _ ->
            if (method == "GET") """{"version":1,"enabled":true,"ai":"ready","revision":"$revision"}"""
            else """{"version":1,"messageId":"m","suggestions":["$revision"]}"""
        }
        compose.setContent {
            received = rememberReplyOffer("revisions", "team", "chat", posts, true, false, api)
        }
        compose.mainClock.advanceTimeBy(2_000)
        compose.runOnIdle {
            assertEquals(ReplyOffer("m", listOf("first"), "first"), received)
            revision = "second"
            runBlocking { ReplySuggestions.load("revisions", "team", api) }
        }
        compose.mainClock.advanceTimeBy(2_000)
        compose.runOnIdle { assertEquals(ReplyOffer("m", listOf("second"), "second"), received) }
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
        compose.onNodeWithTag("reply-option-0").performClick()
        compose.onNodeWithTag("reply-option-1").performClick()
        compose.runOnIdle { assertEquals(listOf("Qual o prazo?", "Prefiro a azul"), used) }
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
            ReplySuggestionsRow(ReplySuggestions.of("ana-2", "team")!!, shown = true) { ReplySuggestions.set("ana-2", it, server.api) }
        } }
        compose.onNodeWithTag("reply-setting-note").assertExists()
        compose.onNodeWithTag("mexerica-replies-setting").assertIsOn().performClick()
        compose.onNodeWithTag("mexerica-replies-setting").assertIsOff()
        compose.runOnIdle { assertFalse(server.on) }
    }
}
