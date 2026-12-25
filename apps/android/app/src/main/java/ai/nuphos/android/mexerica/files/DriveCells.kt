package ai.nuphos.android.mexerica.files

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Folder
import androidx.compose.material3.Checkbox
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

private val CELL_MIN = 112.dp

/** The icon of a row: a folder with the symbol of a first folder and its lock, a document, or the file's type. */
@Composable
internal fun DriveRowIcon(row: DriveRow, size: Dp, locked: Boolean = false) = Box(Modifier.size(size), contentAlignment = Alignment.Center) {
    when (row) {
        is DriveRow.Folder -> {
            Icon(Icons.Filled.Folder, null, Modifier.size(size), tint = MaterialTheme.colorScheme.primary)
            folderSymbol(row.path)?.let {
                Icon(it, null, Modifier.padding(top = size / 10).size(size * 0.4f), tint = MaterialTheme.colorScheme.onPrimary)
            }
            if (locked) LockBadge(Modifier.align(Alignment.BottomEnd))
        }
        is DriveRow.Document -> Icon(documentIcon, null, Modifier.size(size * 0.85f), tint = MaterialTheme.colorScheme.primary)
        is DriveRow.File -> Icon(fileKind(row.file.name, row.file.contentType).icon, null, Modifier.size(size * 0.85f),
            tint = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

/** What one row or cell shows and does. [picked] is null outside a selection. */
internal class DriveCell(
    val row: DriveRow,
    val details: String?,
    val actions: List<ItemAction>,
    val locked: Boolean,
    val picked: Boolean?,
    val selectable: Boolean,
    val onClick: () -> Unit,
    val onLongClick: (() -> Unit)?,
    val footer: (@Composable () -> Unit)? = null,
) {
    val tag
        get() = when (row) {
            is DriveRow.Folder -> "mexerica-folders-row"
            is DriveRow.Document -> "mexerica-drive-document"
            is DriveRow.File -> "mexerica-files-row"
        }
}

/** The cells as a list, or as a grid that takes as many columns as the screen holds. */
@Composable
internal fun DriveCells(cells: List<DriveCell>, grid: Boolean, enabled: Boolean) {
    if (!grid) {
        cells.forEach { ListCell(it, enabled) }
        return
    }
    BoxWithConstraints(Modifier.fillMaxWidth()) {
        val columns = maxOf(2, (maxWidth / CELL_MIN).toInt())
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            cells.chunked(columns).forEach { line ->
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    line.forEach { GridCell(it, enabled, Modifier.weight(1f)) }
                    repeat(columns - line.size) { Spacer(Modifier.weight(1f)) }
                }
            }
        }
    }
}

@OptIn(ExperimentalFoundationApi::class)
private fun Modifier.opens(cell: DriveCell) =
    combinedClickable(enabled = cell.picked == null || cell.selectable, onLongClick = cell.onLongClick, onClick = cell.onClick)
        .alpha(if (cell.picked != null && !cell.selectable) 0.45f else 1f)
        .semantics { cell.picked?.let { selected = it } }

@Composable
private fun GridCell(cell: DriveCell, enabled: Boolean, modifier: Modifier) = Column(modifier.testTag(cell.tag)) {
    Box(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp))
            .background(if (cell.picked == true) MaterialTheme.colorScheme.secondaryContainer else MaterialTheme.colorScheme.surfaceContainerLow),
    ) {
        Column(Modifier.fillMaxWidth().opens(cell).padding(start = 8.dp, end = 8.dp, top = 24.dp, bottom = 8.dp),
            horizontalAlignment = Alignment.CenterHorizontally) {
            DriveRowIcon(cell.row, 48.dp, cell.locked)
            Text(cell.row.name, Modifier.padding(top = 6.dp), maxLines = 2, minLines = 2, overflow = TextOverflow.Ellipsis,
                textAlign = TextAlign.Center, style = MaterialTheme.typography.bodyMedium)
            Text(cell.details.orEmpty(), maxLines = 2, overflow = TextOverflow.Ellipsis, textAlign = TextAlign.Center, style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        if (cell.picked == null) {
            if (cell.actions.isNotEmpty()) ItemMenu(cell.row.name, cell.actions, enabled, Modifier.align(Alignment.TopEnd))
        } else if (cell.selectable) Checkbox(cell.picked, onCheckedChange = null, modifier = Modifier.align(Alignment.TopStart).padding(8.dp))
    }
    cell.footer?.invoke()
}

@Composable
private fun ListCell(cell: DriveCell, enabled: Boolean) = Column(Modifier.fillMaxWidth().testTag(cell.tag)) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Row(Modifier.weight(1f).heightIn(min = 48.dp).opens(cell).padding(vertical = 6.dp), verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            if (cell.picked != null && cell.selectable) Checkbox(cell.picked, onCheckedChange = null)
            DriveRowIcon(cell.row, 28.dp, cell.locked)
            Column(Modifier.weight(1f)) {
                Text(cell.row.name, maxLines = 2, overflow = TextOverflow.Ellipsis)
                if (!cell.details.isNullOrEmpty()) Text(cell.details, style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        if (cell.picked == null && cell.actions.isNotEmpty()) ItemMenu(cell.row.name, cell.actions, enabled)
    }
    cell.footer?.invoke()
}
