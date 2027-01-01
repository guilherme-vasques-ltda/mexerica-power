// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.ui.components

import ai.nuphos.android.ui.theme.LocalChatCanvas
import ai.nuphos.android.R
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.text.selection.DisableSelection
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.mikepenz.markdown.compose.components.MarkdownComponentModel
import com.mikepenz.markdown.compose.elements.MarkdownTableBasicText
import org.intellij.markdown.ast.findChildOfType
import org.intellij.markdown.ast.getTextInNode
import org.intellij.markdown.flavours.gfm.GFMElementTypes.HEADER
import org.intellij.markdown.flavours.gfm.GFMElementTypes.ROW
import org.intellij.markdown.flavours.gfm.GFMTokenTypes.CELL
import org.intellij.markdown.flavours.gfm.GFMTokenTypes.TABLE_SEPARATOR

/**
 * A table as one filled, rounded block with no rules: columns fit their content up to
 * [COLUMN_MAX], text wraps and is never cut, and a wider table scrolls sideways under a fade.
 */
@Composable
internal fun NuphosMarkdownTable(model: MarkdownComponentModel, fill: Color) {
    val header = model.node.findChildOfType(HEADER) ?: return
    val rows = listOf(header) + model.node.children.filter { it.type == ROW }
    val cells = rows.map { row -> row.children.filter { it.type == CELL } }
    val columns = cells.first().size
    if (columns == 0) return
    val alignments = remember(model.node, model.content) {
        tableAlignments(
            model.node.children.firstOrNull { it.type == TABLE_SEPARATOR }?.getTextInNode(model.content)?.toString().orEmpty(),
        )
    }
    val colors = MaterialTheme.colorScheme
    val body = model.typography.table.copy(fontFeatureSettings = "tnum", color = colors.onSurface, lineHeight = 22.sp)
    val heading = body.copy(fontSize = 13.sp, lineHeight = 18.sp, fontWeight = FontWeight.Medium, color = colors.onSurfaceVariant)
    TableGrid(rows.size, columns, fill) { row, column ->
        val style: TextStyle = (if (row == 0) heading else body).copy(textAlign = alignments.getOrNull(column) ?: TextAlign.Start)
        cells[row].getOrNull(column)?.let { cell ->
            MarkdownTableBasicText(model.content, cell, style, maxLines = Int.MAX_VALUE, overflow = TextOverflow.Clip)
        }
    }
}

/** The block of [rows] by [columns] itself, with the header as its first row. */
@Composable
internal fun TableGrid(rows: Int, columns: Int, fill: Color, cell: @Composable (row: Int, column: Int) -> Unit) {
    val colors = MaterialTheme.colorScheme
    val scroll = rememberScrollState()
    // A translucent fill is flattened on the page, or the fade over it would not show.
    val surface = fill.compositeOver(LocalChatCanvas.current)

    val rtl = LocalLayoutDirection.current == LayoutDirection.Rtl
    Column {
        if (scroll.canScrollForward || scroll.canScrollBackward) DisableSelection {
            Text(
                stringResource(R.string.shell_table_swipe_hint),
                style = MaterialTheme.typography.labelSmall,
                color = colors.onSurfaceVariant,
                modifier = Modifier.padding(bottom = 4.dp),
            )
        }
        Box(
            Modifier
                .clip(RoundedCornerShape(10.dp))
                .background(fill)
                .testTag("markdown-table")
                .drawWithContent {
                    drawContent()
                    // The fill over the last columns says there are more columns.
                    if (scroll.canScrollForward) {
                        val width = minOf(FADE.toPx(), size.width)
                        val left = if (rtl) 0f else size.width - width
                        val gradient = listOf(surface.copy(alpha = 0f), surface)
                        drawRect(
                            Brush.horizontalGradient(if (rtl) gradient.reversed() else gradient, left, left + width),
                            topLeft = Offset(left, 0f),
                            size = Size(width, size.height),
                        )
                    }
                },
        ) {
            Layout(
                modifier = Modifier.horizontalScroll(scroll).padding(vertical = 2.dp),
                content = {
                    repeat(rows) { row ->
                        repeat(columns) { column ->
                            Box(Modifier.padding(horizontal = 12.dp, vertical = 8.dp), propagateMinConstraints = true) { cell(row, column) }
                        }
                    }
                },
            ) { measurables, _ ->
                val max = COLUMN_MAX.roundToPx()
                val widths = IntArray(columns) { column ->
                    (0 until rows).maxOf { measurables[it * columns + column].maxIntrinsicWidth(Constraints.Infinity) }.coerceAtMost(max)
                }
                val placeables = measurables.mapIndexed { index, measurable ->
                    measurable.measure(Constraints(minWidth = widths[index % columns], maxWidth = widths[index % columns]))
                }
                val heights = IntArray(rows) { row ->
                    maxOf(ROW_MIN.roundToPx(), (0 until columns).maxOf { placeables[row * columns + it].height })
                }
                layout(widths.sum(), heights.sum()) {
                    var y = 0
                    for (row in 0 until rows) {
                        var x = 0
                        for (column in 0 until columns) {
                            val placeable = placeables[row * columns + column]
                            placeable.placeRelative(x, y + (heights[row] - placeable.height) / 2)
                            x += widths[column]
                        }
                        y += heights[row]
                    }
                }
            }
        }
    }
}

/** How each column of a GFM delimiter row, such as `| :-- | --: |`, asks its cells to line up. */
internal fun tableAlignments(delimiter: String): List<TextAlign> =
    delimiter.trim().removePrefix("|").removeSuffix("|").split('|').map { cell ->
        val mark = cell.trim()
        when {
            mark.startsWith(':') && mark.endsWith(':') -> TextAlign.Center
            mark.endsWith(':') -> TextAlign.End
            else -> TextAlign.Start
        }
    }

private val COLUMN_MAX = 240.dp
private val ROW_MIN = 38.dp
private val FADE = 32.dp
