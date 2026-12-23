package ai.nuphos.android.mexerica.officialmcp

import ai.nuphos.android.R
import ai.nuphos.android.ui.theme.NuphosTheme
import android.graphics.Bitmap
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.unit.dp
import androidx.test.core.app.ApplicationProvider
import coil3.ImageLoader
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/** A connector whose sign-in only returns to a computer: the card says where to connect and offers no button. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36], application = android.app.Application::class, qualifiers = "pt-rBR-w411dp-h120dp-xhdpi")
class OfficialMcpComputerCardTest {
    @get:Rule val compose = createComposeRule()

    private fun show(dark: Boolean) {
        val app = ApplicationProvider.getApplicationContext<android.app.Application>()
        val loader = ImageLoader(app)
        val bling = OfficialMcpProvider("bling", available = true, broadOnly = false, connection = null, desktopOnly = true)
        compose.setContent {
            NuphosTheme(darkTheme = dark) {
                Surface(color = MaterialTheme.colorScheme.background) {
                    Surface(Modifier.padding(16.dp)) { OfficialMcpCardRow(bling, loader, RoundedCornerShape(20.dp), last = true) {} }
                }
            }
        }
        compose.onNodeWithText("Bling").assertIsDisplayed()
        compose.onNodeWithText(app.getString(R.string.mexerica_official_mcp_on_computer)).assertIsDisplayed()
        compose.onAllNodesWithText(app.getString(R.string.mexerica_catalog_connect)).assertCountEquals(0)
        save(if (dark) "escuro" else "claro")
    }

    /** With OFFICIAL_MCP_SHOTS_DIR set, the card is also saved as PNG. */
    private fun save(name: String) {
        val dir = System.getenv("OFFICIAL_MCP_SHOTS_DIR") ?: return
        Thread.sleep(1_500)
        compose.waitForIdle()
        File(dir).mkdirs()
        File(dir, "$name.png").outputStream().use { compose.onRoot().captureToImage().asAndroidBitmap().compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    @Test fun theCardPointsToTheComputerInLight() = show(dark = false)

    @Test fun theCardPointsToTheComputerInDark() = show(dark = true)
}
