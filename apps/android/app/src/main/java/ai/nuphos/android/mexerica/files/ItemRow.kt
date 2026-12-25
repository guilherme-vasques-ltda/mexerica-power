package ai.nuphos.android.mexerica.files

import ai.nuphos.android.R
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.MoreVert
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp

/** One thing that can be done to a row, named by the string [label]. */
internal class ItemAction(val label: Int, val danger: Boolean = false, val onClick: () -> Unit)

/** A folder, a document or a file: what it is, its name, and a menu with only what this person may do. */
@Composable
internal fun ItemRow(
    icon: ImageVector, name: String, details: String?, enabled: Boolean, actions: List<ItemAction>, modifier: Modifier = Modifier, onOpen: (() -> Unit)? = null, locked: Boolean = false,
) = Row(modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
    Row(
        Modifier.weight(1f).heightIn(min = 48.dp).then(if (onOpen != null) Modifier.clickable(onClick = onOpen) else Modifier).padding(vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Box {
            Icon(icon, null, Modifier.size(22.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
            if (locked) LockBadge(Modifier.align(Alignment.BottomEnd))
        }
        Column(Modifier.weight(1f)) {
            Text(name, maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (!details.isNullOrEmpty()) Text(details, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
    if (actions.isNotEmpty()) ItemMenu(name, actions, enabled)
}

/** The reticences of one row or cell. */
@Composable
internal fun ItemMenu(name: String, actions: List<ItemAction>, enabled: Boolean, modifier: Modifier = Modifier) = Box(modifier) {
    var open by remember { mutableStateOf(false) }
    IconButton(onClick = { open = true }, enabled = enabled, modifier = Modifier.testTag("mexerica-item-menu")) {
        Icon(Icons.Outlined.MoreVert, stringResource(R.string.mexerica_drive_actions, name))
    }
    DropdownMenu(open, onDismissRequest = { open = false }) {
        actions.forEach { action ->
            DropdownMenuItem(onClick = { open = false; action.onClick() },
                text = { Text(stringResource(action.label), color = if (action.danger) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurface) })
        }
    }
}

@Composable
internal fun LockBadge(modifier: Modifier = Modifier) = Icon(
    Icons.Outlined.Lock, stringResource(R.string.mexerica_drive_locked_folder),
    modifier.size(12.dp).background(MaterialTheme.colorScheme.surface, CircleShape), tint = MaterialTheme.colorScheme.onSurface,
)
