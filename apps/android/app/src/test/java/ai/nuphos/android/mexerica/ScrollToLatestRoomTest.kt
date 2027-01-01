package ai.nuphos.android.mexerica

import ai.nuphos.android.model.ChatRow
import ai.nuphos.android.ui.chat.TranscriptList
import ai.nuphos.android.ui.theme.NuphosTheme
import androidx.compose.foundation.layout.height
import androidx.compose.material3.Text
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeDown
import androidx.compose.ui.unit.dp
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36], application = android.app.Application::class, qualifiers = "en-rUS-w411dp-h891dp-xhdpi")
class ScrollToLatestRoomTest {
    @get:Rule val compose = createComposeRule()

    @Test fun scrollToLatestIsLeftOutWhileItDoesNotFit() {
        val cover = mutableStateOf(0.dp)
        compose.setContent {
            NuphosTheme {
                TranscriptList(
                    rows = List(60) { ChatRow.AssistantText("row-$it", "m-$it", "x", false) },
                    latestRequest = 0,
                    modifier = Modifier.height(300.dp),
                    bottomInset = cover.value,
                ) { Text("row", Modifier.height(40.dp)) }
            }
        }
        compose.onNodeWithTag("transcript-list").performTouchInput { swipeDown() }
        // The button is 40 high and 12 above the cover.
        cover.value = 248.dp
        compose.onNodeWithContentDescription("Scroll to latest").assertIsDisplayed()
        cover.value = 270.dp
        assertEquals(0, compose.onAllNodesWithContentDescription("Scroll to latest").fetchSemanticsNodes().count { it.layoutInfo.isPlaced })
        cover.value = 0.dp
        compose.onNodeWithContentDescription("Scroll to latest").assertIsDisplayed()
    }
}
