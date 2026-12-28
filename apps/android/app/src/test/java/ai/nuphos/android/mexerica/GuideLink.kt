// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.mexerica

import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.click
import androidx.compose.ui.test.junit4.ComposeContentTestRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.text.TextLayoutResult

internal fun ComposeContentTestRule.tapGuideLink() {
    waitUntil(10_000) {
        onAllNodesWithText("Read the guide", substring = true, useUnmergedTree = true).fetchSemanticsNodes().isNotEmpty()
    }
    val node = onNodeWithText("Read the guide", substring = true, useUnmergedTree = true)
    val layouts = mutableListOf<TextLayoutResult>()
    node.performSemanticsAction(SemanticsActions.GetTextLayoutResult) { check(it(layouts)) }
    val layout = layouts.single()
    val glyph = layout.getBoundingBox(layout.layoutInput.text.text.indexOf("guide"))
    node.performTouchInput { click(glyph.center) }
    waitForIdle()
}
