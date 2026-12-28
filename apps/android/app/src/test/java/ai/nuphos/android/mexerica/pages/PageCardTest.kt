package ai.nuphos.android.mexerica.pages

import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.model.ChatMessage
import ai.nuphos.android.model.ChatPart
import ai.nuphos.android.model.ToolCard
import ai.nuphos.android.ui.chat.ToolCardView
import ai.nuphos.android.ui.theme.NuphosTheme
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isEnabled
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import com.sun.net.httpserver.HttpServer
import okhttp3.OkHttpClient
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.net.InetSocketAddress
import java.security.MessageDigest
import java.util.Collections

/** Publish, update and share on the card of a Bot's page, over a fake server. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36], application = android.app.Application::class, qualifiers = "pt-rBR-w411dp-h891dp-xhdpi")
class PageCardTest {
    @get:Rule val compose = createComposeRule()

    private val html = "<h1>Olá</h1>"
    private val page = BotPage("team", "bot", "loja", html)
    private val asked = Collections.synchronizedList(mutableListOf<String>())
    @Volatile private var kept = html
    @Volatile private var online: String? = null
    @Volatile private var check = """{"missing":[],"tooLarge":false}"""
    @Volatile private var refusal: String? = null

    private val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply {
        createContext("/") { exchange ->
            val uri = exchange.requestURI.toString()
            asked += "${exchange.requestMethod} $uri ${exchange.requestBody.readBytes().decodeToString()}".trim()
            val refused = refusal?.takeIf { exchange.requestMethod == "POST" }
            val bytes = when {
                refused != null -> """{"error":{"code":"$refused"}}"""
                exchange.requestMethod == "POST" -> { online = online(shows = 2, version = 5); "{}" }
                uri.contains("/mexerica-storage/prototypes/") ->
                    """{"versions":[{"version":1,"sha256":"${sha256("old")}"},{"version":2,"sha256":"${sha256(kept)}"}]}"""
                uri.contains("/check") -> check
                else -> """{"used":3,"limit":10,"page":$online}"""
            }.toByteArray()
            exchange.sendResponseHeaders(if (refused != null) 409 else 200, bytes.size.toLong())
            exchange.responseBody.use { it.write(bytes) }
        }
        start()
    }

    @After fun stop() = server.stop(0)

    private fun sha256(text: String) = MessageDigest.getInstance("SHA-256").digest(text.toByteArray()).joinToString("") { "%02x".format(it) }

    private fun online(shows: Int, version: Int = 4, visibility: String = "private") =
        """{"id":"p1","slug":"loja","url":"https://loja.mexerica.page/","title":"Loja","visibility":"$visibility","version":$version,"shows":$shows}"""

    private fun open() = compose.setContent {
        NuphosTheme {
            ToolCardView(ToolCard.Artifact("c1", "Loja", "html", html), onLink = {}) {
                PageActions(PagesApi("token", OkHttpClient(), "http://127.0.0.1:${server.address.port}"), page)
            }
        }
    }

    private fun waitForText(text: String) =
        compose.waitUntil(10_000) { compose.onAllNodes(hasText(text, substring = true)).fetchSemanticsNodes().isNotEmpty() }

    private fun waitForTag(tag: String) = compose.waitUntil(10_000) { compose.onAllNodesWithTag(tag).fetchSemanticsNodes().isNotEmpty() }

    /** The buttons are off while the page is checked, sent or read again. */
    private fun tap(tag: String) {
        compose.waitUntil(10_000) { compose.onAllNodes(hasTestTag(tag) and isEnabled()).fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithTag(tag).performClick()
    }

    private fun posts() = asked.filter { it.startsWith("POST") }

    @Test fun publishesOnlyAfterAsking() {
        check = """{"missing":["https://a.test/x.png","live_data"],"tooLarge":false}"""
        open()
        waitForTag("mexerica-page-publish")
        assertTrue(compose.onAllNodesWithTag("mexerica-page-share").fetchSemanticsNodes().isEmpty())
        tap("mexerica-page-publish")
        listOf("Publicar esta página?", "Só você pode abrir até compartilhar.", "Você usará 4 de 10 páginas neste mês.",
            "https://a.test/x.png, dados ao vivo que a página carrega da web").forEach(::waitForText)
        assertTrue(posts().isEmpty())
        tap("mexerica-page-confirm")
        waitForText("Publicada na web · Só você")
        waitForTag("mexerica-page-share")
        assertTrue(compose.onAllNodesWithTag("mexerica-page-publish").fetchSemanticsNodes().isEmpty())
        val sent = JsonValue.parse(posts().single().removePrefix("POST /agent/mexerica-pages/bots/bot/prototypes/loja?teamId=team "))!!
        assertEquals(setOf("version", "missing", "requestId"), sent.objectValue!!.keys)
        assertEquals(2.0, sent["version"]?.numberValue)
        assertEquals(listOf("https://a.test/x.png", "live_data"), sent["missing"]?.arrayValue?.map { it.stringValue })
    }

    @Test fun anUpdateNamesThePageItReplacesAndTriesAgainWithTheSameRequest() {
        online = online(shows = 1, visibility = "link")
        refusal = "pages_storage_limit"
        open()
        waitForText("Publicada na web · Qualquer pessoa com o link")
        tap("mexerica-page-publish")
        listOf("Atualizar a página publicada?", "Qualquer pessoa com o link verá esta versão.", "Atualizar não gasta suas páginas do mês.").forEach(::waitForText)
        tap("mexerica-page-confirm")
        compose.waitUntil(10_000) { posts().size == 1 && asked.last().startsWith("GET /agent/mexerica-pages") }
        refusal = null
        tap("mexerica-page-confirm")
        compose.waitUntil(10_000) { compose.onAllNodesWithTag("mexerica-page-confirm").fetchSemanticsNodes().isEmpty() }
        assertEquals(2, posts().size)
        assertEquals(posts()[0], posts()[1])
        assertTrue(posts()[0], posts()[0].contains(""""replaces":{"id":"p1","version":4}"""))
    }

    @Test fun aConflictClosesTheQuestionAndTheNextOneIsNew() {
        refusal = "pages_conflict"
        open()
        waitForTag("mexerica-page-publish")
        repeat(2) {
            tap("mexerica-page-publish")
            tap("mexerica-page-confirm")
            compose.waitUntil(10_000) { compose.onAllNodesWithTag("mexerica-page-confirm").fetchSemanticsNodes().isEmpty() }
        }
        assertEquals(2, posts().size)
        assertNotEquals(posts()[0], posts()[1])
    }

    @Test fun aPageTooLargeIsNeverAsked() {
        check = """{"missing":[],"tooLarge":true}"""
        open()
        tap("mexerica-page-publish")
        compose.waitUntil(10_000) { asked.any { it.contains("/versions/2/check") } }
        compose.waitForIdle()
        assertTrue(compose.onAllNodesWithTag("mexerica-page-confirm").fetchSemanticsNodes().isEmpty())
    }

    @Test fun aVersionThatIsNotInTheDriveOffersNothing() {
        kept = "another"
        open()
        compose.waitUntil(10_000) { asked.isNotEmpty() }
        compose.waitForIdle()
        compose.onNodeWithText("Loja").assertExists()
        assertEquals(listOf("GET /agent/bots/bot/mexerica-storage/prototypes/loja?teamId=team"), asked.toList())
    }

    @Test fun onlyTheLatestVersionTheServerKeptIsAPage() {
        fun call(id: String, artifact: String = "loja", kind: String = "html", output: String? = """{"drive":{"botId":"bot"}}""", failed: Boolean = false) =
            ChatPart.Tool(id, "render_artifact", false, if (failed) ChatPart.Tool.State.OutputError else ChatPart.Tool.State.OutputAvailable,
                input = JsonValue.parse("""{"artifactId":"$artifact","title":"Loja","kind":"$kind","content":"$html"}"""), output = output?.let(JsonValue::parse))
        fun of(id: String, vararg parts: ChatPart) = BotPage.of(id, listOf(ChatMessage(parts = parts.toList())), "team")

        assertEquals(page, of("a", call("a")))
        assertEquals(page, of("a", call("a", output = """{"content":[{"type":"text","text":"{\"drive\":{\"botId\":\"bot\"}}"}]}""")))
        assertNull(of("a", call("a"), call("b")))
        assertEquals(page, of("b", call("a"), call("b")))
        assertEquals(page, of("a", call("a"), call("b", failed = true), call("c", artifact = "outra")))
        assertNull(of("a", call("a", kind = "markdown")))
        assertNull(of("a", call("a", output = "{}")))
        assertNull(of("a", call("a", output = null)))
    }
}
