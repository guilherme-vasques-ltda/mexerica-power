package ai.nuphos.android.mexerica

import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.layout
import androidx.compose.ui.unit.Constraints

/**
 * For a control pinned to the bottom of the content: it is left out while it does not fit under the header, and is
 * back once there is room. Goes after the padding that lifts the control off the bottom edge.
 */
internal fun Modifier.nuphosClearOfTopBar(): Modifier = layout { measurable, constraints ->
    val placeable = measurable.measure(constraints.copy(minHeight = 0, maxHeight = Constraints.Infinity))
    val fits = placeable.height <= constraints.maxHeight
    layout(placeable.width, if (fits) placeable.height else 0) { if (fits) placeable.place(0, 0) }
}
