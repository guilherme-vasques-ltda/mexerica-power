// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.voice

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
import ai.nuphos.android.ui.chat.ChatComposer
import ai.nuphos.android.ui.theme.NuphosTheme
import android.app.Application
import android.content.Context
import android.content.ContextWrapper
import android.os.Looper
import android.view.View
import androidx.activity.ComponentActivity
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.performClick
import androidx.lifecycle.Lifecycle
import androidx.test.core.app.ApplicationProvider
import java.io.File
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.CompletableDeferred
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.After
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** The real composer: a screen that turns off leaves the app, which discards the dictation, so it stays on until the words arrive. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36], application = Application::class, qualifiers = "en-rUS-w411dp-h891dp-port-xhdpi")
class DictationScreenOnTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()
    private val context: Application = ApplicationProvider.getApplicationContext()
    private val words = CompletableDeferred<Transcript>()
    private var chatOpen by mutableStateOf(true)
    private lateinit var previous: OkHttpClient
    private lateinit var store: AgentStore
    private lateinit var view: View

    private val services = VoiceServices(object : VoiceSettings { override var prompt = "" }, object : WhisperTransport {
        override suspend fun transcribe(file: File, token: String, teamId: String, prompt: String) = words.await()
    }, {
        object : VoiceTake {
            private val file = File.createTempFile("dictation-", ".m4a", context.cacheDir)
            override fun start() = Unit
            override fun level() = .5f
            override fun stop() = file
            override fun cancel() { file.delete() }
        }
    }, microphonePermissionGranted = { true })

    @Before fun before() {
        previous = Http.client
        Http.client = OkHttpClient.Builder().addInterceptor { chain ->
            Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(503).message("fixture")
                .body("{}".toResponseBody(Http.jsonMedia)).build()
        }.build()
        AiAccess.activate(TOKEN)
        AiAccess.grant(TOKEN)
        val auth = AuthSession(context, TokenStore(context))
        auth.adoptSynthetic(TOKEN, NuphosUser(id = "me", email = "me@example.test", name = "Me"))
        store = AgentStore(TOKEN, context)
        store.acceptMemberships(listOf(Team("team", "Fixture")), "team")
        // An app object that is never started stands in for the app's own, holding only its drafts.
        val app = NuphosApplication()
        ContextWrapper::class.java.getDeclaredMethod("attachBaseContext", Context::class.java)
            .apply { isAccessible = true }.invoke(app, context)
        val shares = IncomingShares(ShareDraftStore(File(context.noBackupFilesDir, "dictation-screen-on")))
        NuphosApplication::class.java.getDeclaredField("incomingShares").apply { isAccessible = true }.set(app, shares)
        compose.setContent {
            view = LocalView.current
            val outer = LocalContext.current
            val shell = remember(outer) { object : ContextWrapper(outer) { override fun getApplicationContext() = app } }
            NuphosTheme(darkTheme = false) {
                CompositionLocalProvider(LocalContext provides shell, LocalAgentStore provides store, LocalAuthSession provides auth,
                    LocalVoiceServices provides services) {
                    if (chatOpen) ChatComposer(isStreaming = false, onSend = { true })
                }
            }
        }
        compose.waitUntil(20_000) { compose.waitForIdle(); shares.ready.value }
        assertFalse("before speaking", view.keepScreenOn)
        tap(R.string.shell_voice_input)
        assertTrue("recording", view.keepScreenOn)
        tap(R.string.shell_voice_transcribe_edit)
    }

    @After fun after() {
        store.disposeForConsent()
        AiAccess.clear()
        Http.client = previous
    }

    private fun tap(id: Int) {
        compose.onNodeWithContentDescription(compose.activity.getString(id)).performClick()
        compose.waitForIdle()
    }

    private fun assertOnlyUntil(what: String, ends: () -> Unit) {
        assertTrue("transcribing", view.keepScreenOn)
        ends()
        compose.waitForIdle()
        assertFalse(what, view.keepScreenOn)
    }

    @Test fun untilTheWordsArrive() {
        assertOnlyUntil("the words arrived") { compose.runOnIdle { words.complete(Transcript("spoken words", "english")) } }
        compose.onNode(hasSetTextAction()).assertTextContains("spoken words")
    }

    @Test fun untilItFails() = assertOnlyUntil("failed") { compose.runOnIdle { words.completeExceptionally(VoiceFailure(503)) } }

    @Test fun untilItIsCancelled() = assertOnlyUntil("cancelled") { tap(R.string.shell_voice_cancel) }

    @Test fun untilTheChatIsLeft() = assertOnlyUntil("the chat was left") { compose.runOnIdle { chatOpen = false } }

    @Test fun untilTheAppIsLeft() = assertOnlyUntil("the app was left") {
        compose.activityRule.scenario.moveToState(Lifecycle.State.CREATED)
        compose.activityRule.scenario.moveToState(Lifecycle.State.RESUMED)
    }

    /** The phone's own recognizer has no time limit: one that never answers must not hold the screen for good. */
    @Test fun neverForGood() {
        assertTrue("transcribing", view.keepScreenOn)
        shadowOf(Looper.getMainLooper()).idleFor(4, TimeUnit.MINUTES)
        assertTrue("still in time", view.keepScreenOn)
        shadowOf(Looper.getMainLooper()).idleFor(2, TimeUnit.MINUTES)
        assertFalse("no answer", view.keepScreenOn)
        compose.onNodeWithContentDescription(compose.activity.getString(R.string.shell_voice_cancel)).assertExists()
    }

    private companion object { const val TOKEN = "dictation-screen-on" }
}
