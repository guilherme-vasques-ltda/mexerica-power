// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.mexerica

import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.click
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.text.TextLayoutResult

internal fun SemanticsNodeInteraction.tapGuideLink() {
    val layouts = mutableListOf<TextLayoutResult>()
    performSemanticsAction(SemanticsActions.GetTextLayoutResult) { check(it(layouts)) }
    val layout = layouts.single()
    val glyph = layout.getBoundingBox(layout.layoutInput.text.text.indexOf("the guide"))
    performTouchInput { click(glyph.center) }
}
