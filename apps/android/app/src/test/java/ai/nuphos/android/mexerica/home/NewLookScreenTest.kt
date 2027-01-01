package ai.nuphos.android.mexerica.home

import ai.nuphos.android.R
import ai.nuphos.android.NuphosApplication
import ai.nuphos.android.data.ConnectorApi
import ai.nuphos.android.data.Http
import ai.nuphos.android.data.TokenStore
import ai.nuphos.android.model.NuphosUser
import ai.nuphos.android.model.Team
import ai.nuphos.android.model.Words
import ai.nuphos.android.session.AgentStore
import ai.nuphos.android.session.AiAccess
import ai.nuphos.android.session.AuthSession
import ai.nuphos.android.session.ConnectorsStore
import ai.nuphos.android.session.IncomingShares
import ai.nuphos.android.session.PlansStore
import ai.nuphos.android.mexerica.settings.AppAppearance
import ai.nuphos.android.mexerica.settings.SettingsMode
import ai.nuphos.android.mexerica.settings.SettingsPage
import ai.nuphos.android.mexerica.voice.LiveCallStripBody
import ai.nuphos.android.ui.LocalAgentStore
import ai.nuphos.android.ui.LocalAuthSession
import ai.nuphos.android.ui.LocalConnectorsStore
import ai.nuphos.android.ui.LocalPlansStore
import ai.nuphos.android.ui.home.HomeScreen
import ai.nuphos.android.ui.profile.ProfileContent
import ai.nuphos.android.ui.theme.NuphosTheme
import android.content.Context
import android.content.ContextWrapper
import android.graphics.Bitmap
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import androidx.navigation.compose.rememberNavController
import androidx.test.core.app.ApplicationProvider
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File
import java.time.Instant

/**
 * The phone's five tabs on a made-up workspace, light and dark: Bots with Berga and the pinned squares, the Inbox,
 * the jobs by state and by project, Search and Areas. `NEW_LOOK_SHOTS_DIR` also saves each screen as a picture.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36], application = android.app.Application::class, qualifiers = "pt-rBR-w411dp-h860dp-xhdpi")
class NewLookScreenTest {
    @get:Rule val compose = createComposeRule()
    private val originals = mutableMapOf<String, OkHttpClient>()
    private val token = "new-look-fixture"
    private val team = Team("64b5f1c2e4b0a1d2c3e4f5a6", "Pomar", role = "ADMINISTRATOR", isOwner = true)
    private val user = NuphosUser(id = "fixture-user", email = "nina@example.test", name = "Nina Prado")
    private val shop = "0f8b2c1e-5d1a-4c3b-9a55-1b2c3d4e5f60"
    private val site = "1f8b2c1e-5d1a-4c3b-9a55-1b2c3d4e5f61"

    private fun ago(minutes: Long) = Instant.now().minusSeconds(minutes * 60).toString()

    private data class Fixture(val id: String, val name: String, val avatar: String, val text: String, val minutes: Long, val unread: Boolean = false, val works: Boolean = false)

    private val bots = listOf(
        Fixture("notas", "Fiscal", "notinha", "Emitindo as notas de hoje", 1, works = true),
        Fixture("loja", "Loja", "shopequi", "O estoque do site foi atualizado.", 6, unread = true),
        Fixture("agenda", "Agenda", "pautinha", "Reunião marcada para terça, às 10h.", 34),
        Fixture("contas", "Contas", "contamora", "Fechei o mês de novembro.", 190),
    )

    private fun botRows() = bots.joinToString(",") {
        val turn = if (it.works) ""","runtimeState":{"state":"active","phase":"working"}""" else ""
        """{"sessionId":"bot-${it.id}","teamId":"${team.id}","title":"${it.name}","isOwner":true,"avatar":"${it.avatar}","agentRuntime":"claude-code","lastActiveAt":"${ago(it.minutes)}"$turn}"""
    }

    private fun channelRows() = bots.joinToString(",") {
        """{"sessionId":"chat-${it.id}","teamId":"${team.id}","title":"${it.name}","kind":"channel","botId":"bot-${it.id}","isOwner":true,"messageCount":2,"lastActiveAt":"${ago(it.minutes)}","unread":${it.unread},"faces":[{"id":"bot-${it.id}","name":"${it.name}","agent":{"avatar":"${it.avatar}","provider":"claude-code"}}],"lastMessage":{"text":"${it.text}","mine":false}}"""
    }

    private fun jobRows(): String {
        fun job(id: String, title: String, minutes: Long, more: String = "") =
            """{"sessionId":"$id","teamId":"${team.id}","title":"$title","isOwner":true,"messageCount":3,"agentRuntime":"claude-code","lastActiveAt":"${ago(minutes)}"$more}"""
        val running = ""","runtimeState":{"schemaVersion":2,"state":"active","phase":"working","epoch":"e","revision":1}"""
        return listOf(
            job("job-fotos", "Trocar as fotos do catálogo", 2, "$running,\"mexericaProjectId\":\"$shop\""),
            job("job-frete", "Rever a tabela de frete", 9, ""","mexericaProjectId":"$shop",${question("Qual transportadora vale para o Sul?", "Correios", "Jadlog", 9)}"""),
            job("job-capa", "Nova capa do site", 50, ""","mexericaProjectId":"$site""""),
            job("job-ata", "Resumo da reunião", 300),
        ).joinToString(",")
    }

    private fun question(text: String, first: String, second: String, minutes: Long) =
        """"inputRequests":[{"id":"q-1","category":"decision","question":"$text","options":["$first","$second"],"askedAt":"${ago(minutes)}"}]"""

    @Before fun serve() {
        val client = OkHttpClient.Builder().addInterceptor { chain ->
            val url = chain.request().url
            val path = url.encodedPath
            fun list(rows: String) = """{"conversations":[$rows],"hasMore":false}"""
            val body = when {
                path.endsWith("/agent-runtimes") -> """{"runtimes":[{"id":"r1","provider":"claude-code","label":"Computador","status":"active","kind":"managed"}]}"""
                path.endsWith("/favorites") -> """{"revision":1,"entries":[{"label":"Fiscal","href":"/teams/${team.id}/agent/chat-notas"},{"label":"Loja","href":"/teams/${team.id}/agent/chat-loja"}]}"""
                path.endsWith("/mexerica-home/capabilities") -> """{"botSections":1,"automationCalendar":1}"""
                path.endsWith("/mexerica-home/bot-sections") || path.endsWith("/mexerica-home/sections") ->
                    """{"revision":1,"sections":[{"id":"vendas","name":"Vendas","collapsed":false,"sessionIds":["chat-loja","chat-notas"]}]}"""
                path.endsWith("/mexerica-projects/capabilities") -> """{"projects":1}"""
                path.endsWith("/mexerica-projects") -> """{"projects":[${project(shop, "Loja virtual", "loja")},${project(site, "Site novo", "site")}]}"""
                path.endsWith("/berga/capabilities") -> """{"berga":1}"""
                path.endsWith("/berga/tower") -> """{"items":[],"requests":[],"proposals":[{"id":"p1","name":"Entregas","role":"Acompanha os pedidos a caminho","kind":"create"}]}"""
                path == "/agent/conversations" && url.queryParameter("kind") == "channel" ->
                    list(if (url.queryParameter("scope") == "mine") channelRows() else "")
                path == "/agent/conversations" && url.queryParameter("bots") == "true" -> list(botRows())
                path == "/agent/conversations" && url.queryParameter("sort") == "archived" -> list("")
                path == "/agent/conversations" -> list(jobRows() + "," + botRows())
                else -> "{}"
            }
            Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(200).message("fixture").body(body.toResponseBody(Http.jsonMedia)).build()
        }.build()
        for (name in listOf("client", "chatClient")) {
            val field = Http::class.java.getDeclaredField(name).also { it.isAccessible = true }
            originals[name] = field.get(null) as OkHttpClient
            field.set(null, client)
        }
    }

    private fun project(id: String, name: String, folder: String) =
        """{"id":"$id","name":"$name","folder":"Mexerica/$folder","repos":[],"visibility":"team","canEdit":true,"revision":1}"""

    @After fun restore() {
        Words.context = null
        originals.forEach { (name, client) -> Http::class.java.getDeclaredField(name).also { it.isAccessible = true }.set(null, client) }
    }

    /** An app object that is never started, with what Home reads from it. */
    private fun shell(context: Context, auth: AuthSession): Context {
        val app = NuphosApplication()
        ContextWrapper::class.java.getDeclaredMethod("attachBaseContext", Context::class.java).apply { isAccessible = true }.invoke(app, context.applicationContext)
        fun set(name: String, value: Any) = NuphosApplication::class.java.getDeclaredField(name).also { it.isAccessible = true }.set(app, value)
        set("authSession", auth)
        set("incomingShares", IncomingShares())
        set("localNotifications", ai.nuphos.android.notifications.LocalNotifications(app, { user.id }, { true }))
        return object : ContextWrapper(context) {
            override fun getApplicationContext() = app
        }
    }

    private fun page(dark: Boolean, content: @Composable () -> Unit) = compose.setContent {
        NuphosTheme(darkTheme = dark) { Surface(Modifier.fillMaxSize().testTag("page"), color = MaterialTheme.colorScheme.background) { content() } }
    }

    private fun signedIn(context: android.app.Application): AuthSession {
        AiAccess.activate(token)
        AiAccess.grant(token)
        return AuthSession(context, TokenStore(context)).also { it.adoptSynthetic(token, user) }
    }

    private fun home(dark: Boolean) {
        val context = ApplicationProvider.getApplicationContext<android.app.Application>()
        val auth = signedIn(context)
        val store = AgentStore(token, context)
        store.acceptMemberships(listOf(team), team.id)
        page(dark) {
            val outer = LocalContext.current
            // The app sets this when it starts: the states' names in the phone's language.
            remember(outer) { Words.context = outer; outer }
            CompositionLocalProvider(LocalAgentStore provides store, LocalAuthSession provides auth, LocalPlansStore provides remember { PlansStore(token) },
                LocalConnectorsStore provides remember { ConnectorsStore(ConnectorApi(token)) }, LocalContext provides remember(outer) { shell(outer, auth) }) {
                Box(Modifier.fillMaxSize()) { HomeScreen(user, rememberNavController()) }
            }
        }
        waitTag("chat-row:chat-loja")
        waitTag("berga-row")
    }

    private fun waitTag(tag: String) = compose.waitUntil(20_000) { compose.onAllNodesWithTag(tag, useUnmergedTree = true).fetchSemanticsNodes().isNotEmpty() }
    private fun waitText(text: String) = compose.waitUntil(20_000) { compose.onAllNodesWithText(text, substring = true).fetchSemanticsNodes().isNotEmpty() }

    private fun shot(name: String, dark: Boolean) {
        compose.waitForIdle()
        val dir = System.getenv("NEW_LOOK_SHOTS_DIR") ?: return
        File(dir).mkdirs()
        File(dir, "$name-${if (dark) "escuro" else "claro"}.png").outputStream().use {
            compose.onNodeWithTag("page").captureToImage().asAndroidBitmap().compress(Bitmap.CompressFormat.PNG, 100, it)
        }
    }

    private fun tabs(dark: Boolean) {
        home(dark)
        // A pinned Bot is a square on top and keeps its row below.
        compose.onNodeWithTag("pinned-bot:chat-notas").assertIsDisplayed()
        compose.onNodeWithTag("chat-row:chat-notas").assertExists()
        shot("bots", dark)

        compose.onNodeWithTag("home-tab-inbox").performClick()
        waitText("Qual transportadora vale para o Sul?")
        compose.onNodeWithTag("home-tab-inbox").assertIsSelected()
        waitTag("inbox-proposal")
        shot("caixa", dark)

        compose.onNodeWithTag("home-tab-agent").performClick()
        waitTag("conversation-row:job-fotos")
        shot("trabalhos", dark)
        compose.onNodeWithTag("task-state:job-frete", useUnmergedTree = true).assertExists()
        compose.onNodeWithTag("task-state:job-fotos", useUnmergedTree = true).assertExists()
        compose.onNodeWithTag("work-grouping").performClick()
        compose.onNodeWithTag("work-grouping:Project").performClick()
        waitText("Loja virtual")
        shot("trabalhos-projeto", dark)

        compose.onNodeWithTag("home-tab-search").performClick()
        compose.onNodeWithTag("home-tab-search").assertIsSelected()
        shot("buscar", dark)
        compose.onNode(hasSetTextAction()).performTextInput("loja")
        waitText("Loja virtual")
        shot("buscar-resultado", dark)

        compose.onNodeWithTag("home-tab-areas").performClick()
        waitTag("home-runtimes")
        shot("areas", dark)
    }

    @Test fun tabsLight() = tabs(false)
    @Test fun tabsDark() = tabs(true)

    private fun settings(dark: Boolean) {
        var opened: SettingsPage? by mutableStateOf(null)
        val auth = signedIn(ApplicationProvider.getApplicationContext())
        page(dark) {
            CompositionLocalProvider(LocalAuthSession provides auth) {
                ProfileContent(
                    canWithdraw = true, consentBusy = false, consentError = null, onDevices = {}, onTwoFactor = {}, onPrivacy = {}, onWithdraw = {}, onDeletion = {},
                    voiceSettings = {}, conversationSettings = {}, onConnectors = {}, onVault = {}, onAbout = {}, workspaceSettings = {}, page = opened, onPage = { opened = it },
                )
            }
        }
        compose.onNodeWithTag("settings-search").assertIsDisplayed()
        shot("ajustes", dark)
        compose.onNode(hasSetTextAction()).performTextInput("idioma")
        compose.onAllNodesWithTag("settings-vault").assertCountEquals(0)
        compose.onNodeWithTag("settings-appearance").performClick()
        compose.onNodeWithTag("settings-theme-dark").performClick()
        assertEquals(AppAppearance.Dark, AppAppearance.current(ApplicationProvider.getApplicationContext()))
        compose.onNodeWithTag("settings-language").assertExists()
        shot("ajustes-aparencia", dark)
    }

    @Test fun simpleHidesTheLessUsedSettingsAndTheSearchFindsThem() {
        var opened: SettingsPage? by mutableStateOf(null)
        var found by mutableStateOf(false)
        val auth = signedIn(ApplicationProvider.getApplicationContext())
        page(false) {
            CompositionLocalProvider(LocalAuthSession provides auth) {
                ProfileContent(
                    canWithdraw = true, consentBusy = false, consentError = null, onDevices = {}, onTwoFactor = {}, onPrivacy = {}, onWithdraw = {}, onDeletion = {},
                    voiceSettings = {}, onOutsideCheck = {}, page = opened, onPage = { opened = it }, whole = found, onFound = { found = it },
                )
            }
        }
        val check = ApplicationProvider.getApplicationContext<android.content.Context>().getString(R.string.mexerica_outside_check_title)
        compose.onNodeWithTag("settings-security").performScrollTo().performClick()
        compose.onAllNodesWithText(check).assertCountEquals(0)
        compose.onNodeWithTag("settings-more").performScrollTo().performClick()
        compose.onNodeWithText(check).assertExists()

        opened = null
        compose.onNode(hasSetTextAction()).performTextInput(check)
        compose.onNodeWithTag("settings-security").performClick()
        compose.onNodeWithText(check).assertExists()

        opened = null
        SettingsMode.set(true)
        found = false
        compose.onNodeWithTag("settings-security").performScrollTo().performClick()
        compose.onNodeWithText(check).assertExists()
        SettingsMode.set(false)
    }

    @Test fun settingsLight() = settings(false)
    @Test fun settingsDark() = settings(true)

    private fun strip(dark: Boolean) {
        var muted = 0
        var closed = 0
        var adjusted = 0
        // The wave never rests while someone speaks, so the clock is moved by hand.
        compose.mainClock.autoAdvance = false
        page(dark) {
            Column {
                LiveCallStripBody("Loja está falando", failed = false, ended = false, moving = true, muted = false, seconds = 42, note = null,
                    onMute = { muted++ }, onClose = { closed++ }, onAdjust = { adjusted++ })
            }
        }
        compose.mainClock.advanceTimeBy(500)
        compose.onNodeWithText("Loja está falando").assertIsDisplayed()
        shot("voz", dark)
        compose.onNodeWithTag("mexerica-live-mute").performClick()
        compose.onNodeWithTag("mexerica-live-hang-up").performClick()
        compose.onNodeWithTag("mexerica-live-voice-and-pace").performClick()
        assertEquals(1 to 1, muted to closed)
        assertEquals(1, adjusted)
    }

    /** At 320 dp and 200% the words of who speaks pushed "Voice and pace" off the screen. */
    @Test @Config(qualifiers = "pt-rBR-w320dp-h640dp-xhdpi") fun stripWithTheLargestTextOnANarrowPhone() {
        compose.mainClock.autoAdvance = false
        page(false) {
            CompositionLocalProvider(LocalDensity provides Density(LocalDensity.current.density, 2f)) {
                Column {
                    LiveCallStripBody("Loja está falando", failed = false, ended = false, moving = true, muted = false, seconds = 42, note = null,
                        onMute = {}, onClose = {}, onAdjust = {})
                }
            }
        }
        compose.mainClock.advanceTimeBy(500)
        shot("voz-letra-200-estreito", false)
        fun bounds(tag: String) = compose.onNodeWithTag(tag).getUnclippedBoundsInRoot()
        assertTrue(bounds("mexerica-live-call-strip").bottom <= 640.dp)
        assertTrue(bounds("mexerica-live-mute").top >= bounds("mexerica-live-call-status").bottom)
        assertTrue(bounds("mexerica-live-hang-up").right <= 320.dp)
        compose.onNodeWithTag("mexerica-live-voice-and-pace").assertIsDisplayed()
    }

    @Test fun stripLight() = strip(false)
    @Test fun stripDark() = strip(true)
}
