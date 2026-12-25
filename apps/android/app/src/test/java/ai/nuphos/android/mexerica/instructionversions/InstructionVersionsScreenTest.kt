package ai.nuphos.android.mexerica.instructionversions

import ai.nuphos.android.ui.chats.EditBotSheet
import ai.nuphos.android.ui.theme.NuphosTheme
import android.graphics.Bitmap
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.unit.dp
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/** A Bot's earlier instructions on screen, and the way to them in Edit Bot (MEP-1792). */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36], application = android.app.Application::class, qualifiers = "pt-rBR-w411dp-h820dp-xhdpi")
class InstructionVersionsScreenTest {
    @get:Rule val compose = createComposeRule()
    private val old = "Você cuida do atendimento da loja.\n\n- Responda em até uma hora.\n- Nunca prometa desconto sem me perguntar."
    private val now = "Você cuida do atendimento da loja.\n\n- Responda em até uma hora."
    private var current = now
    private var announced = 1
    private var erases = 1
    private var items = """{"revision":3,"source":"person","createdAt":"2026-12-22T17:10:00.000Z"},{"revision":2,"source":"card","createdAt":"2026-12-18T12:30:00.000Z"},{"revision":1,"source":"earlier"}"""

    private fun model() = InstructionVersionsModel(InstructionVersionsApi("t1", "b1") { method, path, _, _ ->
        when {
            path.endsWith("capabilities") -> """{"instructionVersions":$announced,"instructionVersionDelete":$erases}"""
            method == "DELETE" -> """{"deleted":true}""".also { items = items.replace(""",{"revision":1,"source":"earlier"}""", "") }
            method == "POST" -> """{"instructions":${org.json.JSONObject.quote(old)},"revision":4}"""
            path.endsWith("/versions") -> """{"items":[$items]}"""
            path.endsWith("/versions/3") -> """{"item":{"revision":3,"source":"person","instructions":${org.json.JSONObject.quote(current)}}}"""
            else -> """{"item":{"revision":1,"source":"earlier","instructions":${org.json.JSONObject.quote(old)}}}"""
        }
    })

    private fun shot(name: String, dark: Boolean) {
        compose.waitForIdle()
        val dir = System.getenv("INSTRUCTION_VERSIONS_SHOTS_DIR") ?: return
        File(dir).mkdirs()
        File(dir, "android-$name-${if (dark) "escuro" else "claro"}.png").outputStream().use {
            compose.onNodeWithTag("page").captureToImage().asAndroidBitmap().compress(Bitmap.CompressFormat.PNG, 100, it)
        }
    }

    private var restored: String? = null

    private fun content(dark: Boolean = false, unsaved: Boolean = false) {
        val model = model()
        compose.setContent {
            NuphosTheme(darkTheme = dark) {
                Surface(Modifier.fillMaxSize().testTag("page"), color = MaterialTheme.colorScheme.background) {
                    LaunchedEffect(Unit) {
                        model.askOffer()
                        model.load()
                    }
                    Box(Modifier.padding(top = 24.dp)) { InstructionVersionsContent(model, unsaved) { restored = it } }
                }
            }
        }
        compose.waitForIdle()
    }

    private fun versions(dark: Boolean) {
        content(dark)
        shot("lista", dark)
        compose.onNodeWithTag("instruction-version:3").assertIsNotEnabled()
        compose.onNodeWithTag("instruction-version:1").performClick()
        compose.onNodeWithTag("instruction-version-text").assertTextEquals(old)
        shot("versao", dark)
        compose.onNodeWithTag("instruction-version-restore").performClick()
        assertEquals(null, restored)
        compose.onNodeWithTag("instruction-version-confirm").performClick()
        compose.waitForIdle()
        assertEquals(old, restored)
    }

    @Test fun pickReadAndRestoreLight() = versions(false)
    @Test fun pickReadAndRestoreDark() = versions(true)

    @Test fun nothingKeptYet() {
        items = ""
        content()
        compose.onNodeWithText("Não há versões anteriores").assertExists()
        shot("vazio", false)
    }

    @Test fun unsavedEditsHoldTheRestore() {
        content(unsaved = true)
        compose.onNodeWithTag("instruction-version:1").performClick()
        compose.onNodeWithTag("instruction-version-restore").assertIsNotEnabled()
        compose.onNodeWithText("Salve ou desfaça suas edições antes de restaurar uma versão.").assertExists()
    }

    @Test fun theSameTextHasNothingToRestore() {
        current = old
        content()
        compose.onNodeWithTag("instruction-version:1").performClick()
        compose.onNodeWithTag("instruction-version-restore").assertIsNotEnabled()
        compose.onNodeWithText("Esta versão tem o mesmo texto da atual.").assertExists()
    }

    private fun editor(text: String = now) {
        val model = model()
        compose.setContent {
            NuphosTheme(darkTheme = false) {
                EditBotSheet("b1", "Atendimento", "mexerica-01", null, text, { _, _, _ -> }, {}) { unsaved, onRestored ->
                    InstructionVersionsEntry(model, unsaved, onRestored)
                }
            }
        }
        compose.waitForIdle()
    }

    @Test fun theEditorTakesTheRestoredText() {
        editor()
        compose.onNodeWithTag("instruction-versions-open").performScrollTo().performClick()
        compose.waitForIdle()
        compose.onNodeWithTag("instruction-version:1").performClick()
        compose.onNodeWithTag("instruction-version-restore").assertIsEnabled().performClick()
        compose.onNodeWithTag("instruction-version-confirm").performClick()
        compose.waitForIdle()
        compose.onNodeWithTag("edit-bot-instructions").assertTextEquals(old)
    }

    @Test fun theTextTheEditorOpenedWithComesBackAfterAChangeElsewhere() {
        editor(old)
        compose.onNodeWithTag("instruction-versions-open").performScrollTo().performClick()
        compose.waitForIdle()
        compose.onNodeWithTag("instruction-version:1").performClick()
        compose.onNodeWithTag("instruction-version-restore").assertIsEnabled()
    }

    @Test fun anOlderServerKeepsTheEditorAsItWas() {
        announced = 0
        editor()
        assertEquals(0, compose.onAllNodesWithTag("instruction-versions-open").fetchSemanticsNodes().size)
    }

    private fun delete(dark: Boolean) {
        content(dark, unsaved = true)
        compose.onNodeWithTag("instruction-version:1").performClick()
        shot("excluir", dark)
        compose.onNodeWithTag("instruction-version-delete").performClick()
        compose.onNodeWithText("Excluir a versão 1?").assertExists()
        compose.onNodeWithTag("instruction-version-delete-confirm").performClick()
        compose.waitForIdle()
        assertEquals(0, compose.onAllNodesWithTag("instruction-version:1").fetchSemanticsNodes().size)
        compose.onNodeWithTag("instruction-version:2").assertIsEnabled()
        assertEquals(null, restored)
        shot("excluida", dark)
    }

    @Test fun deleteAfterConfirmingLight() = delete(false)
    @Test fun deleteAfterConfirmingDark() = delete(true)

    @Test fun aServerThatErasesNoneHasNoButton() {
        erases = 0
        content()
        compose.onNodeWithTag("instruction-version:1").performClick()
        compose.onNodeWithTag("instruction-version-restore").assertExists()
        assertEquals(0, compose.onAllNodesWithTag("instruction-version-delete").fetchSemanticsNodes().size)
    }
}
