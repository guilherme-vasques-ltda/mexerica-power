package ai.nuphos.android.mexerica.teamnotice

import ai.nuphos.android.ui.theme.NuphosTheme
import android.graphics.Bitmap
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File
import java.time.Instant

/** What the server's team-notice/routes.mongo.test.ts pins, and one a version behind (MEP-1794). */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36], application = android.app.Application::class, qualifiers = "pt-rBR-w411dp-h820dp-xhdpi")
class TeamNoticeTest {
    @get:Rule val compose = createComposeRule()
    private var closed: String? = null
    private val long = "Sexta-feira a padaria fecha às 14h para a troca do forno. Os pedidos de <b>sábado</b> precisam entrar até quinta às 18h. Dúvidas com a Marina, no canal de entregas."

    private fun answer(text: String, revision: String = "one", until: Instant = Instant.now().plusSeconds(3600), version: Int = 1) =
        """{"version":$version,"maxChars":200,"notice":{"text":"$text","until":"$until","revision":"$revision"}}"""

    private fun model(read: suspend () -> String) = TeamNoticeModel(read, { closed }) { closed = it }

    @Test fun readsOnlyWhatItKnowsAndIsStillInForce() {
        assertEquals("Oi", TeamNotice.parse(answer("Oi"))?.text)
        for (body in listOf("{}", "<html>", """{"version":1,"maxChars":200,"notice":null}""", answer("Oi", version = 2),
            answer(" "), answer("Oi", until = Instant.now().minusSeconds(1)))) assertNull(body, TeamNotice.parse(body))
    }

    @Test fun closingLastsUntilAnotherNotice() = runTest {
        var body = answer("Oi")
        val first = model { body }
        first.load()
        first.dismiss()
        assertNull(first.notice)
        model { body }.let { it.load(); assertNull(it.notice) }
        body = answer("Voltamos segunda", "two")
        first.load()
        assertEquals("Voltamos segunda", first.notice?.text)
    }

    @Test fun anOlderServerShowsNothingAndAFailureKeepsTheScreen() = runTest {
        var fails = true
        val model = model { if (fails) error("404") else answer("Oi") }
        model.load()
        assertNull(model.notice)
        fails = false
        model.load()
        fails = true
        model.load()
        assertEquals("Oi", model.notice?.text)
    }

    private fun card(dark: Boolean) {
        val model = model { answer(long) }
        compose.setContent {
            NuphosTheme(darkTheme = dark) {
                Surface(Modifier.fillMaxWidth().testTag("page"), color = MaterialTheme.colorScheme.background) {
                    LaunchedEffect(Unit) { model.load() }
                    Box { TeamNoticeCard(model) }
                }
            }
        }
        compose.waitForIdle()
        compose.onNodeWithText(long).assertExists()
        System.getenv("TEAM_NOTICE_SHOTS_DIR")?.let { dir ->
            File(dir).mkdirs()
            File(dir, "android-recado-${if (dark) "escuro" else "claro"}.png").outputStream().use {
                compose.onNodeWithTag("page").captureToImage().asAndroidBitmap().compress(Bitmap.CompressFormat.PNG, 100, it)
            }
        }
        compose.onNodeWithTag("team-notice-dismiss").performClick()
        compose.waitForIdle()
        assertEquals(0, compose.onAllNodesWithTag("team-notice").fetchSemanticsNodes().size)
        assertEquals("one", closed)
    }

    @Test fun theWholeTextShowsAndClosesLight() = card(false)
    @Test fun theWholeTextShowsAndClosesDark() = card(true)
}
