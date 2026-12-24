package ai.nuphos.android.mexerica

import ai.nuphos.android.data.ConnectorTransport
import ai.nuphos.android.data.Http
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.data.TokenStore
import ai.nuphos.android.mexerica.officialmcp.OfficialMcpContract
import ai.nuphos.android.model.NuphosUser
import ai.nuphos.android.model.Team
import ai.nuphos.android.session.AgentStore
import ai.nuphos.android.session.AiAccess
import ai.nuphos.android.session.AuthSession
import ai.nuphos.android.session.ConnectorPending
import ai.nuphos.android.session.ConnectorPendingStorage
import ai.nuphos.android.session.ConnectorsStore
import ai.nuphos.android.ui.LocalAgentStore
import ai.nuphos.android.ui.LocalAuthSession
import ai.nuphos.android.ui.LocalConnectorsStore
import ai.nuphos.android.ui.connectors.ConnectedEntry
import ai.nuphos.android.ui.connectors.ConnectorsPage
import ai.nuphos.android.ui.connectors.rememberConnectorsNavigation
import ai.nuphos.android.ui.theme.NuphosTheme
import android.app.Application
import android.graphics.Bitmap
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollToNode
import androidx.compose.ui.test.performTextInput
import androidx.test.core.app.ApplicationProvider
import kotlinx.coroutines.runBlocking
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
 * The Connectors screen with older Trello accounts of Mexerica Plugins, the team's and the person's own, against a
 * made-up server: one card while the official connector is offered, and both still within reach. It needs the
 * official Trello connector in the app, so it is skipped until then.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36], application = Application::class, qualifiers = "pt-rBR-w411dp-h891dp-xhdpi")
class CatalogOfficialTrelloScreenTest {
    @get:Rule val compose = createComposeRule()
    private val app: Application = ApplicationProvider.getApplicationContext()
    private lateinit var previous: OkHttpClient
    private var offered = true

    @Before fun server() {
        previous = Http.client
        assumeTrue(OfficialMcpContract.known("trello") != null)
        Http.client = OkHttpClient.Builder().addInterceptor { chain ->
            val path = chain.request().url.encodedPath
            val body = when {
                path.endsWith("/composio-catalog/capabilities") -> """{"composioCatalog":true,"composioConnections":true,"chatConnect":1}"""
                path.endsWith("/composio-catalog/services") ->
                    """{"items":[{"slug":"trello","name":"Trello","description":"x","authState":"composio_managed","category":"project-management"}]}"""
                path.endsWith("/teams/t1/composio-connections") ->
                    """{"version":1,"connections":[{"id":"c1","toolkit":"trello","serviceName":"Trello","status":"active","displayName":"Conta de teste","name":"Conta de teste"}]}"""
                path.endsWith("/teams/t1/official-mcp") ->
                    """{"version":1,"providers":[${if (offered) """{"id":"trello","available":true,"broadOnly":false}""" else ""}]}"""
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
        val team = ConnectorTransport { _, _, path, _, _ ->
            JsonValue.parse(if (path == "connectors") """{"trello":[{"id":"b1","label":"Quadro de teste"}]}""" else """{"clientId":null}""")!!
        }
        val storage = object : ConnectorPendingStorage {
            override fun read(): ConnectorPending? = null
            override fun write(pending: ConnectorPending?) {}
        }
        val store = ConnectorsStore(team, storage, now = { 0 })
        runBlocking { store.select(Team("t1", role = "ADMINISTRATOR")) }
        compose.setContent {
            NuphosTheme {
                CompositionLocalProvider(LocalAuthSession provides auth, LocalAgentStore provides agents, LocalConnectorsStore provides store) {
                    val navigation = rememberConnectorsNavigation()
                    Surface(color = MaterialTheme.colorScheme.background) {
                        Box(Modifier.fillMaxSize()) {
                            ConnectorsPage(navigation) { catalog ->
                                Column(Modifier.fillMaxSize()) {
                                    ConnectedEntry(navigation)
                                    Box(Modifier.weight(1f)) { catalog() }
                                }
                            }
                        }
                    }
                }
            }
        }
        compose.onNodeWithTag("connector-search").performTextInput("trello")
    }

    private fun await(tag: String) = compose.waitUntil(20_000) { compose.onAllNodesWithTag(tag, useUnmergedTree = true).fetchSemanticsNodes().isNotEmpty() }
    private fun titles() = compose.onAllNodesWithText("Trello", useUnmergedTree = true)

    private fun capture(tag: String?, name: String) {
        compose.waitForIdle()
        val folder = File("build/trello-screens").apply { mkdirs() }
        val node = if (tag == null) compose.onRoot() else compose.onNodeWithTag(tag)
        File(folder, "$name.png").outputStream().use { node.captureToImage().asAndroidBitmap().compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    @Test fun oneNativeCardLeadsToTheOlderAccountAndTheTeamBindingStaysOnTheConnectedPage() {
        show()
        await("mexerica-catalog-card-state-official-mcp:trello")
        compose.onAllNodesWithTag("mexerica-catalog-card-trello").assertCountEquals(0)
        compose.onAllNodesWithTag("mexerica-official-mcp-card-trello").assertCountEquals(1)
        titles().assertCountEquals(1)
        capture(null, "list")

        compose.onNodeWithTag("mexerica-official-mcp-card-trello").performClick()
        await("mexerica-catalog-row-c1")
        compose.onAllNodesWithTag("mexerica-catalog-remove-c1").assertCountEquals(1)
        compose.onAllNodesWithTag("mexerica-catalog-add-account").assertCountEquals(0)
        compose.onAllNodesWithTag("mexerica-catalog-native").assertCountEquals(1)
        capture("mexerica-catalog-detail", "accounts")
        compose.onNodeWithTag("mexerica-catalog-native").performClick()
        await("mexerica-official-mcp-detail")
    }

    @Test fun theTeamBindingIsReachedFromTheConnectedPage() {
        show()
        await("mexerica-official-mcp-card-trello")
        compose.onNodeWithTag("connectors-connected-entry").performClick()
        await("connector-connected-list")
        val listed = hasTestTag("connector-connected-list")
        compose.waitUntil(20_000) { compose.onAllNodes(listed).fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithTag("connector-connected-list").performScrollToNode(hasText("Quadro de teste"))
        compose.onNode(hasText("Quadro de teste") and hasAnyAncestor(hasTestTag("connector-connected-list"))).assertIsDisplayed()
        capture("connector-connected-list", "team-binding")
    }

    @Test fun withoutTheOfficialOneThePluginsCardAndTheTeamRowStay() {
        offered = false
        show()
        await("mexerica-catalog-card-trello")
        compose.onAllNodesWithTag("mexerica-official-mcp-card-trello").assertCountEquals(0)
        compose.waitUntil(20_000) { titles().fetchSemanticsNodes().size == 2 }
        capture(null, "plugins-only")
    }

    private companion object { const val TOKEN = "synthetic-no-credentials" }
}
