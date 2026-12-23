package ai.nuphos.android.mexerica.notifications

import ai.nuphos.android.R
import ai.nuphos.android.ui.profile.ProfileContent
import ai.nuphos.android.ui.theme.NuphosTheme
import android.graphics.Bitmap
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.test.core.app.ApplicationProvider
import java.io.File
import java.time.Instant
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** The account sheet's Do not disturb. With SILENCE_SHOTS_DIR set, the light and dark runs save it as PNG. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36], application = android.app.Application::class, qualifiers = "pt-rBR-w411dp-h1600dp-xhdpi")
class NoticeSilenceScreenTest {
    @get:Rule val compose = createComposeRule()
    private val sent = mutableListOf<String?>()
    private var fails = false

    private fun text(id: Int) = ApplicationProvider.getApplicationContext<android.app.Application>().getString(id)

    private fun show(dark: Boolean = false) {
        val model = NoticeSilenceModel { _, body ->
            val choice = body?.get("choice")?.stringValue
            sent += choice
            if (fails) throw java.io.IOException("offline")
            val until = when (choice) {
                "one_hour" -> "\"${Instant.now().plusSeconds(3_600)}\""
                "manual" -> "\"manual\""
                else -> "null"
            }
            """{"version":1,"silencedUntil":$until}"""
        }
        compose.setContent {
            NuphosTheme(darkTheme = dark) {
                LaunchedEffect(model) { model.load() }
                Surface(color = MaterialTheme.colorScheme.background) {
                    ProfileContent(
                        canWithdraw = false, consentBusy = false, consentError = null,
                        onDevices = {}, onTwoFactor = {}, onPrivacy = {}, onWithdraw = {}, onDeletion = {},
                        voiceSettings = {}, page = ai.nuphos.android.mexerica.settings.SettingsPage.Notifications,
                        noticeSilence = if (model.offered) ({ NoticeSilenceRows(model) }) else null,
                    )
                }
            }
        }
        compose.waitForIdle()
    }

    private fun tap(tag: String) {
        compose.onNodeWithTag(tag).performClick()
        compose.waitForIdle()
    }

    @Test fun pausesShowsUntilWhenAndResumes() = pauseAndResume(dark = false)

    @Test fun pausesShowsUntilWhenAndResumesInDark() = pauseAndResume(dark = true)

    private fun pauseAndResume(dark: Boolean) {
        val theme = if (dark) "escuro" else "claro"
        show(dark)
        compose.onNodeWithText(text(R.string.mexerica_silence_title)).performScrollTo().assertIsDisplayed()
        save("android-$theme-1-desligado")
        tap("notices-pause")
        for (choice in listOf("one_hour", "two_hours", "morning", "manual")) compose.onNodeWithTag("notices-$choice").assertIsDisplayed()
        tap("notices-one_hour")
        compose.onNodeWithTag("notices-paused").assertIsDisplayed()
        save("android-$theme-2-pausado")
        tap("notices-resume")
        compose.onNodeWithTag("notices-pause").assertIsDisplayed()
        assertEquals(listOf(null, "one_hour", "off"), sent)
    }

    @Test fun aChangeThatIsNotSavedSaysSoAndKeepsThePause() {
        show()
        tap("notices-pause")
        tap("notices-manual")
        compose.onNodeWithText(text(R.string.mexerica_silence_paused_by_hand)).assertIsDisplayed()
        fails = true
        tap("notices-resume")
        compose.onNodeWithTag("notices-save-failed").assertIsDisplayed()
        compose.onNodeWithTag("notices-paused").assertIsDisplayed()
    }

    @Test fun offlineOffersToTryAgain() {
        fails = true
        show()
        compose.onAllNodesWithTag("notices-pause").assertCountEquals(0)
        fails = false
        tap("notices-retry")
        compose.onNodeWithTag("notices-pause").assertIsDisplayed()
    }

    private fun save(name: String) {
        val dir = System.getenv("SILENCE_SHOTS_DIR") ?: return
        File(dir).mkdirs()
        File(dir, "$name.png").outputStream().use {
            compose.onRoot().captureToImage().asAndroidBitmap().compress(Bitmap.CompressFormat.PNG, 100, it)
        }
    }
}
