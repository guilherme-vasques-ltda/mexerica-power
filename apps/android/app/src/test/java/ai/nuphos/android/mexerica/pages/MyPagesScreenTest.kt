package ai.nuphos.android.mexerica.pages

import ai.nuphos.android.ui.theme.NuphosTheme
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.platform.UriHandler
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isSelected
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import com.sun.net.httpserver.HttpServer
import okhttp3.OkHttpClient
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.net.InetSocketAddress
import java.util.Collections

/** The list of published pages over a fake server. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36], application = android.app.Application::class, qualifiers = "pt-rBR-w411dp-h891dp-xhdpi")
class MyPagesScreenTest {
    @get:Rule val compose = createComposeRule()

    private val asked = Collections.synchronizedList(mutableListOf<String>())
    private val opened = mutableListOf<String>()
    @Volatile private var askedForModeration = false
    @Volatile private var failing = false
    @Volatile private var version = 1
    @Volatile private var title: String? = "Loja"
    @Volatile private var visibility = "private"
    @Volatile private var reviewStatus: String? = null

    private val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply {
        createContext("/") { exchange ->
            val body = exchange.requestBody.readBytes().decodeToString()
            if (exchange.requestURI.path == "/agent/mexerica-moderation/capabilities") {
                askedForModeration = true
            } else {
                asked += "${exchange.requestMethod} ${exchange.requestURI} $body".trim()
            }
            val (status, answer) = answer(exchange.requestMethod, exchange.requestURI.toString(), body)
            val bytes = answer.toByteArray()
            exchange.sendResponseHeaders(status, bytes.size.toLong())
            exchange.responseBody.use { it.write(bytes) }
        }
        start()
    }
    private val origin = "http://127.0.0.1:${server.address.port}"

    @After fun stop() = server.stop(0)

    private fun answer(method: String, uri: String, body: String): Pair<Int, String> = when {
        uri == "/agent/mexerica-moderation/capabilities" -> 404 to """{"error":{"code":"not_found"}}"""
        failing -> 502 to """{"error":{"code":"pages_unreachable"}}"""
        method == "POST" -> 200 to """{"url":"$origin/mexerica-pages/open#loja.ticket"}"""
        method == "PATCH" -> {
            version++
            Regex("\"visibility\":\"([^\"]*)\"").find(body)?.let { visibility = it.groupValues[1] }
            200 to "{}"
        }
        method == "DELETE" -> { title = null; 200 to "{}" }
        else -> 200 to """{"used":3,"limit":10,"renewsAt":"2027-01-01T03:00:00.000Z","pages":[${title?.let {
            """{"id":"p1","slug":"loja","url":"https://loja.mexerica.page/","title":"$it","visibility":"$visibility","version":$version,
                "shows":1,"updatedAt":"2026-11-20T10:00:00.000Z","origin":{"latest":2}${reviewStatus?.let { status ->
                    ""","review":{"status":"$status","reason":"unsafe_preview"}"""
                }.orEmpty()}}"""
        }.orEmpty()}]}"""
    }

    private fun open(publishes: Boolean = false) {
        compose.setContent {
            NuphosTheme {
                CompositionLocalProvider(LocalUriHandler provides object : UriHandler { override fun openUri(uri: String) { opened += uri } }) {
                    MyPages(PagesApi("token", OkHttpClient(), origin), publishes) {}
                }
            }
        }
    }

    private fun waitForText(text: String) =
        compose.waitUntil(10_000) { compose.onAllNodes(hasText(text, substring = true)).fetchSemanticsNodes().isNotEmpty() }

    private fun menu(action: String) {
        compose.onNodeWithContentDescription("Ações de $title").performClick()
        waitForText(action)
        compose.onNodeWithText(action).performClick()
    }

    @Test fun showsThePagesAndTheMonth() {
        open()
        waitForText("Loja")
        compose.waitUntil(10_000) { askedForModeration }
        compose.onNodeWithTag("moderation-report-page-link").assertDoesNotExist()
        listOf("3 de 10 páginas novas neste mês", "Renova em 1 de janeiro", "loja.mexerica.page", "Só você", "O Drive tem uma versão mais nova. Atualize no Mexerica do computador, pelo cartão no chat.")
            .forEach(::waitForText)
        compose.onNode(hasSetTextAction()).performTextInput("outra")
        waitForText("Nada encontrado.")
        assertTrue(compose.onAllNodesWithTag("mexerica-page-p1").fetchSemanticsNodes().isEmpty())
    }

    @Test fun opensAPrivatePageThroughTheLinkOfTheServer() {
        open()
        waitForText("Loja")
        compose.onNodeWithTag("mexerica-page-p1").performClick()
        compose.waitUntil(10_000) { opened.isNotEmpty() }
        assertEquals(listOf("$origin/mexerica-pages/open#loja.ticket"), opened)
    }

    @Test fun showsPendingPublication() {
        reviewStatus = "pending"
        open()
        waitForText("Em análise")
        compose.onNodeWithText("Em análise").assertIsDisplayed()
    }

    @Test fun showsApprovedPublication() {
        reviewStatus = "approved"
        visibility = "link"
        open()
        waitForText("Aprovada")
        compose.onNodeWithText("Aprovada").assertIsDisplayed()
    }

    @Test fun showsRejectedPublicationAndItsReason() {
        reviewStatus = "rejected"
        open()
        waitForText("Recusada")
        waitForText("Não foi possível ver o conteúdo com segurança.")
    }

    @Test fun changesWhoOpensItAndReadsTheListAgain() {
        open()
        waitForText("Loja")
        menu("Compartilhar")
        waitForText("Copiar link")
        compose.onNodeWithTag("mexerica-pages-access-private").assertIsSelected()
        compose.onNodeWithTag("mexerica-pages-access-link").performClick()
        compose.waitUntil(10_000) {
            compose.onAllNodes(hasTestTag("mexerica-pages-access-link") and isSelected()).fetchSemanticsNodes().isNotEmpty()
        }
        assertEquals(listOf("GET /agent/mexerica-pages", """PATCH /agent/mexerica-pages/p1 {"version":1,"visibility":"link"}""", "GET /agent/mexerica-pages"),
            asked.toList())
    }

    /** Rename is not driven here: Compose never goes idle in this environment with a text field inside a dialog. */
    @Test fun deletesOnlyAfterAsking() {
        open()
        waitForText("Loja")
        menu("Excluir página")
        waitForText("Excluir esta página da web?")
        waitForText("O arquivo continua no Drive do Agente.")
        assertEquals(listOf("GET /agent/mexerica-pages"), asked.toList())
        compose.onNodeWithTag("mexerica-pages-confirm").performClick()
        waitForText("Nada publicado ainda. No Mexerica do computador, peça uma página a um Agente e escolha Publicar no cartão dela.")
        assertEquals(listOf("GET /agent/mexerica-pages", "DELETE /agent/mexerica-pages/p1?version=1", "GET /agent/mexerica-pages"), asked.toList())
    }

    @Test fun whereThePhonePublishesTheTextsPointToTheCard() {
        open(publishes = true)
        waitForText("O Drive tem uma versão mais nova. Atualize pelo cartão no chat.")
        menu("Excluir página")
        waitForText("Excluir esta página da web?")
        compose.onNodeWithTag("mexerica-pages-confirm").performClick()
        waitForText("Nada publicado ainda. Peça uma página a um Agente e escolha Publicar no cartão dela.")
    }

    @Test fun aFailureOffersToTryAgain() {
        failing = true
        open()
        waitForText("Não foi possível carregar suas páginas.")
        failing = false
        compose.onNodeWithTag("mexerica-pages-retry").performClick()
        waitForText("Loja")
        assertTrue(compose.onAllNodesWithText("Não foi possível carregar suas páginas.").fetchSemanticsNodes().isEmpty())
    }

    @Test @Config(qualifiers = "ur-ldrtl-w411dp-h891dp-xhdpi") fun readsFromTheRightInUrdu() {
        open()
        waitForText("Loja")
        val root = compose.onNodeWithTag("mexerica-pages").fetchSemanticsNode().boundsInRoot
        val menu = compose.onNodeWithTag("mexerica-item-menu").fetchSemanticsNode().boundsInRoot
        assertTrue(menu.center.x < root.center.x)
    }
}
