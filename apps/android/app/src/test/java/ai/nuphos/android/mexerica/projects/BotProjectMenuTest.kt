package ai.nuphos.android.mexerica.projects

import ai.nuphos.android.FormsKeptOnDarkModeTest
import ai.nuphos.android.NuphosApplication
import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.Http
import ai.nuphos.android.mexerica.home.LocalMexericaHome
import ai.nuphos.android.mexerica.home.MexericaHome
import ai.nuphos.android.model.Team
import ai.nuphos.android.session.AgentStore
import ai.nuphos.android.session.AiAccess
import ai.nuphos.android.ui.LocalAgentStore
import ai.nuphos.android.ui.chats.ChatsPage
import android.content.Context
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.longClick
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTouchInput
import androidx.navigation.compose.rememberNavController
import androidx.test.core.app.ApplicationProvider
import kotlinx.coroutines.runBlocking
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.time.Instant

/** The Bots page's menu offers a project for each of the person's own Bots, whether or not a chat was opened with it. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36], application = NuphosApplication::class, qualifiers = "en-rUS-w411dp-h891dp-xhdpi",
    instrumentedPackages = ["ai.nuphos.android.phone"], shadows = [FormsKeptOnDarkModeTest.NoBundledRuntime::class])
class BotProjectMenuTest {
    @get:Rule val compose = createComposeRule()
    private val originals = mutableMapOf<String, OkHttpClient>()
    private val moved = mutableListOf<String>()
    private var refusal: String? = null
    private lateinit var store: AgentStore

    private val project = ServerProject("00000000-0000-4000-8000-000000000001", "Store", "Mexerica/store", emptyList(), "",
        ProjectVisibility.Team, emptyList(), "me", true, 1)
    private val projects = ProjectsState(object : ProjectsSource {
        override suspend fun supported() = true
        override suspend fun list() = listOf(project)
        override suspend fun create(draft: ProjectDraft) = project
        override suspend fun update(id: String, expectedRevision: Long, draft: ProjectDraft) = project
        override suspend fun remove(id: String) = Unit
        override suspend fun moveBot(sessionId: String, projectId: String?) {
            refusal?.let { throw AgentChatApi.Conflict.Other(ProjectsContract.BOT_SHARED, it, 409) }
            moved += "$sessionId to $projectId"
        }
        override suspend fun repositories() = emptyList<RepoChoice>()
    })

    @Before fun show() {
        val now = Instant.now()
        fun bot(id: String, name: String, mine: Boolean) =
            """{"sessionId":"$id","title":"$name","agentRuntime":"codex","avatar":"05-rembrandt","isOwner":$mine,"lastActiveAt":"$now"}"""
        fun chat(id: String, bot: String, name: String) = """{"sessionId":"$id","title":"","kind":"channel","isOwner":true,"lastActiveAt":"$now",
            "faces":[{"id":"$bot","name":"$name","agent":{"avatar":"05-rembrandt"}}]}"""
        val client = OkHttpClient.Builder().addInterceptor { chain ->
            val url = chain.request().url
            val mine = url.queryParameter("scope") == "mine"
            val rows = when {
                url.encodedPath != "/agent/conversations" -> null
                url.queryParameter("kind") == "channel" -> if (mine) listOf(chat("c1", "chatted", "Grace"), chat("c2", "teammates", "Ada")) else emptyList()
                url.queryParameter("bots") == "true" -> listOf(bot("chatted", "Grace", true), bot("fresh", "Alan", true), bot("teammates", "Ada", false))
                else -> emptyList()
            }
            val body = when {
                rows != null -> """{"conversations":${rows.joinToString(",", "[", "]")},"hasMore":false}"""
                url.encodedPath.endsWith("/agent-runtimes") -> """{"runtimes":[{"id":"r1","provider":"codex","label":"Computer","status":"active","kind":"managed"}]}"""
                url.encodedPath.endsWith("/favorites") -> """{"entries":[],"revision":0}"""
                else -> "{}"
            }
            Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(200).message("fixture").body(body.toResponseBody(Http.jsonMedia)).build()
        }.build()
        for (name in listOf("client", "chatClient")) {
            val field = Http::class.java.getDeclaredField(name).also { it.isAccessible = true }
            originals[name] = field.get(null) as OkHttpClient
            field.set(null, client)
        }
        AiAccess.activate("token"); AiAccess.grant("token")
        val team = Team(id = "t1", name = "Team")
        store = AgentStore("token", ApplicationProvider.getApplicationContext<Context>())
        store.acceptMemberships(listOf(team), team.id)
        runBlocking { projects.load() }
        val home = MexericaHome("token", null, null, projects)
        compose.setContent {
            CompositionLocalProvider(LocalAgentStore provides store, LocalMexericaHome provides home) { ChatsPage(rememberNavController()) }
        }
        compose.runOnIdle { store.refresh() }
        wait("chat-row:c1"); wait("chat-row:fresh"); wait("chat-row:c2")
    }

    @After fun restore() {
        store.disposeForConsent()
        originals.forEach { (name, client) -> Http::class.java.getDeclaredField(name).also { it.isAccessible = true }.set(null, client) }
    }

    private fun shown(tag: String) = compose.onAllNodesWithTag(tag).fetchSemanticsNodes().isNotEmpty()
    private fun wait(tag: String) = compose.waitUntil(20_000) { shown(tag) }

    /** Opens the menu of [row] and says whether it offers a project. */
    private fun offers(row: String): Boolean {
        compose.onNodeWithTag("chat-row:$row").performTouchInput { longClick() }
        compose.waitUntil(20_000) { compose.onAllNodesWithText("Pin Agent").fetchSemanticsNodes().isNotEmpty() }
        return compose.onAllNodesWithText("Project").fetchSemanticsNodes().isNotEmpty()
    }

    private fun choose() {
        compose.onNodeWithText("Project").performScrollTo().performClick()
        wait("bot-project-sheet")
        compose.onNodeWithText("Store").performClick()
    }

    @Test fun aBotWithoutAChat() = assertEquals(true, offers("fresh"))

    @Test fun aBotWithAChat() {
        assertEquals(true, offers("c1"))
        choose()
        compose.waitUntil(20_000) { moved.isNotEmpty() }
        assertEquals(listOf("chatted to ${project.id}"), moved)
    }

    @Test fun aTeammatesBot() = assertEquals(false, offers("c2"))

    @Test fun aRefusedMoveSaysWhy() {
        refusal = "Agents other people talk to can only join projects the whole team sees."
        offers("fresh")
        choose()
        compose.waitUntil(20_000) { compose.onAllNodesWithText(refusal!!).fetchSemanticsNodes().isNotEmpty() }
    }
}
