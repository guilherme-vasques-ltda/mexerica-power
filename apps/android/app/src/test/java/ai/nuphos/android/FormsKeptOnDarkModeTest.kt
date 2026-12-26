// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android

import ai.nuphos.android.data.BackendOrigin
import ai.nuphos.android.data.Http
import ai.nuphos.android.mexerica.notes.MexericaNotesPage
import ai.nuphos.android.mexerica.people.MexericaPeoplePage
import ai.nuphos.android.model.ToolCard
import ai.nuphos.android.phone.PhoneRuntimeBundle
import ai.nuphos.android.session.AiAccess
import ai.nuphos.android.ui.chat.ToolCardView
import ai.nuphos.android.ui.chats.EditBotSheet
import ai.nuphos.android.ui.theme.DarkScheme
import ai.nuphos.android.ui.theme.LightScheme
import ai.nuphos.android.ui.theme.LocalDarkTheme
import ai.nuphos.android.ui.theme.NuphosTheme
import android.content.Context
import android.graphics.drawable.ColorDrawable
import android.view.Window
import androidx.activity.compose.setContent
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.junit4.v2.createEmptyComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextReplacement
import androidx.core.view.WindowCompat
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertSame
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
import org.robolectric.shadows.ShadowDialog

/**
 * The app's own Activity under its own manifest: a form half written when the phone turns dark by itself, and light again,
 * and what is drawn outside Compose, which nothing makes again.
 */
@RunWith(RobolectricTestRunner::class)
@ResourcesMode(ResourcesMode.Mode.NATIVE) // Android's own themes: the other mode leaves Theme.rebase out.
@Config(sdk = [36], application = NuphosApplication::class, qualifiers = "en-rUS-w411dp-h891dp-notnight-xhdpi",
    instrumentedPackages = ["ai.nuphos.android.phone"], shadows = [FormsKeptOnDarkModeTest.NoBundledRuntime::class])
class FormsKeptOnDarkModeTest {
    /** The JVM has no native library directory, where the phone's own runtime is looked for. */
    @Implements(PhoneRuntimeBundle::class)
    class NoBundledRuntime {
        @Suppress("FunctionName", "UNUSED_PARAMETER")
        @Implementation fun __constructor__(context: Context) = Unit
        @Implementation fun getAvailable(): Boolean = false
    }

    @get:Rule val compose = createEmptyComposeRule()

    private val token = "note-dark-mode"
    private lateinit var client: OkHttpClient
    private lateinit var host: ActivityController<MainActivity>
    private var dark = false

    @Before fun before() {
        client = Http.client
        Http.client = OkHttpClient.Builder().addInterceptor { chain ->
            val body = """{"personalNotes":true,"personalPeople":true,"version":1,"notes":[],"people":[]}"""
            Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(200).message("fixture")
                .body(body.toResponseBody(Http.jsonMedia)).build()
        }.build()
        BackendOrigin.bind(token, "https://notes.example.test")
        AiAccess.activate(token)
        AiAccess.grant(token)
        host = Robolectric.buildActivity(MainActivity::class.java).setup()
    }

    private fun show(form: @Composable () -> Unit) = host.get().setContent {
        NuphosTheme {
            dark = LocalDarkTheme.current
            form()
        }
    }

    private fun tap(tag: String) {
        compose.waitUntil(10_000) { compose.onAllNodesWithTag(tag).fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithTag(tag).performClick()
    }

    @After fun after() {
        host.close()
        AiAccess.clear()
        Http.client = client
    }

    private fun lightIcons(window: Window = host.get().window) = !WindowCompat.getInsetsController(window, window.decorView).isAppearanceLightStatusBars

    private fun turn(night: Boolean) {
        RuntimeEnvironment.setQualifiers(if (night) "+night" else "+notnight")
        host.configurationChange()
        compose.waitForIdle()
    }

    private fun staysThroughDarkAndLight() {
        val before = host.get()
        val field = compose.onAllNodes(hasSetTextAction())[0]
        field.performTextReplacement("Half written")
        assertEquals(false, dark)
        assertEquals(false, lightIcons())
        for (night in listOf(true, false)) {
            turn(night)
            assertSame("the same screen", before, host.get())
            field.assertTextContains("Half written")
            assertEquals(night, dark)
            assertEquals("the clock and battery stay readable", night, lightIcons())
            assertEquals("the window behind the screen", (if (night) DarkScheme else LightScheme).background.toArgb(),
                (host.get().window.decorView.background as ColorDrawable).color)
        }
    }

    @Test fun aNote() {
        show { MexericaNotesPage(token, "team", "ana", onBack = {}) }
        tap("notes-add")
        staysThroughDarkAndLight()
    }

    @Test fun aPerson() {
        show { MexericaPeoplePage(token, "team", "ana", openConversation = {}, onBack = {}) }
        tap("people-add")
        staysThroughDarkAndLight()
    }

    @Test fun aBotsNameAndInstructions() {
        show { EditBotSheet("bot", "Nina", "", null, null, onSave = { _, _, _ -> }, onDismiss = {}) }
        staysThroughDarkAndLight()
    }

    @Test fun theClockOverAnOpenDocumentTurnsWithIt() {
        show { ToolCardView(ToolCard.Artifact("doc", "Plan", "markdown", "Text"), onLink = {}) }
        tap("artifact-card")
        compose.onNodeWithTag("tool-card-panel").assertExists()
        val document = ShadowDialog.getLatestDialog()
        assertEquals(false, lightIcons(document.window!!))
        for (night in listOf(true, false)) {
            turn(night)
            assertSame("the document stays open", document, ShadowDialog.getLatestDialog())
            assertEquals(night, lightIcons(document.window!!))
        }
    }

    @Test fun aQuestionAskedAfterTheChangeIsDarkToo() {
        var asking by mutableStateOf(false)
        show { if (asking) AlertDialog(onDismissRequest = {}, confirmButton = {}, text = { Text("Discard?") }) }
        turn(true)
        asking = true
        compose.waitForIdle()
        assertEquals(true, lightIcons(ShadowDialog.getLatestDialog().window!!))
    }
}
