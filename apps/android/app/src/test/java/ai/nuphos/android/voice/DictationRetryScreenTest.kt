// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.voice

import ai.nuphos.android.MainActivity
import ai.nuphos.android.NuphosApplication
import ai.nuphos.android.R
import ai.nuphos.android.data.AccountApi
import ai.nuphos.android.data.BackendOrigin
import ai.nuphos.android.data.Http
import ai.nuphos.android.model.NuphosUser
import ai.nuphos.android.model.Team
import ai.nuphos.android.phone.PhoneRuntimeBundle
import ai.nuphos.android.session.AgentStore
import ai.nuphos.android.session.AiAccess
import ai.nuphos.android.session.AuthSession
import ai.nuphos.android.ui.LocalAgentStore
import ai.nuphos.android.ui.LocalAuthSession
import ai.nuphos.android.ui.chat.ChatComposer
import ai.nuphos.android.ui.theme.NuphosTheme
import android.content.Context
import androidx.activity.compose.setContent
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.junit4.v2.createEmptyComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import java.io.File
import kotlinx.coroutines.CompletableDeferred
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotSame
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.android.controller.ActivityController
import org.robolectric.annotation.Config
import org.robolectric.annotation.Implementation
import org.robolectric.annotation.Implements
import org.robolectric.annotation.ResourcesMode

/** The composer in the app's own Activity: what happens to a recording while the notice of its failure is open. */
@RunWith(RobolectricTestRunner::class)
@ResourcesMode(ResourcesMode.Mode.NATIVE)
@Config(sdk = [36], application = NuphosApplication::class, qualifiers = "en-rUS-w411dp-h891dp-notnight-xhdpi",
    instrumentedPackages = ["ai.nuphos.android.phone"], shadows = [DictationRetryScreenTest.NoBundledRuntime::class])
class DictationRetryScreenTest {
    /** The JVM has no native library directory, where the phone's own runtime is looked for. */
    @Implements(PhoneRuntimeBundle::class)
    class NoBundledRuntime {
        @Suppress("FunctionName", "UNUSED_PARAMETER")
        @Implementation fun __constructor__(context: Context) = Unit
        @Implementation fun getAvailable(): Boolean = false
    }

    private class Transport : WhisperTransport {
        var uploads = 0
        val sent = mutableListOf<File>()
        var reply = CompletableDeferred<Transcript>()
        override suspend fun transcribe(file: File, token: String, teamId: String, prompt: String): Transcript {
            uploads++; sent += file
            return reply.await()
        }
    }

    @get:Rule val compose = createEmptyComposeRule()

    private val token = "dictation-retry"
    private val app get() = RuntimeEnvironment.getApplication() as NuphosApplication
    private val transport = Transport()
    private var sends = 0
    private var limit = false
    private var chatOpen by mutableStateOf(true)
    private lateinit var client: OkHttpClient
    private lateinit var host: ActivityController<MainActivity>
    private lateinit var store: AgentStore

    @Suppress("UNCHECKED_CAST") private fun state(target: Any, name: String, value: Any) {
        (target.javaClass.getDeclaredField("$name\$delegate").also { it.isAccessible = true }.get(target) as MutableState<Any>).value = value
    }

    private fun recordings() = app.cacheDir.listFiles { file -> file.name.startsWith("dictation-") }.orEmpty().toList()

    private val services = VoiceServices(object : VoiceSettings { override var prompt = "" }, transport, {
        object : VoiceTake {
            private var file: File? = null
            override fun start() { file = File.createTempFile("dictation-", ".m4a", app.cacheDir).apply { writeText("synthetic audio") } }
            override fun level() = .5f
            override val full get() = limit
            override fun stop() = requireNotNull(file)
            override fun cancel() { file?.delete() }
        }
    }, microphonePermissionGranted = { true })

    @Before fun before() {
        client = Http.client
        Http.client = OkHttpClient.Builder().addInterceptor { chain ->
            // Coming back to the app asks for the AI consent again; nothing else answers here.
            val consent = chain.request().url.encodedPath.endsWith("/ai-consent")
            val body = if (consent) """{"version":"${AccountApi.AI_CONSENT_VERSION}","accepted":true}""" else "{}"
            Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(if (consent) 200 else 503).message("fixture")
                .body(body.toResponseBody(Http.jsonMedia)).build()
        }.build()
        BackendOrigin.bind(token, "https://dictation.example.test")
        host = Robolectric.buildActivity(MainActivity::class.java).setup()
        val auth = app.authSession
        AuthSession::class.java.getDeclaredField("token").also { it.isAccessible = true }.set(auth, token)
        AiAccess.activate(token)
        AiAccess.grant(token)
        store = AgentStore(token, app)
        state(store, "selectedTeam", Team("team", "Fixture"))
        show()
        state(auth, "state", AuthSession.State.SignedIn(NuphosUser.preview))
        compose.waitForIdle()
    }

    @After fun after() {
        store.disposeForConsent()
        host.close()
        AiAccess.clear()
        Http.client = client
        recordings().forEach { it.delete() }
    }

    private fun show() = host.get().setContent {
        NuphosTheme {
            CompositionLocalProvider(LocalAgentStore provides store, LocalAuthSession provides app.authSession, LocalVoiceServices provides services) {
                if (chatOpen) ChatComposer(isStreaming = false, onSend = { sends++; true })
            }
        }
    }

    private fun text(id: Int) = host.get().getString(id)
    private fun tap(id: Int) = compose.onNodeWithContentDescription(text(id)).performClick()
    private fun offered(id: Int) = compose.onAllNodesWithText(text(id)).fetchSemanticsNodes().size

    /** Speaks, asks for the words to be sent at once, and the phone is offline. */
    private fun failToSend() {
        compose.onNode(hasSetTextAction()).performTextInput("Existing")
        tap(R.string.shell_voice_input)
        tap(R.string.shell_voice_transcribe_send)
        compose.waitForIdle()
        fail()
    }

    private fun fail(with: Throwable = VoiceFailure(0)) {
        compose.runOnIdle { transport.reply.completeExceptionally(with) }
        compose.waitForIdle()
        transport.reply = CompletableDeferred()
    }

    private fun againWorksOnce() {
        val waiting = recordings().single()
        compose.onNodeWithText(text(R.string.try_again)).performClick()
        compose.waitForIdle()
        compose.runOnIdle { transport.reply.complete(Transcript("spoken words", "english")) }
        compose.waitForIdle()
        transport.reply = CompletableDeferred()
        assertEquals(listOf(waiting, waiting), transport.sent)
        assertEquals("nothing is sent by itself", 0, sends)
        assertEquals(emptyList<File>(), recordings())
    }

    @Test fun tryAgainSendsTheSameRecordingAndOnlyFillsTheDraft() {
        failToSend()
        againWorksOnce()
        compose.onNode(hasSetTextAction()).assertTextContains("Existing spoken words")
    }

    @Test fun cancelDeletesTheRecording() {
        failToSend()
        assertEquals(1, recordings().size)
        compose.onNodeWithText(text(R.string.cancel)).performClick()
        compose.waitForIdle()
        assertEquals(emptyList<File>(), recordings())
        assertEquals(0, offered(R.string.composer_voice_failed))
    }

    /** Speaks until the phone ends the recording by itself. */
    private fun reachTheLimit() {
        limit = false
        tap(R.string.shell_voice_input)
        compose.waitForIdle()
        limit = true
        compose.waitUntil(5_000) { offered(R.string.fixed_recording_interrupted) == 1 }
        compose.mainClock.advanceTimeBy(600_000)
        assertEquals("nothing is sent unasked", 0, transport.uploads)
        assertEquals(1, recordings().size)
        assertEquals(0, offered(R.string.composer_voice_failed))
    }

    @Test fun atTheLimitThePersonChoosesToTranscribe() {
        compose.onNode(hasSetTextAction()).performTextInput("Existing")
        reachTheLimit()
        host.pause().stop()
        host.restart().start().resume()
        compose.waitForIdle()
        assertEquals("still waiting after leaving the app", 1, recordings().size)
        compose.onNodeWithText(text(R.string.shell_voice_transcribe_edit)).performClick()
        compose.waitForIdle()
        fail()
        assertEquals(1, offered(R.string.composer_voice_failed))
        againWorksOnce()
        compose.onNode(hasSetTextAction()).assertTextContains("Existing spoken words")
    }

    @Test fun atTheLimitThePersonChoosesToDiscard() {
        reachTheLimit()
        compose.onNodeWithText(text(R.string.mexerica_drive_discard)).performClick()
        compose.waitForIdle()
        assertEquals(emptyList<File>(), recordings())
        assertEquals(0, offered(R.string.fixed_recording_interrupted))
        assertEquals(0, transport.uploads)
        compose.onNodeWithContentDescription(text(R.string.shell_voice_input)).assertExists()
    }

    @Test fun aFailureThatWouldRepeatOnlySaysWhy() {
        tap(R.string.shell_voice_input)
        tap(R.string.shell_voice_transcribe_edit)
        compose.waitForIdle()
        fail(VoiceFailure(413))
        assertEquals(0, offered(R.string.try_again))
        assertEquals(1, offered(R.string.composer_ok))
        assertEquals(emptyList<File>(), recordings())
    }

    @Test fun leavingTheAppKeepsOnlyTheRecordingThatWaits() {
        failToSend()
        host.pause().stop()
        assertEquals(1, recordings().size)
        host.restart().start().resume()
        compose.waitForIdle()
        againWorksOnce()

        // Recording, then sending: leaving the app stops both, as before.
        for (sending in listOf(false, true)) {
            tap(R.string.shell_voice_input)
            compose.waitForIdle()
            if (sending) { tap(R.string.shell_voice_transcribe_edit); compose.waitForIdle() }
            assertEquals(1, recordings().size)
            host.pause().stop()
            assertEquals(emptyList<File>(), recordings())
            host.restart().start().resume()
            compose.waitForIdle()
            assertEquals(0, offered(R.string.composer_voice_failed))
        }
    }

    @Test fun darkModeKeepsTheNoticeAndTheRecording() {
        failToSend()
        val before = host.get()
        RuntimeEnvironment.setQualifiers("+night")
        host.configurationChange()
        compose.waitForIdle()
        assertSame(before, host.get())
        againWorksOnce()
    }

    @Test fun anotherLanguageKeepsTheNoticeAndTheRecording() {
        failToSend()
        for (language in listOf("pt-rBR", "ur")) {
            val before = host.get()
            RuntimeEnvironment.setQualifiers("+$language")
            host.configurationChange()
            assertNotSame("the screen is drawn again", before, host.get())
            if (!host.get().window.decorView.isAttachedToWindow) host.visible()
            show()
            compose.waitForIdle()
            assertEquals(1, recordings().size)
            assertEquals(1, offered(R.string.try_again))
        }
        assertEquals("دوبارہ کوشش کریں", text(R.string.try_again))
        againWorksOnce()
    }

    @Test fun leavingTheChatAnotherTeamAndSigningOutDeleteTheRecording() {
        for (leave in listOf<() -> Unit>(
            { chatOpen = false },
            { state(store, "selectedTeam", Team("other", "Other")) },
            { app.authSession.onIdentityReset() },
        )) {
            failToSend()
            assertEquals(1, recordings().size)
            compose.runOnIdle(leave)
            compose.waitForIdle()
            assertEquals(emptyList<File>(), recordings())
            compose.runOnIdle { chatOpen = false }
            compose.waitForIdle()
            compose.runOnIdle { chatOpen = true }
            compose.waitForIdle()
        }
        assertEquals("no other team or account got it", 3, transport.uploads)
    }

    @Test fun openingTheAppDeletesARecordingLeftByAnInterruptedOne() {
        val left = File(app.cacheDir, "dictation-left.m4a").apply { writeText("synthetic audio") }
        val other = File(app.cacheDir, "transfer-left").apply { writeText("file") }
        app.onCreate()
        assertFalse(left.exists())
        assertTrue(other.exists())
        other.delete()
    }
}
