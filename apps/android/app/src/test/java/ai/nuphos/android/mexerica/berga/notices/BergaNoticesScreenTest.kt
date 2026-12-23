package ai.nuphos.android.mexerica.berga.notices

import ai.nuphos.android.R
import ai.nuphos.android.ui.theme.NuphosTheme
import android.graphics.Bitmap
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsOff
import androidx.compose.ui.test.assertIsOn
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.dp
import androidx.test.core.app.ApplicationProvider
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** The Tower's notices. With NOTICES_SHOTS_DIR set, each run saves what it shows as PNG. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36], application = android.app.Application::class, qualifiers = "pt-rBR-w411dp-h1100dp-xhdpi")
class BergaNoticesScreenTest {
    @get:Rule val compose = createComposeRule()
    private val opened = mutableListOf<String>()
    private var reply = BergaNoticesTest.FULL

    private fun text(id: Int) = ApplicationProvider.getApplicationContext<android.app.Application>().getString(id)

    private fun show(dark: Boolean = false) {
        val model = BergaNoticesModel { _, _ -> reply }
        compose.setContent {
            NuphosTheme(darkTheme = dark) {
                LaunchedEffect(model) { model.refresh() }
                Surface(color = MaterialTheme.colorScheme.background) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                        BergaNoticesSection(model, header = { title, count -> Text("$title $count") }) { opened += it }
                    }
                }
            }
        }
        compose.waitForIdle()
    }

    private fun tap(tag: String) {
        compose.onNodeWithTag(tag).performClick()
        compose.waitForIdle()
    }

    @Test fun answersAndUndoes() = answerAndUndo("claro", dark = false)

    @Test fun answersAndUndoesInDark() = answerAndUndo("escuro", dark = true)

    @Test
    @Config(qualifiers = "ur-w411dp-h1100dp-xhdpi")
    fun fitsRightToLeft() = answerAndUndo("urdu", dark = false)

    private fun answerAndUndo(name: String, dark: Boolean) {
        show(dark)
        compose.onNodeWithText(text(R.string.mexerica_notices_learned_help)).assertIsDisplayed()
        compose.onAllNodesWithTag("berga-answer:later:s.a.n1").assertCountEquals(0)
        tap("berga-kept")
        compose.onNodeWithTag("berga-answer:earlier:s.k.n1").assertIsDisplayed()
        compose.onAllNodesWithTag("berga-answer:later:s.k.n1").assertCountEquals(0)
        save("android-$name-1-avisos")
        reply = reply.replace("\"learned\"", "\"ruleCreated\":\"mail:1:a\",\"learned\"")
        tap("berga-answer:never:s.a.n1")
        compose.onNodeWithTag("berga-rule-created").assertIsDisplayed()
        save("android-$name-2-virou-regra")
        reply = BergaNoticesTest.OLD
        tap("berga-rule-created-action")
        compose.onAllNodesWithTag("berga-rule-created").assertCountEquals(0)
        compose.onAllNodesWithText(text(R.string.mexerica_notices_learned_help)).assertCountEquals(0)
    }

    @Test fun keepsTheSummaryDaily() = keepDaily("claro", dark = false)

    @Test fun keepsTheSummaryDailyInDark() = keepDaily("escuro", dark = true)

    private fun keepDaily(name: String, dark: Boolean) {
        reply = BergaNoticesTest.SLOWING
        show(dark)
        compose.onAllNodesWithTag("berga-daily-switch").assertCountEquals(0)
        save("android-$name-3-aviso")
        reply = BergaNoticesTest.DAILY
        tap("berga-keep-daily")
        compose.onAllNodesWithTag("berga-keep-daily").assertCountEquals(0)
        compose.onNodeWithTag("berga-daily-switch").assertIsOn()
        save("android-$name-4-mantido")
        reply = BergaNoticesTest.BETWEEN
        tap("berga-daily-switch")
        compose.onNodeWithTag("berga-daily-switch").assertIsOff()
        save("android-$name-5-dias-sem-resumo")
    }

    @Test fun anOlderServerHasNoDailyChoice() {
        show()
        compose.onAllNodesWithTag("berga-daily-switch").assertCountEquals(0)
        compose.onAllNodesWithTag("berga-keep-daily").assertCountEquals(0)
    }

    @Test fun opensTheConversation() {
        show()
        compose.onAllNodesWithText(text(R.string.mexerica_open)).onFirst().performClick()
        compose.waitForIdle()
        assertEquals(listOf("s9"), opened)
    }

    private fun save(name: String) {
        val dir = System.getenv("NOTICES_SHOTS_DIR") ?: return
        File(dir).mkdirs()
        File(dir, "$name.png").outputStream().use {
            compose.onRoot().captureToImage().asAndroidBitmap().compress(Bitmap.CompressFormat.PNG, 100, it)
        }
    }
}
