package ai.nuphos.android.ui.chats

import ai.nuphos.android.R
import ai.nuphos.android.ui.agent.ConversationRowInteractions
import ai.nuphos.android.ui.theme.NuphosTheme
import android.graphics.Bitmap
import androidx.compose.foundation.layout.*
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeRight
import androidx.compose.ui.unit.dp
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/** MEP-1435: the revealed swipe button keeps its white icon and word readable in both themes. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36], application = android.app.Application::class, qualifiers = "pt-rBR-w411dp-h300dp-xhdpi")
class BotRowSwipeColorTest {
    @get:Rule val compose = createComposeRule()

    private fun contrastWithWhiteOfTheButton(dark: Boolean): Float {
        compose.setContent {
            NuphosTheme(darkTheme = dark) {
                Surface(Modifier.fillMaxWidth().testTag("page"), color = MaterialTheme.colorScheme.background) {
                    val pin = BotSwipeAction("pin", stringResource(R.string.pins_pin), painterResource(R.drawable.bot_pin), invoke = {})
                    BotRowSwipe("bot", pin, null, ConversationRowInteractions(), emptyList()) {
                        Surface(color = MaterialTheme.colorScheme.background) {
                            Text("Ana", Modifier.fillMaxWidth().padding(24.dp))
                        }
                    }
                }
            }
        }
        compose.onNodeWithTag("bot-swipe:bot").performTouchInput { swipeRight(startX = left, endX = left + width / 4f) }
        compose.waitForIdle()
        System.getenv("SWIPE_SHOTS_DIR")?.let { dir ->
            File(dir).mkdirs()
            File(dir, "swipe-${if (dark) "escuro" else "claro"}.png").outputStream().use {
                compose.onNodeWithTag("page").captureToImage().asAndroidBitmap().compress(Bitmap.CompressFormat.PNG, 100, it)
            }
        }
        val button = compose.onNodeWithTag("swipe-pin:bot").captureToImage().asAndroidBitmap()
        return 1.05f / (Color(button.getPixel(4, 4)).luminance() + 0.05f)
    }

    @Test fun light() = assertTrue(contrastWithWhiteOfTheButton(dark = false) >= 4.5f)

    @Test fun dark() = assertTrue(contrastWithWhiteOfTheButton(dark = true) >= 4.5f)
}
