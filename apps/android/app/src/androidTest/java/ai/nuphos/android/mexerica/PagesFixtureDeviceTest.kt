package ai.nuphos.android.mexerica

import ai.nuphos.android.NuphosApplication
import ai.nuphos.android.data.AccountApi
import ai.nuphos.android.data.Http
import ai.nuphos.android.data.TokenStore
import ai.nuphos.android.mexerica.pages.MyPages
import ai.nuphos.android.mexerica.pages.PagesApi
import ai.nuphos.android.model.Team
import ai.nuphos.android.session.AgentStore
import ai.nuphos.android.session.AiAccess
import ai.nuphos.android.session.AuthSession
import ai.nuphos.android.ui.LocalAgentStore
import ai.nuphos.android.ui.LocalAuthSession
import ai.nuphos.android.ui.chat.ConversationScreen
import ai.nuphos.android.ui.chats.ChannelScreen
import ai.nuphos.android.ui.theme.NuphosTheme
import android.content.Context
import android.content.ContextWrapper
import android.graphics.Bitmap
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.MutableState
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.navigation.compose.rememberNavController
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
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
import java.io.File
import java.security.MessageDigest
import java.util.concurrent.CopyOnWriteArrayList

/**
 * A Bot's page published, updated and shared from its card in the chat, and My pages, over a fake server
 * with synthetic data. The pictures are written only when the run hands an output directory.
 */
@RunWith(AndroidJUnit4::class)
class PagesFixtureDeviceTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()
    private val inst = InstrumentationRegistry.getInstrumentation()
    private val token = "synthetic-pages"
    private val team = Team("aaaaaaaaaaaaaaaaaaaaaaaa", "Padaria Exemplo")
    private lateinit var store: AgentStore
    private lateinit var auth: AuthSession
    private lateinit var tokens: TokenStore
    private lateinit var original: OkHttpClient
    private var savedAccess: Any? = null
    private val posts = CopyOnWriteArrayList<String>()
    @Volatile private var online = "null"
    @Volatile private var pages = ""
    @Volatile private var listFails = false

    @Suppress("UNCHECKED_CAST") private fun access() = AiAccess::class.java.getDeclaredField("state")
        .also { it.isAccessible = true }.get(AiAccess) as MutableState<Any?>

    private val html = "<!doctype html><html><body><h1>Cardápio de Natal</h1><p>Encomendas até 23 de dezembro.</p></body></html>"
    private val sha256 = MessageDigest.getInstance("SHA-256").digest(html.toByteArray()).joinToString("") { "%02x".format(it) }
    private val asked = "Monte uma página com o cardápio de Natal."
    private val reply = "A página do cardápio está pronta."

    private val chat = """{"sessionId":"chat-1","kind":"channel","title":"Lia","isOwner":true,"transcriptUpdatedAt":"t","messageCount":2,"activitySeq":2,"readSeq":2,
        "faces":[{"id":"bot-1","name":"Lia","agent":{"avatar":"05-rembrandt"}}],"messages":[
        {"id":"u","role":"user","metadata":{"version":1,"sender":{"type":"user","id":"viewer","displayName":"Ana"},"sentAt":"2026-12-20T12:55:00Z"},"parts":[{"type":"text","text":"$asked"}]},
        {"id":"a","role":"user","metadata":{"version":1,"sender":{"type":"agent","id":"bot-1","displayName":"Lia"},"sourceSessionId":"bot-1","sentAt":"2026-12-20T12:56:00Z"},"parts":[{"type":"text","text":"$reply"}]}]}"""
    private val bot = """{"sessionId":"bot-1","title":"Lia","avatar":"05-rembrandt","isOwner":true,"canManage":true,"readOnly":false,"messages":[
        {"id":"t-u","role":"user","parts":[{"type":"text","text":"$asked"}]},
        {"id":"t-a","role":"assistant","parts":[
          {"type":"tool-render_artifact","toolCallId":"t-art","state":"output-available","completedAt":1797771330000,
           "input":{"label":"Cardápio","artifactId":"cardapio","title":"Cardápio de Natal","kind":"html","content":"$html"},
           "output":{"artifactId":"cardapio","title":"Cardápio de Natal","kind":"html","drive":{"botId":"bot-1"}}},
          {"type":"text","text":"$reply"}]}],
        "runtimeState":{"schemaVersion":2,"state":"idle","phase":"idle","actions":{"send":true}}}"""

    private fun page(id: String, slug: String, title: String, visibility: String, shows: Int, latest: Int) =
        """{"id":"$id","slug":"$slug","url":"https://$slug.mexerica.page/","title":"$title","visibility":"$visibility","version":1,"shows":$shows,
            "updatedAt":"2026-12-20T12:56:00Z","origin":{"sessionId":"bot-1","prototypeId":"$slug","latest":$latest}}"""

    private fun answer(method: String, path: String): String = when {
        path.endsWith("/agent/conversations/chat-1") -> chat
        path.endsWith("/agent/conversations/bot-1") -> bot
        path.endsWith("/agents") -> """{"agents":[{"sessionId":"bot-1","title":"Lia","avatar":"05-rembrandt","ownerId":"viewer"}]}"""
        path.endsWith("/ai-consent") -> """{"version":"${AccountApi.AI_CONSENT_VERSION}","accepted":true}"""
        path.endsWith("/auth/me") -> """{"id":"viewer","email":"ana@example.com","name":"Ana"}"""
        path.endsWith("/agent/conversations") -> """{"conversations":[{"sessionId":"bot-1","title":"Lia","avatar":"05-rembrandt","isOwner":true}],"hasMore":false}"""
        path.endsWith("/agent/triggers") -> "[]"
        path.endsWith("/resources") -> """{"resources":[]}"""
        path.endsWith("/read") -> """{"activitySeq":2,"readSeq":2,"unread":false}"""
        path.endsWith("/capabilities") -> """{"botStorage":true,"botPages":true,"botPagesAssemble":true}"""
        path.endsWith("/mexerica-storage/prototypes/cardapio") -> """{"versions":[{"version":2,"sha256":"$sha256"}]}"""
        path.endsWith("/versions/2/check") -> """{"missing":["https://fotos.example/natal.png","live_data"],"tooLarge":false}"""
        path.endsWith("/prototypes/cardapio") -> {
            if (method == "POST") online = page("p1", "cardapio", "Cardápio de Natal", "private", shows = 2, latest = 2)
            """{"used":3,"limit":10,"page":$online}"""
        }
        path.endsWith("/agent/mexerica-pages") -> """{"used":3,"limit":10,"renewsAt":"2027-01-01T03:00:00Z","pages":[$pages]}"""
        else -> "{}"
    }

    @Before fun before() {
        val target = inst.targetContext
        val field = Http::class.java.getDeclaredField("client").also { it.isAccessible = true }
        original = field.get(null) as OkHttpClient
        field.set(null, OkHttpClient.Builder().addInterceptor { chain ->
            val request = chain.request()
            val path = request.url.encodedPath
            if (request.method == "POST" && path.contains("mexerica-pages")) posts += path
            val body = answer(request.method, path)
            val refused = listFails && path.endsWith("/agent/mexerica-pages")
            Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(if (refused) 503 else 200).message("fixture")
                .body(body.toResponseBody(Http.jsonMedia)).build()
        }.build())
        val app = target.applicationContext as NuphosApplication
        val context = object : ContextWrapper(app) {
            override fun getApplicationContext(): Context = this
            override fun getSharedPreferences(name: String, mode: Int) = super.getSharedPreferences("pages_fixture_$name", mode)
        }
        tokens = TokenStore(context)
        tokens.write(token)
        inst.runOnMainSync { savedAccess = access().value; auth = AuthSession(app, tokens); auth.restore() }
        var ready = false
        repeat(100) { if (!ready) { inst.runOnMainSync { ready = auth.user != null && auth.aiAllowed }; Thread.sleep(50) } }
        assertTrue("The synthetic sign-in did not finish", ready)
        inst.runOnMainSync { store = AgentStore(token, context); store.acceptMemberships(listOf(team), team.id) }
    }

    @After fun after() {
        inst.runOnMainSync {
            if (::store.isInitialized) store.disposeForConsent()
            if (::auth.isInitialized) auth.signOut()
            access().value = savedAccess
        }
        if (::tokens.isInitialized) tokens.clear()
        Http::class.java.getDeclaredField("client").also { it.isAccessible = true }.set(null, original)
    }

    private fun show(content: @Composable () -> Unit) = compose.setContent {
        NuphosTheme {
            CompositionLocalProvider(LocalAgentStore provides store, LocalAuthSession provides auth) {
                Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background, content = content)
            }
        }
    }

    private fun waitFor(tag: String) = compose.waitUntil(15_000) { compose.onAllNodesWithTag(tag).fetchSemanticsNodes().isNotEmpty() }

    private fun tap(tag: String) {
        waitFor(tag)
        compose.onNodeWithTag(tag).performClick()
    }

    @Test fun theBotsChatPublishesAndSharesThePage() {
        show { ChannelScreen("chat-1", onBack = {}, onLink = {}) }
        waitFor("mexerica-page-publish")
        capture("card")
        tap("mexerica-page-publish")
        waitFor("mexerica-page-confirm")
        capture("card-publish")
        assertTrue(posts.isEmpty())
        tap("mexerica-page-confirm")
        waitFor("mexerica-page-share")
        compose.waitUntil(5_000) { compose.onAllNodesWithTag("mexerica-page-confirm").fetchSemanticsNodes().isEmpty() }
        assertEquals(listOf("/agent/mexerica-pages/bots/bot-1/prototypes/cardapio"), posts.toList())
        capture("card-published")
        tap("mexerica-page-share")
        waitFor("mexerica-pages-access-link")
        capture("card-share")
    }

    @Test fun theTaskUpdatesThePage() {
        online = page("p1", "cardapio", "Cardápio de Natal", "link", shows = 1, latest = 2)
        show { ConversationScreen("bot-1", fresh = false, onBack = {}, nav = rememberNavController()) }
        waitFor("mexerica-page-share")
        capture("card-outdated")
        tap("mexerica-page-publish")
        waitFor("mexerica-page-confirm")
        capture("card-update")
    }

    @Test fun myPagesShowsTheList() {
        pages = listOf(
            page("p1", "cardapio", "Cardápio de Natal", "link", shows = 1, latest = 2),
            page("p2", "orcamento-festa", "Orçamento da festa", "private", shows = 1, latest = 1),
        ).joinToString(",")
        myPages("mexerica-page-p2", "list")
    }

    @Test fun myPagesSaysThereIsNothingYet() = myPages("mexerica-pages-empty", "empty")

    @Test fun myPagesOffersToTryAgain() {
        listFails = true
        myPages("mexerica-pages-retry", "error")
    }

    private fun myPages(tag: String, name: String) {
        // The account sheet it opens in is already under the status bar.
        show { Box(Modifier.statusBarsPadding()) { MyPages(PagesApi(token), publishes = true) {} } }
        waitFor(tag)
        capture(name)
    }

    private fun capture(name: String) {
        val dir = InstrumentationRegistry.getArguments().getString("additionalTestOutputDir") ?: return
        compose.waitForIdle()
        Thread.sleep(700)
        val picture = inst.uiAutomation.takeScreenshot() ?: error("Screenshot unavailable")
        File(dir).mkdirs()
        File(dir, "$name.png").outputStream().use { check(picture.compress(Bitmap.CompressFormat.PNG, 100, it)) }
    }
}
