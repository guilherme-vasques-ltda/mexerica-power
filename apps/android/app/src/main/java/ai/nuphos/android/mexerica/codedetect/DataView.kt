package ai.nuphos.android.mexerica.codedetect

import ai.nuphos.android.R
import ai.nuphos.android.ui.components.TableGrid
import ai.nuphos.android.ui.theme.IosText
import ai.nuphos.android.ui.theme.LocalMuted
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.outlined.KeyboardArrowDown
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

private const val PART = 50
private const val LONG_TEXT = 1000
private const val OPEN_DEPTH = 2
private const val OPEN_SIZE = 20

@Composable
private fun ShowMore(more: () -> Unit) = Text(
    stringResource(R.string.mexerica_code_show_more),
    style = IosText.footnote.copy(fontWeight = FontWeight.Medium),
    color = LocalMuted.current,
    modifier = Modifier.clickable(role = Role.Button, onClick = more).heightIn(min = 48.dp)
        .wrapContentHeight(Alignment.CenterVertically).padding(horizontal = 8.dp).testTag("code-view-more"),
)

@Composable
private fun ValueText(value: DataNode.Value) {
    var whole by remember(value) { mutableStateOf(false) }
    val cut = !whole && value.text.length > LONG_TEXT * 1.5
    val empty = value.text.isEmpty() && !value.bare
    Column {
        Text(
            if (empty) "\"\"" else if (cut) value.text.take(LONG_TEXT) + "…" else value.text,
            style = IosText.footnote.copy(fontFeatureSettings = "tnum"),
            color = if (empty) LocalMuted.current else MaterialTheme.colorScheme.onSurface,
        )
        if (cut) ShowMore { whole = true }
    }
}

/** Rows and columns in the chat's table, a part at a time. */
@Composable
internal fun CellTable(columns: List<String>, count: Int, cell: (row: Int, column: Int) -> DataNode?) {
    var shown by remember(count) { mutableIntStateOf(PART) }
    val rows = minOf(shown, count)
    Column {
        TableGrid(rows + 1, columns.size, MaterialTheme.colorScheme.surface) { row, column ->
            if (row == 0) Text(columns[column], style = IosText.footnote.copy(fontWeight = FontWeight.Medium), color = LocalMuted.current)
            else when (val value = cell(row - 1, column)) {
                null -> Unit
                is DataNode.Value -> if (value.text.isNotEmpty()) ValueText(value)
                else -> Entry("", value, OPEN_DEPTH)
            }
        }
        if (rows < count) ShowMore { shown += 2 * PART }
    }
}

/** A name with a value beside it, or with a group under it that opens and closes. */
@Composable
private fun Entry(name: String, node: DataNode, depth: Int) {
    if (node is DataNode.Value || node.size == 0) {
        Row(Modifier.padding(start = 20.dp, top = 3.dp, bottom = 3.dp), Arrangement.spacedBy(8.dp)) {
            if (name.isNotEmpty()) Text(name, Modifier.weight(0.4f, fill = false), LocalMuted.current, style = IosText.footnote)
            Column(Modifier.weight(0.6f, fill = false)) {
                if (node is DataNode.Value) ValueText(node)
                else Text(stringResource(R.string.mexerica_code_empty), color = LocalMuted.current, style = IosText.footnote)
            }
        }
        return
    }
    var open by remember(node) { mutableStateOf(depth < OPEN_DEPTH && node.size <= OPEN_SIZE) }
    val state = stringResource(if (open) R.string.mexerica_code_open else R.string.mexerica_code_closed)
    Column {
        Row(
            Modifier.clickable(role = Role.Button) { open = !open }.semantics { stateDescription = state }
                .heightIn(min = 48.dp).testTag("code-view-group"),
            Arrangement.spacedBy(4.dp), Alignment.CenterVertically,
        ) {
            Icon(if (open) Icons.Outlined.KeyboardArrowDown else Icons.AutoMirrored.Outlined.KeyboardArrowRight, null,
                Modifier.size(16.dp), LocalMuted.current)
            if (name.isNotEmpty()) Text(name, Modifier.weight(1f, fill = false), style = IosText.footnote.copy(fontWeight = FontWeight.Medium))
            Text(stringResource(R.string.mexerica_code_items, node.size), color = LocalMuted.current, style = IosText.footnote)
        }
        if (open) Column(Modifier.padding(start = 12.dp)) { DataTree(node, depth + 1) }
    }
}

/** Data as names and values. A list of similar items is a table. */
@Composable
internal fun DataTree(node: DataNode, depth: Int = 0) {
    val table = remember(node) { (node as? DataNode.Items)?.let { asTable(it.items) } }
    if (table != null) return CellTable(table.columns, table.rows.size) { row, column -> table.rows[row][column] }
    var shown by remember(node) { mutableIntStateOf(PART) }
    Column(Modifier.fillMaxWidth()) {
        for (i in 0 until minOf(shown, node.size)) when (node) {
            is DataNode.Group -> Entry(node.entries[i].first, node.entries[i].second, depth)
            is DataNode.Items -> Entry(node.of ?: (i + 1).toString(), node.items[i], depth)
            is DataNode.Value -> Unit
        }
        if (shown < node.size) ShowMore { shown += 2 * PART }
    }
}
