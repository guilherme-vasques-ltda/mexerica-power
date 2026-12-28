package ai.nuphos.android.mexerica.files

import ai.nuphos.android.R
import android.content.Context
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ViewList
import androidx.compose.material.icons.outlined.ArrowDropDown
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.GridView
import androidx.compose.material3.Button
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconToggleButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp

/** Grid unless the person chose List on this device; the same for Personal and Team. */
internal fun drivePreferences(context: Context) = context.applicationContext.getSharedPreferences("mexerica_drive", Context.MODE_PRIVATE)
internal const val DRIVE_GRID_KEY = "grid"

@Composable
internal fun DriveToolbar(
    order: DriveOrder, orders: List<DriveOrder>, grid: Boolean, onOrder: (DriveOrder) -> Unit, onGrid: (Boolean) -> Unit,
) = Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
    Box {
        var open by remember { mutableStateOf(false) }
        val sortedBy = stringResource(R.string.mexerica_drive_sort_by, stringResource(order.column))
        TextButton(onClick = { open = true }, modifier = Modifier.testTag("mexerica-drive-sort").semantics { contentDescription = sortedBy }) {
            Text(stringResource(order.label))
            Icon(Icons.Outlined.ArrowDropDown, null)
        }
        DropdownMenu(open, onDismissRequest = { open = false }) {
            orders.forEach { choice ->
                DropdownMenuItem(onClick = { open = false; onOrder(choice) }, text = { Text(stringResource(choice.label)) },
                    trailingIcon = if (choice == order) ({ Icon(Icons.Outlined.Check, null) }) else null)
            }
        }
    }
    Spacer(Modifier.weight(1f))
    IconToggleButton(grid, onCheckedChange = { onGrid(true) }, modifier = Modifier.testTag("mexerica-drive-grid")) {
        Icon(Icons.Outlined.GridView, stringResource(R.string.mexerica_drive_grid),
            tint = if (grid) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant)
    }
    IconToggleButton(!grid, onCheckedChange = { onGrid(false) }, modifier = Modifier.testTag("mexerica-drive-list")) {
        Icon(Icons.AutoMirrored.Outlined.ViewList, stringResource(R.string.mexerica_drive_list),
            tint = if (!grid) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

/** How many are selected, and what can be done with them. */
@Composable
internal fun DriveSelectionBar(count: Int, busy: Boolean, onMove: () -> Unit, onCancel: () -> Unit) =
    Surface(color = MaterialTheme.colorScheme.surfaceContainer) {
        Row(
            Modifier.fillMaxWidth().navigationBarsPadding().padding(horizontal = 16.dp, vertical = 8.dp).testTag("mexerica-drive-selection"),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Text(
                if (count == 1) stringResource(R.string.mexerica_drive_one_selected) else stringResource(R.string.mexerica_drive_selected, count),
                Modifier.weight(1f),
            )
            Cancel(onCancel)
            Button(onClick = onMove, enabled = !busy, modifier = Modifier.testTag("mexerica-drive-move")) {
                Text(stringResource(R.string.composer_move))
            }
        }
    }
