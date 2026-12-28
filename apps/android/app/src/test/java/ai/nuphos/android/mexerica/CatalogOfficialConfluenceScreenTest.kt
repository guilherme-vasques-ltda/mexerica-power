package ai.nuphos.android.mexerica

import ai.nuphos.android.data.Http
import ai.nuphos.android.data.TokenStore
import ai.nuphos.android.mexerica.officialmcp.OfficialMcpContract
import ai.nuphos.android.model.ConnectorCatalog
import ai.nuphos.android.model.NuphosUser
import ai.nuphos.android.session.AgentStore
import ai.nuphos.android.session.AiAccess
import ai.nuphos.android.session.AuthSession
import ai.nuphos.android.ui.LocalAgentStore
import ai.nuphos.android.ui.LocalAuthSession
import ai.nuphos.android.ui.theme.NuphosTheme
import android.app.Application
import android.graphics.Bitmap
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.dp
import androidx.test.core.app.ApplicationProvider
import coil3.ImageLoader
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.After
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/**
 * The Connectors list with an older Confluence account of Mexerica Plugins, against a made-up server: one card while
 * the official connector is offered, and the account still within reach. It needs the official Confluence connector in
 * the app, so it is skipped until then.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36], application = Application::class, qualifiers = "pt-rBR-w411dp-h891dp-xhdpi")
class CatalogOfficialConfluenceScreenTest {
    @get:Rule val compose = createComposeRule()
    private val app: Application = ApplicationProvider.getApplicationContext()
    private lateinit var previous: OkHttpClient
    private var offered = true

    @Before fun server() {
        previous = Http.client
        assumeTrue(OfficialMcpContract.known("confluence") != null)
        Http.client = OkHttpClient.Builder().addInterceptor { chain ->
            val path = chain.request().url.encodedPath
            val body = when {
                path.endsWith("/composio-catalog/capabilities") -> """{"composioCatalog":true,"composioConnections":true,"chatConnect":1}"""
                path.endsWith("/composio-catalog/services") ->
                    """{"items":[{"slug":"confluence","name":"Confluence","description":"x","authState":"composio_managed","category":"document"}]}"""
                path.endsWith("/teams/t1/composio-connections") ->
                    """{"version":1,"connections":[{"id":"c1","toolkit":"confluence","serviceName":"Confluence","status":"active","displayName":"Conta de teste","name":"Conta de teste"}]}"""
                path.endsWith("/teams/t1/official-mcp") ->
                    """{"version":1,"providers":[${if (offered) """{"id":"confluence","available":true,"broadOnly":false}""" else ""}]}"""
                else -> null
            }
            Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(if (body == null) 404 else 200).message("fixture")
                .body((body ?: "{}").toResponseBody()).build()
        }.build()
        AiAccess.activate(TOKEN)
        AiAccess.grant(TOKEN)
    }

    @After fun restore() {
        Http.client = previous
        AiAccess.revoke()
    }

    private fun show() {
        val auth = AuthSession(app, TokenStore(app)).apply { adoptSynthetic(TOKEN, NuphosUser(id = "u1")) }
        val agents = AgentStore(TOKEN, app)
        compose.setContent {
            NuphosTheme {
                CompositionLocalProvider(LocalAuthSession provides auth, LocalAgentStore provides agents) {
                    val grid = rememberCatalogGrid("t1", remember { ImageLoader(app) })
                    Surface(color = MaterialTheme.colorScheme.background) {
                        LazyColumn(Modifier.padding(16.dp)) {
                            grid.order(ConnectorCatalog.categoryOrder).forEach { category ->
                                val cards = grid.cards.filter { it.category == category }
                                itemsIndexed(cards, key = { _, card -> card.slug }) { index, card -> grid.Card(card, index, cards.size) }
                            }
                        }
                    }
                }
            }
        }
    }

    private fun count(tag: String) = compose.onAllNodesWithTag(tag, useUnmergedTree = true).fetchSemanticsNodes().size
    private fun await(tag: String) = compose.waitUntil(20_000) { count(tag) > 0 }

    private fun capture(tag: String, name: String) {
        compose.waitForIdle()
        val folder = File("build/confluence-screens").apply { mkdirs() }
        File(folder, "$name.png").outputStream().use {
            compose.onNodeWithTag(tag).captureToImage().asAndroidBitmap().compress(Bitmap.CompressFormat.PNG, 100, it)
        }
    }

    @Test fun oneNativeCardLeadsToTheOlderAccountAndToTheOfficialConnector() {
        show()
        await("mexerica-catalog-card-state-official-mcp:confluence")
        compose.onAllNodesWithTag("mexerica-catalog-card-confluence").assertCountEquals(0)
        compose.onAllNodesWithTag("mexerica-official-mcp-card-confluence").assertCountEquals(1)
        capture("mexerica-official-mcp-card-confluence", "card")

        compose.onNodeWithTag("mexerica-official-mcp-card-confluence").performClick()
        await("mexerica-catalog-row-c1")
        compose.onAllNodesWithTag("mexerica-catalog-remove-c1").assertCountEquals(1)
        compose.onAllNodesWithTag("mexerica-catalog-add-account").assertCountEquals(0)
        capture("mexerica-catalog-detail", "accounts")

        compose.onNodeWithTag("mexerica-catalog-native").performClick()
        await("mexerica-official-mcp-detail")
        compose.onAllNodesWithTag("mexerica-catalog-row-c1").assertCountEquals(0)
    }

    @Test fun withoutTheOfficialOneThePluginsCardStays() {
        offered = false
        show()
        await("mexerica-catalog-card-confluence")
        compose.onAllNodesWithTag("mexerica-official-mcp-card-confluence").assertCountEquals(0)
        compose.onAllNodesWithText("Conta de teste", substring = true, useUnmergedTree = true).assertCountEquals(1)
    }

    private companion object { const val TOKEN = "synthetic-no-credentials" }
}
