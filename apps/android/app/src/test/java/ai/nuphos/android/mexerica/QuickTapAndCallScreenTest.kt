package ai.nuphos.android.mexerica

import ai.nuphos.android.NuphosApplication
import ai.nuphos.android.data.ConnectorApi
import ai.nuphos.android.data.Http
import ai.nuphos.android.data.TokenStore
import ai.nuphos.android.mexerica.voice.LiveCallHost
import ai.nuphos.android.mexerica.voice.LiveCallRequest
import ai.nuphos.android.mexerica.voice.VoiceOffer
import ai.nuphos.android.model.NuphosUser
import ai.nuphos.android.model.Team
import ai.nuphos.android.model.Words
import ai.nuphos.android.notifications.LocalNotifications
import ai.nuphos.android.session.AgentStore
import ai.nuphos.android.session.AiAccess
import ai.nuphos.android.session.AuthSession
import ai.nuphos.android.session.ChatSession
import ai.nuphos.android.session.ConnectorsStore
import ai.nuphos.android.session.IncomingShares
import ai.nuphos.android.session.PlansStore
import ai.nuphos.android.ui.LocalAgentStore
import ai.nuphos.android.ui.LocalAuthSession
import ai.nuphos.android.ui.LocalConnectorsStore
import ai.nuphos.android.ui.LocalPlansStore
import ai.nuphos.android.ui.home.HomeScreen
import ai.nuphos.android.ui.theme.NuphosTheme
import android.Manifest
import android.app.Application
import android.content.Context
import android.content.ContextWrapper
import android.view.View
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.LifecycleRegistry
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.navigation.compose.rememberNavController
import androidx.test.core.app.ApplicationProvider
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowSystemClock
import java.time.Duration
import java.time.Instant
import java.util.concurrent.CopyOnWriteArrayList

/** Taps and calls that must not go further than the person meant, against a made-up server (MEP-1907). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36], application = Application::class, qualifiers = "w411dp-h860dp-xhdpi")
class QuickTapAndCallScreenTest {
    @get:Rule val compose = createComposeRule()
    private val originals = mutableMapOf<String, OkHttpClient>()
    /** One per test: what the voice offer remembers belongs to a sign-in. */
    private val token = "quick-tap-${System.nanoTime()}"
    private val team = Team("64b5f1c2e4b0a1d2c3e4f5a6", "Pomar", role = "ADMINISTRATOR", isOwner = true)
    private val user = NuphosUser(id = "fixture-user", email = "nina@example.test", name = "Nina Prado")
    private val posts = CopyOnWriteArrayList<String>()
    @Volatile private var relay: FakeRelayServer? = null
    private val app get() = ApplicationProvider.getApplicationContext<Application>()

    private fun answered(part: String) = posts.count { part in it }

    @Before fun serve() {
        val asked = Instant.now().minusSeconds(600)
        val question = """{"id":"q1","category":"credential","question":"Which account?","options":["Shop","Personal"],"askedAt":"$asked"}"""
        val client = OkHttpClient.Builder().addInterceptor { chain ->
            val request = chain.request()
            val path = request.url.encodedPath
            val server = relay
            if ("/relay/" in path && server != null) {
                val to = server.origin.toHttpUrl()
                return@addInterceptor chain.proceed(request.newBuilder().url(request.url.newBuilder().scheme("http").host(to.host).port(to.port).build()).build())
            }
            if (request.method != "GET") posts += path
            val body = when {
                path.endsWith("/mexerica-voice/capabilities") -> """{"voice":{"version":1,"call":["realtime"],"keys":["openai"],"realtime":["openai"],"tts":[],"stt":[],"limits":{"maxCallSeconds":900,"silenceSeconds":60},"relay":{"protocol":1,"audio":["pcm16-24k"],"providers":["openai"],"maxCallSeconds":900,"silenceChoices":[60]}}}"""
                path.endsWith("/mexerica-voice/keys") -> """{"keys":[{"provider":"openai","last4":"0000","status":"ok","checkedAt":"2026-12-23T00:00:00Z"}]}"""
                path.endsWith("/agent-runtimes") -> """{"runtimes":[{"id":"r1","provider":"claude-code","label":"Computer","status":"active","kind":"managed"}]}"""
                path.endsWith("/mexerica-home/capabilities") -> """{"botSections":1}"""
                path.endsWith("/berga/capabilities") -> """{"berga":1}"""
                path.endsWith("/berga/tower") -> """{"items":[],"requests":[],"proposals":[{"id":"p1","name":"Shop","role":"Send the report","kind":"handoff"}]}"""
                path == "/agent/conversations" && listOf("kind", "sort", "bots").none { request.url.queryParameter(it) in listOf("channel", "archived", "true") } -> {
                    val open = if (answered("/decisions/q1") == 0) question else ""
                    """{"conversations":[{"sessionId":"job","teamId":"${team.id}","title":"Job","isOwner":true,"messageCount":3,"agentRuntime":"claude-code","lastActiveAt":"$asked","inputRequests":[$open]}],"hasMore":false}"""
                }
                path == "/agent/conversations" -> """{"conversations":[],"hasMore":false}"""
                else -> "{}"
            }
            Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(200).message("fixture").body(body.toResponseBody(Http.jsonMedia)).build()
        }.build()
        for (name in listOf("client", "chatClient")) {
            val field = Http::class.java.getDeclaredField(name).also { it.isAccessible = true }
            originals[name] = field.get(null) as OkHttpClient
            field.set(null, client)
        }
        Shadows.shadowOf(app).grantPermissions(Manifest.permission.RECORD_AUDIO)
    }

    @After fun restore() {
        compose.runOnUiThread { LiveCallRequest.sessionId = null }
        compose.waitForIdle()
        relay?.close()
        Words.context = null
        originals.forEach { (name, client) -> Http::class.java.getDeclaredField(name).also { it.isAccessible = true }.set(null, client) }
    }

    private fun signedIn(): AuthSession {
        AiAccess.activate(token); AiAccess.grant(token)
        return AuthSession(app, TokenStore(app)).also { it.adoptSynthetic(token, user) }
    }

    private fun shell(context: Context, auth: AuthSession): Context {
        val shell = NuphosApplication()
        ContextWrapper::class.java.getDeclaredMethod("attachBaseContext", Context::class.java).apply { isAccessible = true }.invoke(shell, context.applicationContext)
        fun set(name: String, value: Any) = NuphosApplication::class.java.getDeclaredField(name).also { it.isAccessible = true }.set(shell, value)
        set("authSession", auth)
        set("incomingShares", IncomingShares())
        set("localNotifications", LocalNotifications(shell, { user.id }, { true }))
        return object : ContextWrapper(context) { override fun getApplicationContext() = shell }
    }

    private fun count(tag: String) = compose.onAllNodesWithTag(tag, useUnmergedTree = true).fetchSemanticsNodes().size

    @Test fun aSecondTapDoesNotApproveTheHandoffThatMovesUp() {
        val auth = signedIn()
        val store = AgentStore(token, app)
        store.acceptMemberships(listOf(team), team.id)
        compose.setContent {
            val outer = LocalContext.current
            remember(outer) { Words.context = outer; outer }
            CompositionLocalProvider(LocalAgentStore provides store, LocalAuthSession provides auth, LocalPlansStore provides remember { PlansStore(token) },
                LocalConnectorsStore provides remember { ConnectorsStore(ConnectorApi(token)) }, LocalContext provides remember(outer) { shell(outer, auth) }) {
                NuphosTheme { HomeScreen(user, rememberNavController()) }
            }
        }
        compose.waitUntil(20_000) { count("home-tab-inbox") > 0 }
        compose.onNodeWithTag("home-tab-inbox").performClick()
        compose.waitUntil(20_000) { count("inbox-quick") == 2 && count("inbox-approve") == 1 }

        compose.onAllNodesWithTag("inbox-quick")[1].performClick()
        compose.onNodeWithTag("inbox-approve").performClick()
        compose.onNodeWithTag("inbox-decline").performClick()
        compose.waitUntil(20_000) { answered("/decisions/q1") == 1 }
        compose.waitForIdle()
        assertEquals(0, answered("/proposals/"))

        ShadowSystemClock.advanceBy(Duration.ofMillis(800))
        compose.onNodeWithTag("inbox-approve").performClick()
        compose.waitUntil(20_000) { answered("/proposals/p1/answer") == 1 }
    }

    private var view: View? = null
    private val owner = object : LifecycleOwner {
        val registry = LifecycleRegistry(this)
        override val lifecycle: Lifecycle get() = registry
    }

    private fun chat() {
        val auth = signedIn()
        val session = ChatSession(token, team.id, "s1", title = "Shop", aiAllowed = { true })
        compose.runOnUiThread { owner.registry.currentState = Lifecycle.State.RESUMED }
        compose.setContent {
            CompositionLocalProvider(LocalAuthSession provides auth, LocalLifecycleOwner provides owner) {
                view = LocalView.current
                LaunchedEffect(Unit) { VoiceOffer.refresh(token, force = true, teamId = team.id) }
                NuphosTheme { LiveCallHost(session) }
            }
        }
        compose.waitUntil(20_000) { compose.waitForIdle(); VoiceOffer.confirmed(token) }
    }

    @Test fun aCallThatFailedLetsTheScreenSleep() {
        val asked = java.util.concurrent.CountDownLatch(1)
        relay = FakeRelayServer({ _, _, _ -> asked.await(); 503 to "{}" })
        chat()
        compose.runOnUiThread { LiveCallRequest.sessionId = "s1" }
        compose.waitUntil(20_000) { count("mexerica-live-hang-up") == 1 }
        assertTrue(view!!.keepScreenOn)
        asked.countDown()
        compose.waitUntil(20_000) { count("mexerica-live-hang-up") == 0 }
        assertEquals(1, count("mexerica-live-call-strip"))
        assertFalse(view!!.keepScreenOn)
    }

    @Test fun aCallAskedAsTheAppLeavesDoesNotStartOnTheWayBack() {
        relay = FakeRelayServer({ _, _, _ -> 503 to "{}" })
        chat()
        compose.waitForIdle()
        compose.runOnUiThread { LiveCallRequest.sessionId = "s1"; owner.registry.currentState = Lifecycle.State.CREATED }
        compose.waitForIdle()
        assertFalse(LiveCallRequest.active)
        compose.runOnUiThread { owner.registry.currentState = Lifecycle.State.RESUMED }
        compose.waitForIdle()
        assertEquals(0, count("mexerica-live-call-strip"))
        assertTrue(relay!!.requests.isEmpty())
    }
}
