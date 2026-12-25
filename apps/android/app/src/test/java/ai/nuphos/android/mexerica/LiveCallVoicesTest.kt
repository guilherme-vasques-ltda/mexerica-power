package ai.nuphos.android.mexerica

import ai.nuphos.android.R
import ai.nuphos.android.mexerica.voice.BotVoiceTarget
import ai.nuphos.android.mexerica.voice.LiveCall
import ai.nuphos.android.mexerica.voice.LiveCallVoiceChoices
import ai.nuphos.android.mexerica.voice.LiveCallVoices
import ai.nuphos.android.mexerica.voice.LiveValue
import ai.nuphos.android.mexerica.voice.LiveVoiceChoice
import ai.nuphos.android.mexerica.voice.VoiceApi
import ai.nuphos.android.mexerica.voice.wordLabel
import ai.nuphos.android.ui.theme.NuphosTheme
import android.graphics.Bitmap
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.unit.Density
import androidx.test.core.app.ApplicationProvider
import com.sun.net.httpserver.HttpServer
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject
import okhttp3.OkHttpClient
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File
import java.net.InetSocketAddress
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * The voice and the pace picked on an open call: what is kept, where, and what the panel says.
 * With VOICE_SHOTS_DIR set, the screen runs also save the panel as PNG.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36], application = android.app.Application::class, qualifiers = "pt-rBR-w411dp-h900dp-xhdpi")
class LiveCallVoicesTest {
    @get:Rule val compose = createComposeRule()
    private lateinit var server: HttpServer
    private val target = BotVoiceTarget("bot-a", "team-1")
    private val own = LiveValue(true, LiveVoiceChoice("openai", "gpt-live-1.2", "marin", "calm", "normal"), 120)
    private val ownJson = """{"enabled":true,"choice":{"provider":"openai","model":"gpt-live-1.2","voice":"marin","tone":"calm","pace":"normal"},"silenceSeconds":120}"""
    /** The Bot's live area as the server has it now, and whether it takes a change. */
    @Volatile private var saved = ownJson
    @Volatile private var refuses = false
    @Volatile private var optionsFail = false
    @Volatile private var version = 1
    /** While set, a save waits here, as on a slow network. */
    @Volatile private var slow: CountDownLatch? = null
    private val changes = CopyOnWriteArrayList<JsonObject>()
    private val usual = CopyOnWriteArrayList<String>()
    private val shown = CopyOnWriteArrayList<LiveValue>()

    @Before fun serve() {
        server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply {
            createContext("/") { exchange ->
                val sent = exchange.requestBody.readBytes().decodeToString()
                val path = exchange.requestURI.path
                if (exchange.requestMethod != "GET") slow?.await(20, TimeUnit.SECONDS)
                val (status, body) = when {
                    path.endsWith("/options") && optionsFail -> 503 to "{}"
                    path.endsWith("/openai/options") -> 200 to """{"options":{"provider":"openai","models":["gpt-live-1.2"],"defaultModel":"gpt-live-1.2","voices":["marin","cedar","coral"],"defaultVoice":"marin"}}"""
                    path.endsWith("/google/options") -> 200 to """{"options":{"provider":"google","models":["gemini-live-1"],"defaultModel":"gemini-live-1","voices":["Kore","Puck"],"defaultVoice":"Kore"}}"""
                    !path.endsWith("/bots/bot-a/settings/live") -> 404 to "{}"
                    exchange.requestMethod == "GET" -> 200 to """{"value":$saved,"revision":"r$version","inherited":false}"""
                    refuses || Json.parseToJsonElement(sent).jsonObject["ifRevision"] != JsonPrimitive("r$version") -> 409 to """{"error":{"code":"bot_voice_conflict"}}"""
                    else -> {
                        val change = Json.parseToJsonElement(sent).jsonObject
                        changes += change
                        val before = saved
                        saved = change.getValue("value").toString()
                        version++
                        200 to """{"view":{"value":$saved,"revision":"r$version","inherited":false},"before":$before}"""
                    }
                }
                val bytes = body.toByteArray()
                exchange.sendResponseHeaders(status, bytes.size.toLong())
                exchange.responseBody.use { it.write(bytes) }
            }
            start()
        }
    }

    @After fun stop() = server.stop(0)

    private fun voices(live: LiveValue?, provider: String = "openai", bot: BotVoiceTarget? = target, usually: String? = null) = LiveCallVoices(
        VoiceApi("token", OkHttpClient(), "http://127.0.0.1:${server.address.port}"), provider, bot, live, usually,
        saveUsual = { usual += it }, onSaved = { _, view -> shown += view.value },
    )

    private fun choice(change: JsonObject) = change.getValue("value").jsonObject.getValue("choice").jsonObject

    @Test fun aBotWithItsOwnVoiceChangesOnlyThatBot() = runBlocking {
        val voices = voices(own, usually = "coral")
        voices.load()
        assertTrue(voices.own)
        assertEquals("marin", voices.voice)
        voices.pickVoice("cedar")
        val change = changes.single()
        assertEquals(JsonPrimitive("r1"), change["ifRevision"])
        // Only the voice changes: the model, the tone, the pace and the silence go back as they were.
        assertEquals(Json.parseToJsonElement(ownJson.replace("marin", "cedar")), change["value"])
        assertEquals("cedar", voices.voice)
        assertEquals("cedar", shown.single().choice?.voice)
        assertTrue(usual.isEmpty())
    }

    @Test fun withoutAVoiceOfItsOwnTheUsualVoiceChangesOnThisPhone() = runBlocking {
        for (voices in listOf(voices(LiveValue(true, null), usually = "coral"), voices(null, bot = null, usually = "coral"))) {
            voices.load()
            assertFalse(voices.own)
            assertEquals("coral", voices.voice)
            voices.pickVoice("cedar")
            assertEquals("cedar", voices.voice)
            voices.keepPace("slow")
            assertFalse(voices.voiceNotSaved || voices.paceNotKept)
        }
        assertEquals(listOf("cedar", "cedar"), usual.toList())
        assertTrue(changes.isEmpty())
    }

    @Test fun aChoiceMadeElsewhereMeanwhileIsNeverOverwritten() = runBlocking {
        for (now in listOf(
            """{"enabled":true,"choice":{"provider":"google","model":"gemini-live-1","voice":"Kore"}}""",
            """{"enabled":false,"choice":null}""",
        )) {
            saved = now
            val voices = voices(own)
            voices.load()
            voices.pickVoice("cedar")
            assertTrue(voices.voiceNotSaved)
            assertEquals("marin", voices.voice)
            voices.keepPace("slow")
            assertTrue(voices.paceNotKept)
        }
        assertTrue(changes.isEmpty() && usual.isEmpty() && shown.isEmpty())
    }

    @Test fun aRefusedSaveKeepsTheVoiceBeforeAndAnotherTapTriesAgain() = runBlocking {
        refuses = true
        val voices = voices(own)
        voices.load()
        voices.pickVoice("cedar")
        assertTrue(voices.voiceNotSaved)
        assertEquals("marin", voices.voice)
        refuses = false
        voices.pickVoice("cedar")
        assertFalse(voices.voiceNotSaved)
        assertEquals("cedar", voices.voice)
    }

    @Test fun aPaceIsKeptOverTheChoiceSavedNow() = runBlocking {
        // The voice changed in the settings after the call began: the pace goes in beside it.
        saved = ownJson.replace("marin", "coral")
        val voices = voices(own)
        assertTrue(voices.keepsPace)
        voices.keepPace("slow")
        assertEquals(JsonPrimitive("slow"), choice(changes.single())["pace"])
        assertEquals(JsonPrimitive("coral"), choice(changes.single())["voice"])
        // The one already saved is not sent again.
        voices.keepPace("slow")
        assertEquals(1, changes.size)
    }

    @Test fun aPaceAndAVoicePickedInARowAreBothKept() = runBlocking {
        for (voiceFirst in listOf(false, true)) {
            saved = ownJson
            val voices = voices(own)
            voices.load()
            coroutineScope {
                if (voiceFirst) launch { voices.pickVoice("cedar") }
                launch { voices.keepPace("fast") }
                if (!voiceFirst) launch { voices.pickVoice("cedar") }
            }
            assertFalse(voices.voiceNotSaved || voices.paceNotKept)
            val kept = Json.parseToJsonElement(saved).jsonObject.getValue("choice").jsonObject
            assertEquals(listOf(JsonPrimitive("cedar"), JsonPrimitive("fast")), listOf(kept["voice"], kept["pace"]))
            assertEquals("cedar", voices.voice)
        }
    }

    private fun text(id: Int): String = ApplicationProvider.getApplicationContext<android.app.Application>().getString(id)

    private fun show(voices: LiveCallVoices, pace: LiveCall.Pace?, dark: Boolean = false, letters: Float = 1f, onPace: (String) -> Unit = {}) {
        compose.setContent {
            CompositionLocalProvider(LocalDensity provides Density(LocalDensity.current.density, letters)) {
                NuphosTheme(darkTheme = dark) {
                    Surface(color = MaterialTheme.colorScheme.background) { LiveCallVoiceChoices(pace, voices, rememberCoroutineScope(), onPace) }
                }
            }
        }
        compose.waitUntil(10_000) { voices.options != null || voices.optionsFailed }
        compose.waitForIdle()
    }

    private fun save(name: String) {
        val dir = System.getenv("VOICE_SHOTS_DIR") ?: return
        File(dir).mkdirs()
        File(dir, "$name.png").outputStream().use { compose.onRoot().captureToImage().asAndroidBitmap().compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    @Test fun thePanelMarksThePaceInUseAndSaysWhatIsKept() {
        val asked = mutableListOf<String>()
        show(voices(own), LiveCall.Pace("normal")) { asked += it }
        save("ligacao-voz-propria-claro")
        compose.onNodeWithTag("mexerica-live-pace-normal").assertIsSelected()
        compose.onNodeWithTag("mexerica-live-pace-note").assertTextEquals(text(R.string.mexerica_live_pace_kept))
        compose.onNodeWithTag("mexerica-live-voice-note").assertTextEquals(text(R.string.mexerica_live_voice_next_bot))
        compose.onNodeWithTag("mexerica-live-pace-slow").performClick()
        assertEquals(listOf("slow"), asked)
        compose.onNodeWithTag("mexerica-live-next-voice").performClick()
        compose.onNodeWithText("Cedar").performClick()
        compose.waitUntil(10_000) { changes.size == 1 }
        compose.waitUntil(10_000) { runCatching { compose.onNodeWithTag("mexerica-live-next-voice").assertTextEquals("Cedar") }.isSuccess }
    }

    @Test fun aPaceOnItsWayKeepsTheMarkAndHoldsTheOthers() {
        show(voices(LiveValue(true, null)), LiveCall.Pace("normal", asked = "slow"))
        save("ligacao-mudando")
        compose.onNodeWithTag("mexerica-live-pace-normal").assertIsSelected()
        compose.onNodeWithTag("mexerica-live-pace-fast").assertIsNotEnabled()
        compose.onNodeWithTag("mexerica-live-pace-note").assertTextEquals(text(R.string.mexerica_live_pace_changing))
    }

    @Test fun inTheDarkTheUsualVoiceSaysItChangesForOtherBotsToo() {
        show(voices(LiveValue(true, null)), LiveCall.Pace("slow"), dark = true)
        save("ligacao-voz-padrao-escuro")
        compose.onNodeWithTag("mexerica-live-pace-note").assertTextEquals(text(R.string.mexerica_live_pace_once))
        compose.onNodeWithTag("mexerica-live-voice-note").assertTextEquals(text(R.string.mexerica_live_voice_next_usual))
        // The voice just picked shows at once, though it lives only on this phone.
        compose.onNodeWithTag("mexerica-live-next-voice").performClick()
        compose.onNodeWithText("Coral").performClick()
        compose.waitUntil(10_000) { runCatching { compose.onNodeWithTag("mexerica-live-next-voice").assertTextEquals("Coral") }.isSuccess }
        assertEquals(listOf("coral"), usual.toList())
    }

    @Test fun aGeminiCallSaysThePaceCannotChangeAndStillPicksAVoice() {
        show(voices(null, provider = "google", bot = null), null)
        save("ligacao-gemini")
        compose.onNodeWithTag("mexerica-live-pace-note").assertTextEquals(text(R.string.mexerica_live_pace_gemini))
        compose.onAllNodesWithTag("mexerica-live-pace-slow").assertCountEquals(0)
        compose.onNodeWithTag("mexerica-live-next-voice").assertTextEquals("Kore")
    }

    @Test fun aVoiceThatWasNotSavedSaysOnlyThat() {
        refuses = true
        show(voices(own), LiveCall.Pace("fast"))
        compose.onNodeWithTag("mexerica-live-next-voice").performClick()
        compose.onNodeWithText("Cedar").performClick()
        compose.waitUntil(10_000) { compose.onAllNodesWithTag("mexerica-live-voice-problem").fetchSemanticsNodes().isNotEmpty() }
        save("ligacao-voz-nao-salva")
        compose.onNodeWithTag("mexerica-live-voice-problem").assertTextEquals(text(R.string.mexerica_live_voice_not_saved))
        compose.onAllNodesWithTag("mexerica-live-voice-note").assertCountEquals(0)
    }

    @Test fun whileAVoiceIsSavedTheListTakesNoPickThatWouldBeLost() {
        val network = CountDownLatch(1).also { slow = it }
        show(voices(own), LiveCall.Pace("normal"))
        val row = compose.onNodeWithTag("mexerica-live-next-voice")
        row.performClick()
        compose.onNodeWithText("Cedar").performClick()
        compose.waitUntil(10_000) { runCatching { row.assertTextEquals("Cedar") }.isSuccess }
        // A tap now opens nothing, instead of a list whose pick would vanish without a word.
        row.performClick()
        compose.waitForIdle()
        save("ligacao-voz-salvando")
        compose.onAllNodesWithText("Coral").assertCountEquals(0)
        row.assertIsNotEnabled()
        network.countDown()
        compose.waitUntil(10_000) { runCatching { row.assertIsEnabled() }.isSuccess }
        row.performClick()
        compose.onNodeWithText("Coral").performClick()
        compose.waitUntil(10_000) { changes.size == 2 }
        compose.waitUntil(10_000) { runCatching { row.assertTextEquals("Coral").assertIsEnabled() }.isSuccess }
        assertEquals(listOf(JsonPrimitive("cedar"), JsonPrimitive("coral")), changes.map { choice(it)["voice"] })
    }

    @Test fun aServerThatDoesNotOfferThePaceShowsOnlyTheVoice() {
        show(voices(own), null)
        compose.onAllNodesWithTag("mexerica-live-pace-note").assertCountEquals(0)
        compose.onNodeWithTag("mexerica-live-next-voice").assertIsDisplayed()
    }

    @Test fun voicesThatDidNotLoadCanBeAskedForAgain() {
        optionsFail = true
        show(voices(own), LiveCall.Pace("normal", refused = true))
        save("ligacao-ritmo-recusado")
        compose.onNodeWithTag("mexerica-live-pace-note").assertTextEquals(text(R.string.mexerica_live_pace_refused))
        compose.onNodeWithTag("mexerica-live-voice-problem").assertTextEquals(text(R.string.mexerica_live_voices_failed))
        optionsFail = false
        compose.onNodeWithText(text(R.string.try_again)).performClick()
        compose.waitUntil(10_000) { compose.onAllNodesWithTag("mexerica-live-next-voice").fetchSemanticsNodes().isNotEmpty() }
    }

    private fun top(pace: String) = compose.onNodeWithTag("mexerica-live-pace-$pace").fetchSemanticsNode().boundsInRoot.top

    /** No name of a pace is cut, and each one still marks and picks its own pace. */
    private fun everyPaceIsWhole(letters: Float, shot: String) {
        val asked = mutableListOf<String>()
        show(voices(own), LiveCall.Pace("normal"), letters = letters) { asked += it }
        save(shot)
        for (word in listOf("slow", "normal", "fast")) {
            val lines = mutableListOf<TextLayoutResult>()
            compose.onNode(hasText(text(wordLabel(word))) and hasAnyAncestor(hasTestTag("mexerica-live-pace-$word")), useUnmergedTree = true)
                .performSemanticsAction(SemanticsActions.GetTextLayoutResult) { it(lines) }
            // Not hasVisualOverflow: this layout is measured again over the whole line, and says true for a whole word.
            val name = lines.single()
            assertFalse("$word is cut", name.didOverflowHeight)
            assertEquals("$word breaks in the middle", 1, name.lineCount)
            assertTrue("$word is wider than its place", name.getLineRight(0) - name.getLineLeft(0) <= name.size.width + 1f)
        }
        assertTrue(top("slow") < top("normal") && top("normal") < top("fast"))
        compose.onNodeWithTag("mexerica-live-pace-normal").assertIsSelected()
        compose.onNodeWithTag("mexerica-live-pace-slow").performClick()
        assertEquals(listOf("slow"), asked)
    }

    @Test @Config(qualifiers = "pl-w360dp-h900dp-xhdpi") fun largeTextInPolish() = everyPaceIsWhole(1.3f, "ligacao-letra-130-polones")
    @Test @Config(qualifiers = "ru-w360dp-h900dp-xhdpi") fun largeTextInRussian() = everyPaceIsWhole(1.3f, "ligacao-letra-130-russo")
    @Test @Config(qualifiers = "b+gn-w360dp-h900dp-xhdpi") fun largeTextInGuarani() = everyPaceIsWhole(1.3f, "ligacao-letra-130-guarani")
    @Test @Config(qualifiers = "pt-rBR-w320dp-h900dp-xhdpi") fun theLargestTextOnANarrowPhone() = everyPaceIsWhole(2f, "ligacao-letra-200-estreito")

    @Test @Config(qualifiers = "pt-rBR-w360dp-h900dp-xhdpi") fun regularTextKeepsThePacesSideBySide() {
        show(voices(own), LiveCall.Pace("normal"))
        assertEquals(top("slow"), top("fast"))
    }

    @Test @Config(qualifiers = "ur-w411dp-h900dp-xhdpi") fun rightToLeft() {
        show(voices(LiveValue(true, null)), LiveCall.Pace("normal"))
        save("ligacao-urdu")
        compose.onNodeWithTag("mexerica-live-voice-note").assertIsDisplayed()
    }
}
