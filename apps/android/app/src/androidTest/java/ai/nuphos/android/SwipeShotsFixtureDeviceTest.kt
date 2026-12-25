package ai.nuphos.android

import android.content.Context
import android.content.ContextWrapper
import android.content.res.Configuration
import android.graphics.Bitmap
import android.os.LocaleList
import androidx.activity.ComponentActivity
import androidx.compose.material3.Text
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.MutableState
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import ai.nuphos.android.data.Http
import ai.nuphos.android.model.NuphosUser
import ai.nuphos.android.model.Team
import ai.nuphos.android.mexerica.ConversationSwipePreference
import ai.nuphos.android.session.AgentStore
import ai.nuphos.android.session.AiAccess
import ai.nuphos.android.session.AuthSession
import ai.nuphos.android.ui.LocalAgentStore
import ai.nuphos.android.ui.LocalAuthSession
import ai.nuphos.android.ui.chats.ChatsPage
import ai.nuphos.android.ui.profile.ProfileSheet
import ai.nuphos.android.ui.theme.NuphosTheme
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.cancel
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.util.Locale
import java.util.concurrent.CopyOnWriteArrayList

/**
 * MEP-1354: the configurable swipe actions on the Bots list and Account -> Swipe actions, in
 * Brazilian Portuguese, light and dark, against synthetic fixtures only. Run with `-e shots true`
 * to write PNGs under the app's external files directory; the same assertions run either way.
 */
@RunWith(AndroidJUnit4::class)
class SwipeShotsFixtureDeviceTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    private val token = "synthetic-swipe-shots"
    private val team = Team("aaaaaaaaaaaaaaaaaaaaaaaa", "Loja da Ana")
    private val writes = CopyOnWriteArrayList<String>()
    private val originals = mutableMapOf<String, OkHttpClient>()
    private lateinit var store: AgentStore
    private lateinit var target: Context
    private lateinit var localized: Context
    private lateinit var displayContext: Context
    private lateinit var auth: AuthSession
    private var savedAccess: Any? = null

    private val style get() = InstrumentationRegistry.getArguments().getString("style") ?: "claro"
    private val dark get() = style == "escuro"
    private val shots get() = InstrumentationRegistry.getArguments().getString("shots") == "true"

    private fun chat(id: String, title: String, bot: String, avatar: String, at: String, preview: String) =
        """{"sessionId":"$id","title":"$title","kind":"channel","lastActiveAt":"$at","isOwner":true,"readOnly":false,""" +
            """"faces":[{"id":"$bot","name":"$title","agent":{"avatar":"$avatar","provider":"claude-code"}}],""" +
            """"lastMessage":{"text":"$preview","from":"$title"}}"""

    private fun bot(id: String, title: String, avatar: String, at: String) =
        """{"sessionId":"$id","title":"$title","avatar":"$avatar","agentRuntime":"claude-code","lastActiveAt":"$at",""" +
            """"isOwner":true,"canManage":true,"readOnly":false}"""

    private val chats = listOf(
        chat("chat-bling", "Bling Pedidos", "bling", "02-vermeer", "2026-12-11T13:00:00Z", "Pedido 4821 conferido e enviado"),
        chat("chat-titatinos", "Titatinos", "titatinos", "05-rembrandt", "2026-12-11T12:43:00Z", "Resumo do dia pronto"),
        chat("chat-estoque", "Estoque", "estoque", "03-monet", "2026-12-11T12:26:00Z", "3 itens abaixo do mínimo"),
    ).joinToString(",")

    private val bots = listOf(
        bot("bling", "Bling Pedidos", "02-vermeer", "2026-12-11T13:00:00Z"),
        bot("titatinos", "Titatinos", "05-rembrandt", "2026-12-11T12:43:00Z"),
        bot("estoque", "Estoque", "03-monet", "2026-12-11T12:26:00Z"),
    ).joinToString(",")

    @Suppress("UNCHECKED_CAST") private fun access() = AiAccess::class.java.getDeclaredField("state")
        .also { it.isAccessible = true }.get(AiAccess) as MutableState<Any?>

    @Before fun before() {
        val inst = InstrumentationRegistry.getInstrumentation()
        target = inst.targetContext
        localized = target.createConfigurationContext(Configuration(target.resources.configuration).apply {
            setLocales(LocaleList.forLanguageTags("pt-BR"))
        })
        displayContext = object : ContextWrapper(localized) {
            override fun getApplicationContext(): Context = target.applicationContext
        }
        clearSwipePreference()
        val context = object : ContextWrapper(target) {
            override fun getSharedPreferences(name: String, mode: Int) =
                super.getSharedPreferences("swipe-shots-$name", mode)
        }
        val client = OkHttpClient.Builder().addInterceptor { chain ->
            val request = chain.request()
            val path = request.url.encodedPath
            if (request.method != "GET") writes += "${request.method} $path"
            val body = when {
                request.method == "GET" && path.endsWith("/agent-runtimes") ->
                    """{"runtimes":[{"id":"r1","provider":"codex","label":"Synthetic runtime","status":"active","kind":"managed"}]}"""
                path.endsWith("/favorites") -> """{"entries":[],"revision":0}"""
                path == "/agent/conversations" && request.url.queryParameter("kind") == "channel" ->
                    if (request.url.queryParameter("scope") == "mine") """{"conversations":[$chats],"hasMore":false}"""
                    else """{"conversations":[],"hasMore":false}"""
                path == "/agent/conversations" -> """{"conversations":[$bots],"hasMore":false}"""
                else -> "{}"
            }
            Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(200).message("fixture")
                .body(body.toResponseBody(Http.jsonMedia)).build()
        }.build()
        for (name in listOf("client", "chatClient")) {
            val field = Http::class.java.getDeclaredField(name).also { it.isAccessible = true }
            originals[name] = field.get(null) as OkHttpClient
            field.set(null, client)
        }
        val app = target.applicationContext as NuphosApplication
        auth = AuthSession(app, app.tokenStore)
        AuthSession::class.java.getDeclaredField("token").also { it.isAccessible = true }.set(auth, token)
        @Suppress("UNCHECKED_CAST")
        val state = AuthSession::class.java.getDeclaredField("state\$delegate")
            .also { it.isAccessible = true }.get(auth) as MutableState<Any>
        state.value = AuthSession.State.SignedIn(NuphosUser.preview)
        inst.runOnMainSync {
            savedAccess = access().value
            AiAccess.activate(token); AiAccess.grant(token)
            store = AgentStore(token, context)
            store.acceptMemberships(listOf(team), team.id)
        }
    }

    @After fun after() {
        (AuthSession::class.java.getDeclaredField("scope").also { it.isAccessible = true }
            .get(auth) as CoroutineScope).cancel()
        InstrumentationRegistry.getInstrumentation().runOnMainSync {
            if (::store.isInitialized) store.disposeForConsent()
            access().value = savedAccess
        }
        originals.forEach { (name, client) ->
            Http::class.java.getDeclaredField(name).also { it.isAccessible = true }.set(null, client)
        }
        clearSwipePreference()
    }

    private fun clearSwipePreference() {
        target.getSharedPreferences("mexerica_swipe", Context.MODE_PRIVATE).edit().clear().commit()
        resetSwipePreference()
    }

    private fun setSwipePreference(leading: String? = null, trailing: String? = null, fullSwipe: Boolean = false) {
        val edit = target.getSharedPreferences("mexerica_swipe", Context.MODE_PRIVATE).edit().clear()
        if (leading != null) edit.putString("leading", leading)
        if (trailing != null) edit.putString("trailing", trailing)
        edit.putBoolean("fullSwipe", fullSwipe).commit()
        resetSwipePreference()
    }

    private fun resetSwipePreference() {
        ConversationSwipePreference::class.java.getDeclaredField("instance")
            .also { it.isAccessible = true }.set(null, null)
    }

    @androidx.compose.runtime.Composable
    private fun BaseLocals(content: @androidx.compose.runtime.Composable () -> Unit) {
        CompositionLocalProvider(LocalContext provides displayContext, LocalResources provides localized.resources,
            LocalConfiguration provides localized.resources.configuration) {
            NuphosTheme(darkTheme = dark) { content() }
        }
    }

    private fun renderChats() {
        compose.setContent {
            BaseLocals {
                CompositionLocalProvider(LocalAgentStore provides store, LocalAuthSession provides auth) {
                    val nav = rememberNavController()
                    NavHost(nav, startDestination = "list") {
                        composable("list") { ChatsPage(nav) }
                        composable("channel/{id}") { entry -> Text("Opened ${entry.arguments?.getString("id")}") }
                        composable("conversation/{id}") { entry -> Text("Conversation ${entry.arguments?.getString("id")}") }
                    }
                }
            }
        }
        compose.runOnIdle { store.refresh() }
    }

    private fun renderProfile() {
        compose.setContent {
            BaseLocals {
                CompositionLocalProvider(LocalAuthSession provides auth) {
                    ProfileSheet(NuphosUser.preview, onDismiss = {})
                }
            }
        }
    }

    private fun waitRow() {
        compose.waitUntil(8_000) { compose.onAllNodesWithTag("chat-row:chat-bling").fetchSemanticsNodes().isNotEmpty() }
        compose.waitUntil(8_000) { store.botRow("bling") != null }
    }

    private fun waitTag(tag: String) =
        compose.waitUntil(8_000) { compose.onAllNodesWithTag(tag).fetchSemanticsNodes().isNotEmpty() }

    private fun waitText(text: String) =
        compose.waitUntil(8_000) { compose.onAllNodesWithText(text).fetchSemanticsNodes().isNotEmpty() }

    @Test fun swipeSettingsShowTheDefaults() {
        setSwipePreference()
        renderProfile()
        waitTag("settings-conversation")
        compose.onNodeWithTag("settings-conversation").performScrollTo().performClick()
        waitTag("mexerica-swipe-full")
        compose.onNodeWithTag("mexerica-swipe-full").performScrollTo()
        compose.waitForIdle()
        compose.onNodeWithTag("profile-header-Ações ao deslizar").assertIsDisplayed()
        compose.onNodeWithText("Deslizar para a direita").assertExists()
        compose.onNodeWithText("Deslizar para a esquerda").assertExists()
        compose.onNodeWithText("Deslizar por completo").assertExists()
        compose.onNodeWithText("Fixar").assertExists()
        compose.onNodeWithText("Arquivar").assertExists()
        compose.onNodeWithText("Na lista de Bots, deslize até o fim para fazer a ação sem tocar no botão. Arquivar um Bot ainda pede confirmação.").assertExists()
        compose.onNodeWithTag("mexerica-swipe-full").assertIsOff()
        capture("deslizar-ajustes")
    }

    @Test fun swipingRightShowsPinByDefault() {
        setSwipePreference()
        renderChats()
        waitRow()
        compose.onNodeWithTag("bot-swipe:chat-bling").performTouchInput {
            swipeRight(startX = left + 20f, endX = left + 220f)
        }
        waitTag("swipe-pin:chat-bling")
        compose.onNodeWithTag("swipe-pin:chat-bling").assertTextEquals("Fixar")
        compose.onNodeWithTag("swipe-archive:chat-bling").assertDoesNotExist()
        settledShot("deslizar-fixar")
    }

    @Test fun swipingLeftShowsArchiveByDefault() {
        setSwipePreference()
        renderChats()
        waitRow()
        compose.onNodeWithTag("bot-swipe:chat-bling").performTouchInput {
            swipeLeft(startX = right - 20f, endX = right - 220f)
        }
        waitTag("swipe-archive:chat-bling")
        compose.onNodeWithTag("swipe-archive:chat-bling").assertTextEquals("Arquivar")
        compose.onNodeWithTag("swipe-pin:chat-bling").assertDoesNotExist()
        settledShot("deslizar-arquivar")
    }

    @Test fun fullSwipeToArchiveABotAsksFirst() {
        setSwipePreference(leading = "pin", trailing = "archive", fullSwipe = true)
        renderChats()
        waitRow()
        compose.onNodeWithTag("bot-swipe:chat-bling").performTouchInput {
            swipeLeft(startX = right - 5f, endX = left + 5f, durationMillis = 120)
        }
        waitText("Arquivar Bot?")
        compose.onNodeWithText("Arquivar Bot?").assertExists()
        compose.onNodeWithText("Arquivar").assertExists()
        compose.onNodeWithText("Cancelar").assertExists()
        settledShot("deslizar-completo-confirmacao")
        assertTrue("A full swipe alone sends nothing", writes.isEmpty())
        compose.onNodeWithText("Cancelar").performClick()
        compose.waitUntil(5_000) { compose.onAllNodesWithText("Arquivar Bot?").fetchSemanticsNodes().isEmpty() }
        assertTrue("Cancelling archives nothing", writes.isEmpty())
        compose.onNodeWithTag("chat-row:chat-bling").assertExists()
    }

    @Test fun swappedLeadingEdgeShowsArchiveInsteadOfPin() {
        setSwipePreference(leading = "archive", trailing = "none", fullSwipe = false)
        renderChats()
        waitRow()
        compose.onNodeWithTag("bot-swipe:chat-bling").performTouchInput {
            swipeRight(startX = left + 20f, endX = left + 220f)
        }
        waitTag("swipe-archive:chat-bling")
        compose.onNodeWithTag("swipe-archive:chat-bling").assertTextEquals("Arquivar")
        compose.onNodeWithTag("swipe-pin:chat-bling").assertDoesNotExist()
    }

    @Test fun swappedTrailingEdgeShowsPinInsteadOfArchive() {
        setSwipePreference(leading = "none", trailing = "pin", fullSwipe = false)
        renderChats()
        waitRow()
        compose.onNodeWithTag("bot-swipe:chat-bling").performTouchInput {
            swipeLeft(startX = right - 20f, endX = right - 220f)
        }
        waitTag("swipe-pin:chat-bling")
        compose.onNodeWithTag("swipe-pin:chat-bling").assertTextEquals("Fixar")
        compose.onNodeWithTag("swipe-archive:chat-bling").assertDoesNotExist()
    }

    private fun settledShot(name: String) {
        compose.waitForIdle()
        capture(name)
    }

    /** Saved under the app's external files, `mepo532/<name>-<claro|escuro>.png`, when `-e shots true`. */
    private fun capture(name: String) {
        if (!shots) return
        val inst = InstrumentationRegistry.getInstrumentation()
        inst.waitForIdleSync()
        Thread.sleep(350)
        val image = inst.uiAutomation.takeScreenshot() ?: error("Screenshot unavailable")
        val directory = File(target.getExternalFilesDir(null), "mepo532").apply { mkdirs() }
        File(directory, "$name-$style.png").outputStream().use {
            check(image.compress(Bitmap.CompressFormat.PNG, 100, it))
        }
        image.recycle()
    }
}
