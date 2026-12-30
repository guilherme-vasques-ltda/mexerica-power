package ai.nuphos.android.mexerica.whatsapp

import ai.nuphos.android.ui.theme.NuphosTheme
import android.graphics.Bitmap
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.unit.dp
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/** MEP-1820: the screen says what happens to messages on the bot's computer, before and after a time is picked. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36], application = android.app.Application::class, qualifiers = "pt-rBR-w411dp-h900dp-xhdpi")
class WhatsappRetentionScreenTest {
    @get:Rule val compose = createComposeRule()

    private val unset = "Ainda não escolhido"
    private val unsetHelp = "Enquanto você não escolher, as mensagens ficam no computador do Agente, mas saem do app depois de 90 dias."
    private val help = "Depois desse prazo, as mensagens também são apagadas do computador do Agente."

    private fun show(name: String, chosen: Boolean, host: Boolean, dark: Boolean = false) {
        val model = WhatsappModel(WhatsappApi { _, _, _, _ -> error("not asked") }, "t1", "b1")
        val capabilities = WhatsappCapabilities(1, listOf("code"), WhatsappContract.WAKE, WhatsappContract.POWER, WhatsappContract.SEND_MODES,
            15, 1440, listOf(7, 30, 90), localDisconnect = true, host = host)
        compose.setContent {
            NuphosTheme(darkTheme = dark) {
                Surface(Modifier.fillMaxWidth().testTag("page"), color = MaterialTheme.colorScheme.background) {
                    Column(Modifier.padding(16.dp)) {
                        WhatsappSettingsSection(model, capabilities, WhatsappSettings("on-demand", 60, "view", "ask", 30, chosen))
                    }
                }
            }
        }
        compose.waitForIdle()
        System.getenv("WHATSAPP_SHOTS_DIR")?.let { dir ->
            File(dir).mkdirs()
            File(dir, "$name.png").outputStream().use {
                compose.onNodeWithTag("page").captureToImage().asAndroidBitmap().compress(Bitmap.CompressFormat.PNG, 100, it)
            }
        }
    }

    private fun shown(text: String, times: Int) = assertEquals(text, times, compose.onAllNodesWithText(text).fetchSemanticsNodes().size)

    @Test fun noTimePicked() {
        show("android-sem-escolha-claro", chosen = false, host = true)
        shown(unset, 1)
        shown(unsetHelp, 1)
        shown(help, 0)
    }

    @Test fun noTimePickedInTheDark() {
        show("android-sem-escolha-escuro", chosen = false, host = true, dark = true)
        shown(unsetHelp, 1)
    }

    @Test fun timePicked() {
        show("android-30-dias-claro", chosen = true, host = true)
        shown(unset, 0)
        shown(help, 1)
        shown(unsetHelp, 0)
    }

    @Test fun theServerKeepsTheMessages() {
        show("android-servidor-claro", chosen = true, host = false)
        shown(help, 0)
        shown(unsetHelp, 0)
    }
}
