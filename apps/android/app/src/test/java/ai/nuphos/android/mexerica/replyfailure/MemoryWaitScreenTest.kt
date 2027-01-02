package ai.nuphos.android.mexerica.replyfailure

import ai.nuphos.android.NuphosApplication
import ai.nuphos.android.R
import ai.nuphos.android.data.Http
import ai.nuphos.android.data.ShareDraftStore
import ai.nuphos.android.data.TokenStore
import ai.nuphos.android.model.NuphosUser
import ai.nuphos.android.model.Team
import ai.nuphos.android.session.AgentStore
import ai.nuphos.android.session.AiAccess
import ai.nuphos.android.session.AuthSession
import ai.nuphos.android.session.IncomingShares
import ai.nuphos.android.ui.LocalAgentStore
import ai.nuphos.android.ui.LocalAuthSession
import ai.nuphos.android.ui.chats.ChannelScreen
import ai.nuphos.android.ui.theme.NuphosTheme
import android.app.Application
import android.content.Context
import android.content.ContextWrapper
import android.graphics.Bitmap
import android.os.Looper
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.test.core.app.ApplicationProvider
import java.io.File
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.After
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** The real chat screen of a Bot whose computer has no free memory: it says the message waits, until the turn starts. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36], application = Application::class, qualifiers = "en-rUS-w411dp-h891dp-port-xhdpi")
class MemoryWaitScreenTest {
    @get:Rule val compose = createComposeRule()
    private val context: Context = ApplicationProvider.getApplicationContext()
    private val previous = Http.client
    private lateinit var store: AgentStore
    @Volatile private var runtime = """{"schemaVersion":2,"state":"idle","phase":"failed","lastOutcome":{"error":{"message":"x","data":{"reason":"machine_memory_full"}}}}"""

    private val ask = """{"id":"m1","role":"user","metadata":{"version":1,"sender":{"type":"user","id":"me","displayName":"Me"},"sentAt":"2026-11-03T09:20:00Z"},"parts":[{"type":"text","text":"Can you check the release notes?"}]}"""

    @Before fun before() {
        Http.client = OkHttpClient.Builder().addInterceptor { chain ->
            val path = chain.request().url.encodedPath
            val body = when {
                path.endsWith("/agent/conversations/chat") -> """{"kind":"channel","title":"Release ops","transcriptUpdatedAt":"t1","messageCount":1,"activitySeq":1,"messages":[$ask],"faces":[{"id":"bot","name":"Release ops","agent":{"avatar":"","provider":"pi"}}]}"""
                path.endsWith("/agent/conversations/bot") -> """{"title":"Release ops","isOwner":true,"messages":[],"runtimeState":$runtime}"""
                path.endsWith("/agents") -> """{"agents":[{"sessionId":"bot","title":"Release ops","ownerId":"me","provider":"pi","avatar":""}]}"""
                path.endsWith("/agent/conversations") -> """{"conversations":[],"hasMore":false}"""
                else -> "{}"
            }
            Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(200).message("fixture")
                .body(body.toResponseBody(Http.jsonMedia)).build()
        }.build()
        AiAccess.activate(TOKEN)
        AiAccess.grant(TOKEN)
        val app = NuphosApplication()
        ContextWrapper::class.java.getDeclaredMethod("attachBaseContext", Context::class.java)
            .apply { isAccessible = true }.invoke(app, context)
        NuphosApplication::class.java.getDeclaredField("incomingShares").apply { isAccessible = true }
            .set(app, IncomingShares(ShareDraftStore(File(context.noBackupFilesDir, "memory-wait"))))
        val auth = AuthSession(ApplicationProvider.getApplicationContext<Application>(), TokenStore(context))
        auth.adoptSynthetic(TOKEN, NuphosUser(id = "me", email = "me@example.test", name = "Me"))
        store = AgentStore(TOKEN, context)
        val team = Team("aaaaaaaaaaaaaaaaaaaaaaaa", "Fixture A")
        store.acceptMemberships(listOf(team), team.id)
        compose.setContent {
            val outer = LocalContext.current
            val shell = remember(outer) { object : ContextWrapper(outer) { override fun getApplicationContext() = app } }
            NuphosTheme(darkTheme = false) {
                CompositionLocalProvider(LocalContext provides shell, LocalAgentStore provides store, LocalAuthSession provides auth) {
                    ChannelScreen("chat", onBack = {}, onLink = {})
                }
            }
        }
    }

    @After fun after() {
        compose.runOnIdle { store.disposeForConsent() }
        Http.client = previous
        AiAccess.revoke()
    }

    private fun shown(text: String) = compose.onAllNodesWithText(text).fetchSemanticsNodes().isNotEmpty()
    private fun until(condition: () -> Boolean) = compose.waitUntil(20_000) {
        shadowOf(Looper.getMainLooper()).idle()
        condition()
    }

    @Test fun saysTheMessageWaitsUntilItStarts() {
        val notice = context.getString(R.string.composer_queue_memory_held)
        until { shown(notice) }
        compose.onNodeWithText("Can you check the release notes?").assertExists()
        System.getenv("MEMORY_WAIT_SHOT")?.let { file ->
            File(file).outputStream().use { compose.onRoot().captureToImage().asAndroidBitmap().compress(Bitmap.CompressFormat.PNG, 100, it) }
        }
        runtime = """{"schemaVersion":2,"state":"active","phase":"working","channelIds":["chat"]}"""
        until { !shown(notice) }
    }

    private companion object { const val TOKEN = "fixture-memory-wait" }
}
