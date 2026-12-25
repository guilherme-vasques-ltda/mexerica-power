package ai.nuphos.android.mexerica

import ai.nuphos.android.R
import ai.nuphos.android.data.BackendOrigin
import ai.nuphos.android.mexerica.voice.MexericaVoiceSettings
import ai.nuphos.android.mexerica.voice.VoiceToText
import ai.nuphos.android.model.NuphosUser
import ai.nuphos.android.session.AuthSession
import ai.nuphos.android.ui.LocalAuthSession
import ai.nuphos.android.ui.profile.ProfileContent
import ai.nuphos.android.ui.theme.NuphosTheme
import ai.nuphos.android.voice.VoiceSettingsField
import ai.nuphos.android.voice.deviceVoiceServices
import android.graphics.Bitmap
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.isDialog
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onLast
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import androidx.compose.ui.test.assertIsNotEnabled
import ai.nuphos.android.mexerica.voice.LocalOwnBots
import ai.nuphos.android.mexerica.voice.OwnBots
import ai.nuphos.android.model.AgentConversation
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.printToString
import androidx.test.core.app.ApplicationProvider
import com.sun.net.httpserver.HttpServer
import org.junit.After
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File
import java.net.InetSocketAddress

/**
 * Settings -> Voice on a server with the screen in blocks, filled by a local fake server with made-up data:
 * a working OpenAI key, Google not connected, live calls and managed transcription.
 * With VOICE_SHOTS_DIR set, the light and dark runs also save the section as PNG.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36], application = android.app.Application::class, qualifiers = "pt-rBR-w411dp-h3200dp-xhdpi")
class VoiceSettingsScreenTest {
    @get:Rule val compose = createComposeRule()
    private lateinit var server: HttpServer
    private lateinit var token: String
    private val answers = ANSWERS.toMutableMap()
    private val statuses = mutableMapOf<String, Int>()
    private data class Hit(val method: String, val path: String, val query: String?, val body: String)
    private val hits = java.util.Collections.synchronizedList(mutableListOf<Hit>())
    /** A voice preview the fake server holds open, so the preview is still playing while the test acts. */
    private val held = java.util.concurrent.CountDownLatch(1)

    @Before fun serve() {
        ai.nuphos.android.data.Http.client = okhttp3.OkHttpClient()
        server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply {
            createContext("/") { exchange ->
                val sent = exchange.requestBody.readBytes().decodeToString()
                val path = exchange.requestURI.path
                hits += Hit(exchange.requestMethod, path, exchange.requestURI.rawQuery?.let { java.net.URLDecoder.decode(it, "UTF-8") }, sent)
                if (path.endsWith("/preview")) held.await(20, java.util.concurrent.TimeUnit.SECONDS)
                val status = statuses.entries.firstOrNull { path.endsWith(it.key) }?.value
                val body = answers.entries.firstOrNull { path.endsWith(it.key) }?.value
                val bytes = (if (status != null) "{}" else body ?: "{}").toByteArray()
                exchange.sendResponseHeaders(status ?: if (body == null) 404 else 200, bytes.size.toLong())
                exchange.responseBody.use { it.write(bytes) }
            }
            executor = java.util.concurrent.Executors.newCachedThreadPool()
            start()
        }
        token = "fixture-voice-screen-token-${server.address.port}"
        BackendOrigin.bind(token, "http://127.0.0.1:${server.address.port}")
    }

    @After fun stop() {
        held.countDown()
        server.stop(0)
    }

    private fun show(dark: Boolean, until: (() -> Boolean)? = null, bots: OwnBots? = null) {
        val faces = bots != null
        val app = ApplicationProvider.getApplicationContext<android.app.Application>()
        val auth = AuthSession(app, ai.nuphos.android.data.TokenStore(app))
        auth.adoptSynthetic(token, NuphosUser(id = "fixture-user", email = "ana@example.test", name = "Ana Souza"))
        VoiceToText.choose(app, VoiceToText.accountFor("fixture-user", token), "openai")
        compose.setContent {
            NuphosTheme(darkTheme = dark) {
                val outer = LocalContext.current
                // The Bots' faces read the app's settings; an app object that is never started stands in for it here.
                val shell = remember(outer) { if (faces) withShell(outer) else outer }
                CompositionLocalProvider(LocalAuthSession provides auth, LocalOwnBots provides bots, LocalContext provides shell) {
                    Surface(color = MaterialTheme.colorScheme.background) {
                        val context = LocalContext.current
                        ProfileContent(
                            canWithdraw = true, consentBusy = false, consentError = null,
                            onDevices = {}, onTwoFactor = {}, onPrivacy = {}, onWithdraw = {}, onDeletion = {}, page = ai.nuphos.android.mexerica.settings.SettingsPage.Voice,
                            voiceSettings = {
                                VoiceSettingsField(deviceVoiceServices(context))
                                MexericaVoiceSettings()
                            },
                        )
                    }
                }
            }
        }
        runCatching { compose.waitUntil(20_000) { until?.invoke() ?: loaded() } }
            .onFailure { println(compose.onRoot(useUnmergedTree = true).printToString()); throw it }
        compose.waitForIdle()
    }

    /** The offer, the keys and the speech tab have all arrived. */
    private fun loaded(): Boolean {
        fun has(tag: String) = compose.onAllNodesWithTag(tag).fetchSemanticsNodes().isNotEmpty()
        return has("mexerica-read-aloud-openai") && has("mexerica-voice-add") && has("mexerica-voice-tabs")
    }

    /** Two Bots of this person in team-1, on a server that announces the Bot areas unless [areas] is false. */
    private fun showBots(dark: Boolean = false, until: (() -> Boolean)? = null, areas: Boolean = true) {
        if (areas) answers["/mexerica-voice/capabilities"] = AREAS
        val bots = listOf(
            AgentConversation(sessionId = "bot-a", teamId = "team-1", title = "Atendimento", isOwner = true, agentRuntime = "claude"),
            AgentConversation(sessionId = "bot-b", teamId = "team-1", title = "Vendas", isOwner = true, agentRuntime = "codex"),
        )
        show(dark, until ?: { loaded() && compose.onAllNodesWithTag("mexerica-bot-voice-state").fetchSemanticsNodes().isEmpty() &&
            compose.onAllNodesWithTag("mexerica-bot-voice-apply").fetchSemanticsNodes().any { n ->
                androidx.compose.ui.semantics.SemanticsProperties.Disabled !in n.config } }, OwnBots { "team-1" to bots })
    }

    private fun withShell(context: android.content.Context): android.content.Context {
        val app = ai.nuphos.android.NuphosApplication()
        android.content.ContextWrapper::class.java.getDeclaredMethod("attachBaseContext", android.content.Context::class.java)
            .apply { isAccessible = true }.invoke(app, context.applicationContext)
        return object : android.content.ContextWrapper(context) {
            override fun getApplicationContext() = app
        }
    }

    /** Waits until the text is laid out in sight, after the reads a change sets off. */
    private fun shown(text: String) = compose.waitUntil(10_000) { runCatching { compose.onNodeWithText(text).assertIsDisplayed() }.isSuccess }

    private fun json(text: String) = kotlinx.serialization.json.Json.parseToJsonElement(text)

    private fun text(id: Int, vararg args: Any): String =
        ApplicationProvider.getApplicationContext<android.app.Application>().getString(id, *args)

    private fun top(tag: String) = compose.onNodeWithTag(tag).fetchSemanticsNode().boundsInRoot.top

    private fun absent(tag: String) = compose.onAllNodesWithTag(tag).assertCountEquals(0)

    /** The voice header and card of the account screen, cut from the whole page. */
    private fun save(name: String) {
        val dir = System.getenv("VOICE_SHOTS_DIR") ?: return
        val app = ApplicationProvider.getApplicationContext<android.app.Application>()
        val title = app.getString(R.string.shell_voice_input)
        val top = compose.onNodeWithTag("profile-header-$title").fetchSemanticsNode().boundsInRoot.top.toInt()
        val bottom = compose.onNodeWithTag("profile-group-$title").fetchSemanticsNode().boundsInRoot.bottom.toInt()
        val page = compose.onRoot().captureToImage().asAndroidBitmap()
        val start = maxOf(0, top - 16)
        val end = minOf(page.height, bottom + 24 * 2)
        val cut = Bitmap.createBitmap(page, 0, start, page.width, end - start)
        File(dir).mkdirs()
        File(dir, "$name.png").outputStream().use { cut.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    @Test fun oneConnectionListThenTabsWithTheSelectorsAndCosts() {
        show(dark = false)
        save("android-claro")
        assertTrue(top("mexerica-voice-connections") < top("mexerica-voice-tabs"))
        assertTrue(top("mexerica-voice-tab-speech") <= top("mexerica-voice-tab-live"))
        compose.onNodeWithTag("mexerica-voice-tab-speech").assertIsSelected()
        assertTrue(top("mexerica-voice-function-dictation") < top("mexerica-voice-function-read"))
        // The selectors that pick each function's provider stay as they were, in sight.
        compose.onNodeWithTag("mexerica-voice-to-text-openai").assertIsDisplayed().assertIsSelected()
        compose.onNodeWithTag("mexerica-voice-to-text-server").assertIsDisplayed()
        compose.onNodeWithTag("mexerica-read-aloud-device").assertIsDisplayed().assertIsSelected()
        compose.onAllNodesWithText(text(R.string.mexerica_voice_tag_paid))[0].assertIsDisplayed()
        // Only the open tab shows; nothing is open in the connection list yet.
        absent("mexerica-voice-block-live")
        absent("mexerica-voice-block-transcription")
        absent("mexerica-voice-key-openai")
        absent("mexerica-voice-key-mamute")
        // Without Bots of this person nothing of the Bots shows, and no Bot route is asked.
        absent("mexerica-bot-voice-speech")
        assertTrue(hits.none { it.path.contains("/bots/") })

        compose.onNodeWithTag("mexerica-voice-tab-live").performClick()
        compose.waitUntil(10_000) { compose.onAllNodesWithText(text(R.string.mexerica_live_cost), substring = true).fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithTag("mexerica-voice-block-live").assertIsDisplayed()
        compose.onNodeWithText(text(R.string.mexerica_voice_tag_costs_more)).assertIsDisplayed()
        absent("mexerica-voice-block-speech")
        absent("mexerica-live-model")

        compose.onNodeWithTag("mexerica-voice-tab-files").performClick()
        compose.waitUntil(10_000) { compose.onAllNodesWithText(text(R.string.mexerica_transcription_usage, "4 h 12 min", "10 h")).fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithTag("mexerica-voice-block-transcription").assertIsDisplayed()
        compose.onAllNodesWithText(text(R.string.mexerica_voice_block_tools_title)).assertCountEquals(0)
    }

    @Test fun inTheDarkTheSameScreen() {
        show(dark = true)
        save("android-escuro")
        compose.onNodeWithTag("mexerica-voice-block-speech").assertIsDisplayed()
    }

    private fun openConnections(dark: Boolean) {
        show(dark)
        compose.onNodeWithTag("mexerica-voice-add").performClick()
        compose.waitUntil(10_000) { compose.onAllNodesWithTag("mexerica-voice-key-openai").fetchSemanticsNodes().isNotEmpty() &&
            compose.onAllNodesWithTag("mexerica-voice-key-mamute").fetchSemanticsNodes().isNotEmpty() }
        compose.waitForIdle()
        save(if (dark) "android-conexao-escuro" else "android-conexao-claro")
    }

    @Test fun inTheDarkTheConnectionsOpen() {
        openConnections(dark = true)
        compose.onNodeWithTag("mexerica-voice-key-google").assertIsDisplayed()
    }

    @Test fun addConnectionOpensEveryProviderOnce() {
        openConnections(dark = false)
        compose.onNodeWithTag("mexerica-voice-key-google").assertIsDisplayed()
        compose.onNodeWithTag("mexerica-voice-key-uses-openai").assertTextContains(text(R.string.mexerica_voice_use_dictation), substring = true)
        compose.onAllNodesWithTag("mexerica-voice-key-openai").assertCountEquals(1)
        compose.onNodeWithTag("mexerica-voice-add").performClick()
        absent("mexerica-voice-key-openai")
        absent("mexerica-voice-key-mamute")
    }

    @Test fun theDetailsOpenOnAskAndKeepEveryChoice() {
        show(dark = false)
        compose.onNodeWithTag("mexerica-voice-tab-live").performClick()
        compose.waitUntil(10_000) { compose.onAllNodesWithTag("mexerica-voice-details-toggle-live").fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithTag("mexerica-voice-details-toggle-live").performClick()
        compose.waitUntil(10_000) { compose.onAllNodesWithTag("mexerica-live-model").fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithTag("mexerica-live-voice").assertIsDisplayed()
        compose.onNodeWithTag("mexerica-live-silence").assertIsDisplayed()
        compose.onNodeWithTag("mexerica-live-preview").assertIsDisplayed()
        compose.onNodeWithTag("mexerica-voice-details-toggle-advanced").performClick()
        compose.onNodeWithText(text(R.string.mexerica_voice_block_tools_title)).assertIsDisplayed()
        compose.onNodeWithText(text(R.string.mexerica_voice_block_tools_empty)).assertIsDisplayed()
    }

    private fun picked(tag: String, option: String) {
        val before = compose.onAllNodesWithText(option).fetchSemanticsNodes().size
        compose.onNodeWithTag(tag).performClick()
        compose.waitUntil(10_000) { compose.onAllNodesWithText(option).fetchSemanticsNodes().size > before }
        compose.onAllNodesWithText(option).onLast().performClick()
        compose.waitForIdle()
    }

    private fun previews() = hits.count { it.path.endsWith("/preview") }

    @Test fun theAccountsLivePreviewPlaysOnlyOnATapAndStopsOnAnotherVoice() {
        show(dark = false)
        compose.onNodeWithTag("mexerica-voice-tab-live").performClick()
        compose.waitUntil(10_000) { compose.onAllNodesWithTag("mexerica-voice-details-toggle-live").fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithTag("mexerica-voice-details-toggle-live").performClick()
        compose.waitUntil(10_000) { compose.onAllNodesWithTag("mexerica-live-preview").fetchSemanticsNodes().isNotEmpty() }
        assertEquals(0, previews())

        compose.onNodeWithTag("mexerica-live-preview").performClick()
        compose.waitUntil(10_000) { previews() == 1 }
        compose.onNodeWithTag("mexerica-live-preview").assertTextContains(text(R.string.mexerica_live_preview_stop))
        picked("mexerica-live-voice", "cedar")
        compose.onNodeWithTag("mexerica-live-preview").assertTextContains(text(R.string.mexerica_live_preview))
        assertEquals(1, previews())
    }

    private fun openBotReadEditor(dark: Boolean) {
        showBots(dark)
        picked("mexerica-bot-voice-read-source", "OpenAI")
        compose.waitUntil(10_000) { compose.onAllNodesWithTag("mexerica-bot-voice-read-voice").fetchSemanticsNodes().isNotEmpty() }
        compose.waitForIdle()
        save(if (dark) "android-editor-escuro" else "android-editor-claro")
    }

    @Test fun inTheDarkTheBotsReadEditor() {
        openBotReadEditor(dark = true)
        compose.onNodeWithTag("mexerica-bot-voice-cost").assertIsDisplayed()
    }

    @Test fun aBotsReadPreviewPlaysOnlyOnATapAndStopsOnAnotherVoice() {
        openBotReadEditor(dark = false)
        compose.onNodeWithTag("mexerica-bot-voice-read-voice").assertIsDisplayed()
        compose.onNodeWithTag("mexerica-bot-voice-cost").assertIsDisplayed()
        assertEquals(0, previews())

        compose.onNodeWithTag("mexerica-bot-voice-preview").performClick()
        compose.waitUntil(10_000) { previews() == 1 }
        val preview = hits.single { it.path.endsWith("/mexerica-voice/speech/preview") }
        assertTrue(preview.query == null && !preview.body.contains("botId"))
        compose.onNodeWithTag("mexerica-bot-voice-preview").assertTextContains(text(R.string.mexerica_voice_preview_stop))
        picked("mexerica-bot-voice-read-voice", "Alloy")
        compose.onNodeWithTag("mexerica-bot-voice-preview").assertTextContains(text(R.string.mexerica_voice_preview))
        assertEquals(1, previews())
        assertTrue(hits.none { it.method != "GET" && !it.path.endsWith("/preview") })
    }

    @Test fun aKeyThatStoppedWorkingOpensTheConnectionsAndKeepsTheAlert() {
        answers["/mexerica-voice/keys"] = """{"keys":[{"provider":"openai","last4":"7Q2K","status":"invalid","checkedAt":"2026-12-19T12:00:00Z"}]}"""
        show(dark = false, until = { compose.onAllNodesWithTag("mexerica-voice-to-text-lost").fetchSemanticsNodes().isNotEmpty() })
        compose.onNodeWithTag("mexerica-voice-to-text-lost").assertIsDisplayed()
        compose.waitUntil(10_000) { compose.onAllNodesWithTag("mexerica-voice-key-openai").fetchSemanticsNodes().isNotEmpty() }
        val alert = text(R.string.mexerica_voice_key_broken, "7Q2K")
        compose.waitUntil(10_000) { compose.onAllNodesWithText(alert).fetchSemanticsNodes().isNotEmpty() }
        val alerts = compose.onAllNodesWithText(alert)
        assertTrue((0 until alerts.fetchSemanticsNodes().size).any { runCatching { alerts[it].assertIsDisplayed() }.isSuccess })
    }

    @Test fun aServerWithoutTheScreenInBlocksKeepsTheEarlierScreen() {
        answers["/mexerica-voice/capabilities"] = ANSWERS.getValue("/mexerica-voice/capabilities").replace("\"settingsV2\":true,", "")
        show(dark = false, until = { compose.onAllNodesWithTag("mexerica-live-model").fetchSemanticsNodes().isNotEmpty() })
        compose.onNodeWithTag("mexerica-voice-settings").assertIsDisplayed()
        absent("mexerica-voice-block-speech")
        absent("mexerica-voice-tabs")
        absent("mexerica-voice-add")
        absent("mexerica-voice-details-advanced")
        compose.onNodeWithTag("mexerica-voice-key-openai").assertIsDisplayed()
    }

    @Test fun aServerWithoutKeysOffersNoProviderToAdd() {
        answers["/mexerica-voice/capabilities"] = ANSWERS.getValue("/mexerica-voice/capabilities").replace("\"keys\":[\"openai\",\"google\"]", "\"keys\":[]")
        answers["/agent/mexerica-transcription/capabilities"] = ANSWERS.getValue("/agent/mexerica-transcription/capabilities").replace("\"personalKey\":true", "\"personalKey\":false")
        show(dark = false, until = { compose.onAllNodesWithTag("mexerica-voice-block-speech").fetchSemanticsNodes().isNotEmpty() &&
            compose.onAllNodesWithTag("mexerica-read-aloud-device").fetchSemanticsNodes().isNotEmpty() })
        absent("mexerica-voice-add")
        compose.onNodeWithTag("mexerica-voice-block-speech").assertIsDisplayed()
    }

    // The person's own Bots: All and each Bot, one area per tab, the batch route for All, undo and conflicts.

    @Test fun allAndTheOwnBotsWithTheirFaces() {
        showBots()
        compose.onNodeWithTag("mexerica-bot-voice-all").assertIsDisplayed().assertIsSelected()
        compose.onNodeWithTag("mexerica-bot-voice-bot-bot-a").assertIsDisplayed()
        compose.onNodeWithTag("mexerica-bot-voice-bot-bot-b").assertIsDisplayed()
        assertTrue(top("mexerica-voice-tabs") < top("mexerica-bot-voice-speech"))
        assertTrue(top("mexerica-bot-voice-speech") < top("mexerica-voice-block-speech"))
        val read = hits.single { it.path.endsWith("/mexerica-voice/bots/settings/readAloud") }
        assertTrue(read.query.orEmpty().contains("teamId=team-1"))
        assertTrue(read.query.orEmpty().contains("ids=bot-a,bot-b"))
        assertTrue(hits.any { it.path.endsWith("/mexerica-voice/capabilities") && it.query.orEmpty().contains("teamId=team-1") })
        save("android-bots-claro")
        // Each tab reads only its own area.
        assertTrue(hits.none { it.path.contains("/settings/live") || it.path.contains("/settings/tools") })
    }

    @Test fun inTheDarkTheBots() {
        showBots(dark = true)
        save("android-bots-escuro")
        compose.onNodeWithTag("mexerica-bot-voice-all").assertIsDisplayed()
    }

    @Test fun aServerWithoutBotToolsKeepsTheAccountTabAndSkipsTheBotRoute() {
        answers["/mexerica-voice/capabilities"] = AREAS.replace(""""tools":{"translation":true},""", "")
        showBots(areas = false)
        compose.onNodeWithTag("mexerica-voice-tab-files").performClick()
        compose.waitForIdle()
        compose.onNodeWithTag("mexerica-voice-tab-files").assertIsSelected()
        absent("mexerica-bot-voice-files")
        assertTrue(hits.none { it.path.endsWith("/settings/tools") })
    }

    @Test fun switchingBotTabsReadsTheSelectedAreaWithoutWriting() = checkOtherAreas(false)

    @Test fun switchingBotTabsInTheDarkKeepsAllAndTheOwnBots() = checkOtherAreas(true)

    private fun checkOtherAreas(dark: Boolean) {
        val theme = if (dark) "escuro" else "claro"
        val values = mapOf(
            "live" to """{"enabled":true,"choice":null}""",
            "tools" to """{"transcription":true,"translation":false}""",
        )
        for ((area, value) in values) {
            answers["/mexerica-voice/bots/settings/$area"] = """{"bots":{
                "bot-a":{"value":$value,"revision":"$area-a","inherited":false},
                "bot-b":{"value":$value,"revision":"$area-b","inherited":false}}}"""
        }
        showBots(dark)
        for ((tab, area) in listOf("live" to "live", "files" to "tools")) {
            compose.onNodeWithTag("mexerica-voice-tab-$tab").performClick()
            compose.waitUntil(10_000) {
                hits.any { it.path.endsWith("/settings/$area") } &&
                    compose.onAllNodesWithTag("mexerica-bot-voice-apply").fetchSemanticsNodes().any {
                        androidx.compose.ui.semantics.SemanticsProperties.Disabled !in it.config
                    }
            }
            compose.onNodeWithTag("mexerica-bot-voice-all").assertIsDisplayed().assertIsSelected()
            compose.onNodeWithTag("mexerica-bot-voice-bot-bot-a").assertIsDisplayed()
            compose.onNodeWithTag("mexerica-bot-voice-bot-bot-b").assertIsDisplayed()
            absent("mexerica-bot-voice-problem")
            save("android-bots-$area-$theme")
        }
        assertTrue(hits.all { it.method == "GET" })
    }

    @Test fun applyToAllUsesTheBatchOnceAndKeepsEachBotsOutcome() {
        showBots()
        compose.onNodeWithTag("mexerica-bot-voice-apply").performClick()
        compose.waitUntil(10_000) { compose.onAllNodesWithTag("mexerica-bot-voice-missed").fetchSemanticsNodes().isNotEmpty() }
        val writes = hits.filter { it.method != "GET" }
        assertEquals(1, writes.size)
        val batch = writes.single()
        assertEquals("POST", batch.method)
        assertTrue(batch.path.endsWith("/mexerica-voice/bots/settings/readAloud/batch"))
        assertTrue(batch.query.orEmpty().contains("teamId=team-1"))
        assertEquals(json("""{"value":{"enabled":true,"choice":null},"bots":[{"botId":"bot-a","ifRevision":"r-a1"},{"botId":"bot-b","ifRevision":"r-b1"}]}"""), json(batch.body))
        compose.waitForIdle()
        compose.onNodeWithText(text(R.string.mexerica_bot_voice_missed, 1)).assertIsDisplayed()
        save("android-bots-conflito")
        shown(text(R.string.mexerica_bot_voice_problem_conflict))
        // The Bot whose revision moved is read again, never overwritten.
        assertEquals(2, hits.count { it.path.endsWith("/mexerica-voice/bots/settings/readAloud") })
        assertTrue(hits.last { it.method == "GET" }.query.orEmpty().contains("ids=bot-b"))

        compose.onNodeWithTag("mexerica-bot-voice-undo").performClick()
        compose.waitUntil(10_000) { hits.count { it.method == "POST" } == 2 }
        val undo = hits.last { it.method == "POST" }
        assertEquals(json("""{"value":{"enabled":false,"choice":null},"bots":[{"botId":"bot-a","ifRevision":"r-a2"}]}"""), json(undo.body))
        assertTrue(hits.none { it.method == "PUT" || it.method == "PATCH" })
    }

    @Test fun oneBotSavesOnlyItsAreaFromTheRevisionShown() {
        showBots()
        compose.onNodeWithTag("mexerica-bot-voice-bot-bot-b").performClick()
        compose.onNodeWithTag("mexerica-bot-voice-state").assertTextContains(text(R.string.mexerica_bot_voice_custom))
        compose.onNodeWithTag("mexerica-bot-voice-read-enabled").performClick()
        compose.onNodeWithTag("mexerica-bot-voice-save").performClick()
        compose.waitUntil(10_000) { hits.any { it.method == "PATCH" } }
        val patch = hits.single { it.method == "PATCH" }
        assertTrue(patch.path.endsWith("/mexerica-voice/bots/bot-b/settings/readAloud"))
        assertTrue(patch.query.orEmpty().contains("teamId=team-1"))
        assertEquals(json("""{"value":{"enabled":false,"choice":{"provider":"device"}},"ifRevision":"r-b1"}"""), json(patch.body))
        compose.waitUntil(10_000) { compose.onAllNodesWithTag("mexerica-bot-voice-undo").fetchSemanticsNodes().isNotEmpty() }
        assertTrue(hits.none { it.method == "PUT" || it.method == "POST" })
    }

    @Test fun anAnnouncedRouteThatDoesNotAnswerKeepsEverythingAndWritesNothing() {
        statuses["/mexerica-voice/bots/settings/readAloud"] = 500
        showBots(until = { compose.onAllNodesWithTag("mexerica-bot-voice-problem").fetchSemanticsNodes().isNotEmpty() })
        compose.onNodeWithText(text(R.string.mexerica_bot_voice_problem_read)).assertIsDisplayed()
        compose.onNodeWithTag("mexerica-bot-voice-apply").assertIsNotEnabled()
        compose.onNodeWithTag("mexerica-bot-voice-bot-bot-a").performClick()
        compose.onNodeWithTag("mexerica-bot-voice-unread").assertIsDisplayed()
        absent("mexerica-bot-voice-save")
        assertTrue(hits.none { it.method != "GET" })
    }

    @Test fun aFailedChangeToAllKeepsWhatWasShown() {
        statuses["/mexerica-voice/bots/settings/readAloud/batch"] = 502
        showBots()
        compose.onNodeWithTag("mexerica-bot-voice-apply").performClick()
        compose.waitUntil(10_000) { compose.onAllNodesWithText(text(R.string.mexerica_bot_voice_problem_failed)).fetchSemanticsNodes().isNotEmpty() }
        assertEquals(1, hits.count { it.method == "POST" })
        absent("mexerica-bot-voice-undo")
        compose.onNodeWithTag("mexerica-bot-voice-bot-bot-b").performClick()
        compose.onNodeWithTag("mexerica-bot-voice-state").assertTextContains(text(R.string.mexerica_bot_voice_custom))
    }

    @Test fun aServerWithoutBotAreasAsksNoBotRoute() = noBotRoutes(ANSWERS.getValue("/mexerica-voice/capabilities"))

    @Test fun aServerWithAnotherVersionOfBotAreasAsksNoBotRoute() =
        noBotRoutes(AREAS.replace("\"version\":1,\"maxBots\"", "\"version\":2,\"maxBots\""))

    private fun noBotRoutes(offer: String) {
        answers["/mexerica-voice/capabilities"] = offer
        showBots(until = { loaded() }, areas = false)
        absent("mexerica-bot-voice-speech")
        compose.onNodeWithTag("mexerica-voice-tab-live").performClick()
        compose.waitForIdle()
        absent("mexerica-bot-voice-live")
        assertTrue(hits.none { it.path.contains("/mexerica-voice/bots/") })
    }

    @Test fun onlyTheBotsThisPersonMadeInThisTeamShow() {
        val bots = listOf(
            AgentConversation(sessionId = "mine", teamId = "team-1", isOwner = true),
            AgentConversation(sessionId = "listened", teamId = "team-1", isOwner = false),
            AgentConversation(sessionId = "unknown", teamId = "team-1"),
            AgentConversation(sessionId = "elsewhere", teamId = "team-2", isOwner = true),
            AgentConversation(sessionId = "archived", teamId = "team-1", isOwner = true, archivedAt = java.time.Instant.EPOCH.plusSeconds(1)),
        )
        assertEquals(listOf("mine"), OwnBots.mine("team-1", bots).map { it.sessionId })
    }


    /** A server that offers the reserve after OpenAI, with made-up keys for OpenAI and Google. */
    private fun offerReserve() {
        answers["/mexerica-voice/capabilities"] = RESERVE
        answers["/mexerica-voice/keys"] = """{"keys":[{"provider":"openai","last4":"7Q2K","status":"ok","checkedAt":"2026-12-19T12:00:00Z"},
            {"provider":"google","last4":"3F8M","status":"ok","checkedAt":"2026-12-19T12:00:00Z"}]}"""
        answers["/mexerica-voice/speech/voices"] = """{"voices":{"openai":{"models":["gpt-4o-mini-tts"],"voices":["alloy","coral"],"chosen":{"model":"gpt-4o-mini-tts","voice":"coral"}},
            "google":{"models":["gemini-tts"],"voices":["Kore","Puck"],"chosen":{"model":"gemini-tts","voice":"Kore"}}}}"""
        answers["/mexerica-voice/reserve/dictation"] = """{"value":null,"revision":"rv-d1"}"""
        answers["/mexerica-voice/reserve/readAloud"] = """{"value":null,"revision":"rv-r1"}"""
    }

    private fun has(tag: String) = compose.onAllNodesWithTag(tag).fetchSemanticsNodes().isNotEmpty()

    /** The node with [tag] inside the reserve box [box], since the account and the Bots each have their own. */
    private fun inside(box: String, tag: String) = compose.onNode(androidx.compose.ui.test.hasTestTag(tag) and
        androidx.compose.ui.test.hasAnyAncestor(androidx.compose.ui.test.hasTestTag("mexerica-voice-reserve-$box")))

    private fun hasInside(box: String, tag: String) = compose.onAllNodes(androidx.compose.ui.test.hasTestTag(tag) and
        androidx.compose.ui.test.hasAnyAncestor(androidx.compose.ui.test.hasTestTag("mexerica-voice-reserve-$box"))).fetchSemanticsNodes().isNotEmpty()

    private fun saveDialog(name: String) {
        val dir = System.getenv("VOICE_SHOTS_DIR") ?: return
        val image = compose.onNode(isDialog()).captureToImage().asAndroidBitmap()
        File(dir).mkdirs()
        File(dir, "$name.png").outputStream().use { image.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    private fun dictationReserve(dark: Boolean) {
        offerReserve()
        show(dark, until = { loaded() && has("mexerica-voice-reserve-dictation") && has("mexerica-voice-reserve-status") })
        compose.onNodeWithTag("mexerica-voice-reserve-dictation").assertIsDisplayed()
        compose.onNodeWithTag("mexerica-voice-reserve-status").assertTextContains(text(R.string.mexerica_voice_reserve_off))
        compose.onNodeWithTag("mexerica-voice-reserve-setup").performClick()
        compose.waitUntil(10_000) { has("mexerica-voice-reserve-destination") }
        compose.onNodeWithTag("mexerica-voice-reserve-activate").performClick()
        compose.waitUntil(10_000) { has("mexerica-voice-reserve-notice") }
        compose.waitForIdle()
        saveDialog(if (dark) "android-reserva-aviso-escuro" else "android-reserva-aviso-claro")
    }

    @Test fun theDictationReserveAsksItsOwnNoticeBeforeAnythingIsSaved() {
        dictationReserve(dark = false)
        compose.onNodeWithText(text(R.string.mexerica_voice_reserve_notice_destination, "Google")).assertIsDisplayed()
        compose.onNodeWithText(text(R.string.mexerica_voice_reserve_notice_dictation_data)).assertIsDisplayed()
        compose.onNodeWithText(text(R.string.mexerica_voice_reserve_notice_cost, "Google")).assertIsDisplayed()
        // Opening the notice writes nothing; only the authorization does, once.
        assertTrue(hits.none { it.path.contains("/reserve/") && it.method != "GET" })
        answers["/mexerica-voice/reserve/dictation"] = """{"value":{"primaryProvider":"openai","choice":{"provider":"google"},"noticeVersion":1,"active":true},"revision":"rv-d2"}"""
        compose.onNodeWithTag("mexerica-voice-reserve-accept").performClick()
        compose.waitUntil(10_000) { hits.any { it.method == "PATCH" } }
        val patch = hits.single { it.method == "PATCH" }
        assertTrue(patch.path.endsWith("/mexerica-voice/reserve/dictation"))
        assertEquals(json("""{"value":{"primaryProvider":"openai","choice":{"provider":"google"},"acceptedNoticeVersion":1},"ifRevision":"rv-d1"}"""), json(patch.body))
        shown(text(R.string.mexerica_voice_reserve_on, "Google", "OpenAI"))
        save("android-reserva-ditado-claro")
        assertTrue(hits.none { it.method == "PUT" || it.method == "POST" })
    }

    @Test fun inTheDarkTheReserveNotice() {
        dictationReserve(dark = true)
        compose.onNodeWithTag("mexerica-voice-reserve-accept").assertIsDisplayed()
        compose.onAllNodesWithText(text(R.string.cancel)).onLast().performClick()
        compose.waitForIdle()
        absent("mexerica-voice-reserve-notice")
        save("android-reserva-ditado-escuro")
        assertTrue(hits.none { it.method != "GET" })
    }

    @Test fun theAccountsReadingReserveShowsOnlyAfterOpenAiAndPreviewsOnlyOnATap() {
        offerReserve()
        show(dark = false, until = { loaded() && has("mexerica-voice-reserve-dictation") })
        absent("mexerica-voice-reserve-read")
        compose.onNodeWithTag("mexerica-read-aloud-openai").performClick()
        compose.waitUntil(10_000) { hasInside("read", "mexerica-voice-reserve-setup") }
        assertTrue(hits.any { it.method == "GET" && it.path.endsWith("/mexerica-voice/reserve/readAloud") })
        inside("read", "mexerica-voice-reserve-setup").performScrollTo().performClick()
        compose.waitUntil(10_000) { has("mexerica-voice-reserve-preview") }
        compose.waitForIdle()
        save("android-reserva-leitura-claro")
        assertEquals(0, previews())
        compose.onNodeWithTag("mexerica-voice-reserve-preview").performScrollTo().performClick()
        compose.waitUntil(10_000) { previews() == 1 }
        val preview = hits.single { it.path.endsWith("/preview") }
        assertTrue(!preview.body.contains("reserve"))
        assertTrue(hits.none { it.path.contains("/reserve/") && it.method != "GET" })
    }

    @Test fun allBotsTakeTheReserveInOneBatchAfterItsNotice() {
        offerReserve()
        answers["/mexerica-voice/bots/settings/readAloud/batch"] = """{"results":[
            {"botId":"bot-a","ok":true,"view":{"value":{"enabled":false,"choice":null},"revision":"r-a2","inherited":true,"reserve":null},"before":{"enabled":false,"choice":null},"beforeReserve":null},
            {"botId":"bot-b","ok":false,"code":"voice_reserve_invalid"}]}"""
        showBots(areas = false)
        assertTrue(hits.last { it.path.endsWith("/mexerica-voice/bots/settings/readAloud") }.query.orEmpty().contains("reserveVersion=1"))
        picked("mexerica-bot-voice-read-source", "OpenAI")
        compose.waitUntil(10_000) { hasInside("bots", "mexerica-voice-reserve-setup") }
        compose.onNodeWithTag("mexerica-voice-reserve-all-help").assertIsDisplayed()
        inside("bots", "mexerica-voice-reserve-setup").performScrollTo().performClick()
        compose.waitUntil(10_000) { hasInside("bots", "mexerica-voice-reserve-destination") }
        compose.waitForIdle()
        save("android-reserva-bots-claro")
        inside("bots", "mexerica-voice-reserve-activate").performScrollTo().performClick()
        compose.waitUntil(10_000) { has("mexerica-voice-reserve-notice-bots") }
        compose.onNodeWithTag("mexerica-voice-reserve-notice-bots").assertTextContains(text(R.string.mexerica_voice_reserve_notice_bots, "Atendimento, Vendas"))
        assertTrue(hits.none { it.method != "GET" && !it.path.endsWith("/preview") })
        compose.onNodeWithTag("mexerica-voice-reserve-accept").performClick()
        compose.waitUntil(10_000) { hits.any { it.method == "POST" } }
        val batch = hits.single { it.method == "POST" }
        assertTrue(batch.query.orEmpty().contains("reserveVersion=1"))
        // Only the reserve goes: each Bot's own voice stays as it is, each from the revision shown.
        assertEquals(json("""{"reserve":{"primaryProvider":"openai","choice":{"provider":"google","model":"gemini-tts","voice":"Kore"},"acceptedNoticeVersion":1},
            "bots":[{"botId":"bot-a","ifRevision":"r-a1"},{"botId":"bot-b","ifRevision":"r-b1"}]}"""), json(batch.body))
        compose.waitUntil(10_000) { has("mexerica-bot-voice-missed") }
        assertTrue(hits.none { it.method == "PUT" || it.method == "PATCH" })
    }

    @Test fun aServerWithoutTheReserveShowsNoneAndAsksNoReserveRoute() {
        answers["/mexerica-voice/capabilities"] = RESERVE.replace("\"noticeVersion\":1", "\"noticeVersion\":2")
        showBots(areas = false)
        compose.onNodeWithTag("mexerica-read-aloud-openai").performClick()
        picked("mexerica-bot-voice-read-source", "OpenAI")
        compose.waitForIdle()
        assertTrue(compose.onAllNodes(androidx.compose.ui.test.hasTestTag("mexerica-voice-reserve-dictation") or
            androidx.compose.ui.test.hasTestTag("mexerica-voice-reserve-read") or androidx.compose.ui.test.hasTestTag("mexerica-voice-reserve-bots"))
            .fetchSemanticsNodes().isEmpty())
        assertTrue(hits.none { it.path.contains("/reserve/") || it.query.orEmpty().contains("reserveVersion") })
        // The Bots' screen is still there, as before.
        compose.onNodeWithTag("mexerica-bot-voice-all").assertIsDisplayed()
    }

    private companion object {
        val RESERVE = """{"voice":{"version":1,"settingsV2":true,"call":["speech","realtime"],
                "keys":["openai","google"],"realtime":["openai"],"tts":["openai","google"],"stt":["openai","google"],"speechVoices":["openai","google"],
                "limits":{"maxCallSeconds":1800,"silenceSeconds":60},
                "relay":{"protocol":1,"audio":["pcm16-24k"],"providers":["openai","google"],"maxCallSeconds":1800,"silenceChoices":[60,120]},
                "reserve":{"version":1,"noticeVersion":1,"readAloud":{"primary":["openai"],"secondary":["google"]},"dictation":{"primary":["openai"],"secondary":["google"]}},
                "botVoiceAreas":{"version":1,"maxBots":50,"tools":{"translation":true},
                  "tuning":{"readAloud":[{"provider":"openai","controls":{"speed":{"min":0.5,"max":2,"step":0.05}}}],
                    "live":[{"provider":"openai","controls":{"tone":{"values":["natural","calm"]}}}]}}}}"""
        val AREAS = """{"voice":{"version":1,"settingsV2":true,"call":["speech","realtime"],
                "keys":["openai","google"],"realtime":["openai"],"tts":["openai"],"stt":["openai","google"],"speechVoices":["openai"],
                "limits":{"maxCallSeconds":1800,"silenceSeconds":60},
                "relay":{"protocol":1,"audio":["pcm16-24k"],"providers":["openai","google"],"maxCallSeconds":1800,"silenceChoices":[60,120]},
                "botVoiceAreas":{"version":1,"maxBots":50,"tools":{"translation":true},
                  "tuning":{"readAloud":[{"provider":"openai","controls":{"speed":{"min":0.5,"max":2,"step":0.05}}}],
                    "live":[{"provider":"openai","controls":{"tone":{"values":["natural","calm"]}}}]}}}}"""
        val ANSWERS = mapOf(
            "/mexerica-voice/capabilities" to """{"voice":{"version":1,"settingsV2":true,"call":["speech","realtime"],
                "keys":["openai","google"],"realtime":["openai"],"tts":["openai"],"stt":["openai","google"],"speechVoices":["openai"],
                "limits":{"maxCallSeconds":1800,"silenceSeconds":60},
                "relay":{"protocol":1,"audio":["pcm16-24k"],"providers":["openai","google"],"maxCallSeconds":1800,"silenceChoices":[60,120]}}}""",
            "/mexerica-voice/bots/settings/readAloud" to """{"bots":{
                "bot-a":{"value":{"enabled":false,"choice":null},"revision":"r-a1","inherited":true},
                "bot-b":{"value":{"enabled":true,"choice":{"provider":"device"}},"revision":"r-b1","inherited":false}}}""",
            "/mexerica-voice/bots/settings/readAloud/batch" to """{"results":[
                {"botId":"bot-a","ok":true,"view":{"value":{"enabled":true,"choice":null},"revision":"r-a2","inherited":false},"before":{"enabled":false,"choice":null}},
                {"botId":"bot-b","ok":false,"code":"bot_voice_conflict"}]}""",
            "/mexerica-voice/bots/bot-b/settings/readAloud" to """{"view":{"value":{"enabled":false,"choice":{"provider":"device"}},"revision":"r-b2","inherited":false},
                "before":{"enabled":true,"choice":{"provider":"device"}}}""",
            "/mexerica-voice/keys" to """{"keys":[{"provider":"openai","last4":"7Q2K","status":"ok","checkedAt":"2026-12-19T12:00:00Z"}]}""",
            "/mexerica-voice/speech/voices" to """{"voices":{"openai":{"models":["gpt-4o-mini-tts"],"voices":["alloy","coral"],"chosen":{"model":"gpt-4o-mini-tts","voice":"coral"}}}}""",
            "/mexerica-voice/realtime/openai/options" to """{"options":{"provider":"openai","models":["gpt-realtime"],"defaultModel":"gpt-realtime","voices":["marin","cedar"],"defaultVoice":"marin"}}""",
            "/agent/mexerica-transcription/capabilities" to """{"transcription":{"version":1,"media":["audio","video"],"contacts":["all"],
                "defaults":{"audio":true,"video":true,"contacts":"all"},"personalKey":true,"managed":true,"overage":false}}""",
            "/agent/mexerica-transcription/usage" to """{"usage":{"month":"2026-12","usedMinutes":252,"reservedMinutes":0,"limitMinutes":600},
                "translation":{"month":"2026-12","usedChars":12400,"reservedChars":0,"limitChars":50000}}""",
            "/agent/mexerica-transcription/keys" to """{"keys":[]}""",
        )
    }
}
