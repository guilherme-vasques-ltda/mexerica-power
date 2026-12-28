package ai.nuphos.android.mexerica.nextprompt

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.data.NuphosApi
import ai.nuphos.android.data.TokenStore
import ai.nuphos.android.model.ChannelPost
import ai.nuphos.android.session.AuthSession
import ai.nuphos.android.ui.LocalAuthSession
import android.app.Application
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.input.InputTransformation
import androidx.compose.foundation.text.input.TextFieldState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.assertHeightIsAtLeast
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertIsOff
import androidx.compose.ui.test.assertIsOn
import androidx.compose.ui.test.assertWidthIsAtLeast
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTextReplacement
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.unit.dp
import androidx.test.core.app.ApplicationProvider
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
        assertNull(ReplySuggestionsApi { _, _, _ -> throw AgentChatApi.conflict(404, "{}") }.read("team"))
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
        assertEquals(ReplySaveResult.Failed, ReplySuggestions.configure(me, "one", prefs, first))
        assertEquals("a", ReplySuggestions.of(me, "one")!!.revision)
        val changed = ReplySuggestionsApi { method, query, body ->
            assertEquals("PUT", method)
            assertTrue(query.isEmpty())
            assertEquals("one", body!!["teamId"]?.stringValue)
            val sent = body["preferences"]!!
            assertNull(sent["decision"])
            assertEquals("work", sent["selection"]?.get("runtimeId")?.stringValue)
            assertEquals("quick", sent["selection"]?.get("model")?.stringValue)
            assertEquals(prefs.prompt, sent["prompt"]?.stringValue)
            assertEquals(true, sent["personalize"]?.boolValue)
            """{"version":1,"enabled":true,"ai":"ready","preferences":${sent.compact},"models":[$model],"revision":"b"}"""
        }
        assertEquals(ReplySaveResult.Saved, ReplySuggestions.configure(me, "one", prefs, changed))
        assertEquals(prefs, ReplySuggestions.of(me, "one")!!.preferences)
        assertEquals("b", ReplySuggestions.of(me, "one")!!.revision)
        assertEquals("a", ReplySuggestions.of(me, "two")!!.revision)
        assertNull(ReplySuggestions.of("other", "one"))
        val reset = ReplySuggestionsApi { _, _, body ->
            assertEquals(JsonValue.Null, body!!["preferences"]?.get("selection"))
            initial
        }
        assertEquals(ReplySaveResult.Saved, ReplySuggestions.configure(me, "one", ReplyPreferences(null, "", false), reset))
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
        editor.performTextInput("  ")
        compose.runOnIdle {
            assertEquals("  ", state.text.toString())
            state.edit { replace(0, length, "") }
            live = null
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

    @Test fun decisionPayloadAndClassifierCatalogRoundTripWithoutChangingTheWriter() = runBlocking {
        val model = """{"runtimeId":"key","model":"small","label":"Fast"}"""
        val raw = """{"version":1,"enabled":true,"ai":"ready","models":[],"decisionModels":[$model],
            "preferences":{"selection":null,"prompt":"","personalize":true,"decision":{"mode":"off"}}}"""
        val read = ReplySuggestionsApi { _, _, _ -> raw }.read("team")!!
        val pick = ReplySelection("key", "small")
        assertTrue(read.models.isEmpty())
        assertEquals(listOf(ReplyModel(pick, "Fast")), read.decisionModels)
        val defaults = ReplyPreferences(null, "", true, ReplyDecision.Off)
        assertEquals(defaults, read.preferences)
        for ((choice, encoded) in listOf(
            ReplyDecision.Off to """{"mode":"off"}""", ReplyDecision.Chat to """{"mode":"chat"}""",
            ReplyDecision.Model(pick) to """{"mode":"model","runtimeId":"key","model":"small"}""",
        )) {
            val api = ReplySuggestionsApi { _, _, body ->
                val sent = body!!["preferences"]!!
                assertEquals(JsonValue.parse(encoded), sent["decision"])
                assertEquals(JsonValue.Null, sent["selection"])
                """{"version":1,"enabled":true,"ai":"ready","preferences":${sent.compact}}"""
            }
            val next = defaults.copy(decision = choice)
            assertEquals(next, api.savePreferences("team", next).preferences)
        }
        for (mode in listOf("unknown", "model")) {
            assertNull(ReplySuggestionsApi { _, _, _ -> raw.replace("off", mode) }.read("team"))
        }
    }

    @Test fun explicitPicksNeedConsentAndPreserveTheOtherModelAndDraft() {
        val writer = ReplyModel(ReplySelection("work", "quick"), "Office · Quick")
        val judge = ReplyModel(ReplySelection("work", "judge"), "Office · Decide")
        val initial = ReplyPreferences(null, "", false, ReplyDecision.Off)
        var saved by mutableStateOf(initial)
        compose.setContent { MaterialTheme {
            Column(Modifier.verticalScroll(rememberScrollState())) {
                ReplyPreferencesEditor(saved, listOf(writer), listOf(writer, judge)) { saved = it; ReplySaveResult.Saved }
            }
        } }
        compose.onNodeWithTag("reply-instructions").performScrollTo().performTextInput("Draft")
        val text = compose.onNodeWithTag("reply-model")
        val decision = compose.onNodeWithTag("reply-decision")
        text.performScrollTo().assertHeightIsAtLeast(48.dp).performClick()
        compose.onNodeWithText(judge.label).assertDoesNotExist()
        compose.onNodeWithText(writer.label).performClick()
        compose.runOnIdle { assertEquals(initial, saved) }
        compose.onNodeWithTag("reply-cancel-model").performClick()
        compose.runOnIdle { assertEquals(initial, saved) }
        decision.performScrollTo().assertHeightIsAtLeast(48.dp).performClick()
        compose.onNodeWithText(writer.label).assertExists()
        compose.onNodeWithText(judge.label).performClick()
        compose.runOnIdle { assertEquals(initial, saved) }
        compose.onNodeWithTag("reply-confirm-model").performClick()
        val decided = initial.copy(decision = ReplyDecision.Model(judge.selection))
        compose.runOnIdle { assertEquals(decided, saved) }
        text.performScrollTo().performClick()
        compose.onNodeWithText(writer.label).performClick()
        compose.onNodeWithTag("reply-confirm-model").performClick()
        compose.runOnIdle { assertEquals(decided.copy(selection = writer.selection), saved) }
        text.performScrollTo().performClick()
        compose.onNodeWithText("Same as chat").performClick()
        compose.runOnIdle { assertEquals(decided, saved) }
        decision.performScrollTo().performClick()
        compose.onNodeWithText("No separate check").performClick()
        compose.runOnIdle { assertEquals(initial, saved) }
        compose.onNodeWithTag("reply-save").performScrollTo().performClick()
        compose.runOnIdle { assertEquals(initial.copy(prompt = "Draft"), saved) }
    }

    @Test fun modelAndStyleSaveImmediatelyWithoutCommittingOrLosingThePrompt() {
        val model = ReplyModel(ReplySelection("work", "quick"), "Office · Quick")
        val initial = ReplyPreferences(null, "", false)
        var saved by mutableStateOf(initial)
        compose.setContent { MaterialTheme {
            Column(Modifier.verticalScroll(rememberScrollState())) {
                ReplyPreferencesEditor(saved, listOf(model)) { saved = it; ReplySaveResult.Saved }
            }
        } }
        compose.onNodeWithTag("reply-decision").assertDoesNotExist()
        compose.onNodeWithTag("reply-instructions").performTextInput("Frases curtas")
        compose.onNodeWithTag("reply-model").performScrollTo().performClick()
        compose.onNodeWithText(model.label).performClick()
        compose.runOnIdle { assertEquals(initial.copy(selection = model.selection), saved) }
        compose.onNodeWithTag("reply-style").performScrollTo().performClick()
        compose.runOnIdle {
            assertEquals(ReplyPreferences(model.selection, "", true), saved)
            saved = saved.copy(prompt = "Outro aparelho")
        }
        compose.onNodeWithTag("reply-save").performScrollTo().performClick()
        compose.runOnIdle { assertEquals(ReplyPreferences(model.selection, "Frases curtas", true), saved) }
    }

    @Test fun aMissingModelStillAllowsStyleAndInstructionChangesAndLongPastesStayEditable() {
        val initial = ReplyPreferences(ReplySelection("offline", "old"), "Antes", true)
        var saved by mutableStateOf(initial)
        compose.setContent { MaterialTheme {
            Column(Modifier.verticalScroll(rememberScrollState())) {
                ReplyPreferencesEditor(saved, emptyList()) { saved = it; ReplySaveResult.Saved }
            }
        } }
        compose.onNodeWithTag("reply-style").performScrollTo().performClick()
        compose.runOnIdle { assertEquals(initial.copy(personalize = false), saved) }
        val field = compose.onNodeWithTag("reply-instructions")
        field.performScrollTo().performTextReplacement("x".repeat(2001))
        compose.onNodeWithText("2001 / 2000", useUnmergedTree = true).assertExists()
        compose.onNodeWithTag("reply-save").assertIsNotEnabled()
        compose.onNodeWithTag("reply-cancel").performScrollTo().performClick()
        compose.onNodeWithTag("reply-save").assertDoesNotExist()
        field.performScrollTo().performTextReplacement("")
        compose.onNodeWithTag("reply-save").performScrollTo().performClick()
        compose.runOnIdle { assertEquals(initial.copy(prompt = "", personalize = false), saved) }
    }

    @Test fun instructionValidationIsShownByTheFieldAndClearedWhenEdited() {
        val api = ReplySuggestionsApi { _, _, _ ->
            throw AgentChatApi.conflict(400, """{"error":{"code":"invalid_reply_instructions"}}""")
        }
        compose.setContent { MaterialTheme {
            ReplyPreferencesEditor(ReplyPreferences(null, "", false), emptyList()) {
                ReplySuggestions.configure("invalid-test", "team", it, api)
            }
        } }
        val field = compose.onNodeWithTag("reply-instructions")
        field.performTextInput("Ana@example.com")
        compose.onNodeWithTag("reply-save").performClick()
        val warning = compose.onNodeWithTag("reply-invalid-instructions", useUnmergedTree = true)
        warning.assertExists()
        compose.onNodeWithTag("reply-save").assertIsNotEnabled()
        field.performTextReplacement("Frases curtas")
        warning.assertDoesNotExist()
        compose.runOnIdle { assertNull(ReplySuggestions.of("invalid-test", "team")) }
    }

    @Test fun taskTouchControlsAreLargeEnoughAndUseOnlyAcceptsTheOffer() {
        val app = ApplicationProvider.getApplicationContext<Application>()
        val auth = AuthSession(app, TokenStore(app))
        val offer = NextPromptOffer("task", "m", "Verifique os testes")
        val actions = mutableListOf<Pair<NextPromptOffer, Boolean>>()
        compose.setContent { MaterialTheme {
            CompositionLocalProvider(LocalAuthSession provides auth) {
                NextPromptControls(offer, null, idle = true,
                    onAct = { item, use -> actions += item to use; true }, setGeneration = { false })
            }
        } }
        listOf("composer-suggestion-chip", "next-prompt-dismiss", "next-prompt-options").forEach {
            compose.onNodeWithTag(it).assertHeightIsAtLeast(48.dp).assertWidthIsAtLeast(48.dp)
        }
        compose.onNodeWithText("Use").performClick()
        compose.onNodeWithTag("next-prompt-dismiss").performClick()
        compose.runOnIdle { assertEquals(listOf(offer to true, offer to false), actions) }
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

    @Test fun changingSettingsDoesNotRequestADismissedReplyAgain() {
        val server = Server()
        var posts by mutableStateOf(listOf(post("m1", at = Instant.now())))
        var dismissed by mutableStateOf<String?>(null)
        var received: ReplyOffer? = null
        compose.setContent {
            received = rememberReplyOffer("dismissed", "team", "chat", posts, true, false, server.api, dismissed)
        }
        compose.mainClock.advanceTimeBy(2_000)
        compose.runOnIdle {
            assertEquals("m1", received?.messageId)
            dismissed = "m1"
        }
        val changed = ReplySuggestionsApi { method, _, _ ->
            if (method == "GET") """{"version":1,"enabled":true,"ai":"ready","revision":"changed"}"""
            else error("Unexpected request")
        }
        compose.runOnIdle { runBlocking { ReplySuggestions.load("dismissed", "team", changed) } }
        compose.mainClock.advanceTimeBy(2_000)
        compose.runOnIdle {
            assertNull(received)
            assertEquals(listOf("m1"), server.asked)
            posts = posts + post("m2", at = Instant.now())
        }
        compose.mainClock.advanceTimeBy(2_000)
        compose.runOnIdle { assertEquals(listOf("m1", "m2"), server.asked) }
    }

    @Test fun asksOnceForTheSettledMessageAndNeverWhileSomethingElseWaits() {
        val server = Server()
        var posts by mutableStateOf(listOf(post("m1", at = Instant.now())))
        var free by mutableStateOf(true)
        var working by mutableStateOf(false)
        var idle by mutableStateOf(true)
        var offer: ReplyOffer? = null
        // The clock moves only by hand, or the first message would settle before the second one arrives.
        compose.mainClock.autoAdvance = false
        compose.setContent { offer = rememberReplyOffer("ana-1", "team", "chat", posts, free, working, server.api, editorIdle = idle) }
        val shown = { change: () -> Unit ->
            compose.runOnIdle(change)
            // The write reaches the composition first, then the frames redraw it.
            compose.waitForIdle()
            repeat(3) { compose.mainClock.advanceTimeByFrame() }
            compose.waitForIdle()
        }
        shown { working = true; posts = posts + post("m2", at = Instant.now()) }
        compose.runOnIdle { assertTrue(server.asked.isEmpty()); assertNull(offer) }
        shown { working = false; idle = false }
        compose.runOnIdle { assertTrue(server.asked.isEmpty()); assertNull(offer) }
        shown { idle = true }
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
        val options = listOf("Qual o prazo?", "Quero saber primeiro qual é a diferença de preço entre as duas.", "Prefiro a azul")
        compose.setContent { MaterialTheme { ReplyControls(ReplyOffer("m", options),
            onUse = { used += it; true }, onDismiss = { dismissed++ }, setEnabled = { saved = it; false }) } }
        compose.onNodeWithText("These suggestions use your own AI.").assertDoesNotExist()
        listOf("reply-option-0", "reply-dismiss", "reply-options").forEach {
            compose.onNodeWithTag(it).assertHeightIsAtLeast(48.dp).assertWidthIsAtLeast(48.dp)
        }
        compose.onNodeWithText("Use").performClick()
        compose.onNodeWithTag("reply-option-1").assertHeightIsAtLeast(48.dp).performClick()
        compose.onNodeWithTag("reply-option-2").performScrollTo().assertHeightIsAtLeast(48.dp).performClick()
        compose.runOnIdle { assertEquals(options, used) }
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
