package ai.nuphos.android.mexerica.rewind

import ai.nuphos.android.R
import ai.nuphos.android.data.Instants
import ai.nuphos.android.model.ChatTime
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Undo
import androidx.compose.material.icons.outlined.History
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp

/** "Rewind to here", in the menu of each of the Bot's earlier replies. */
@Composable
internal fun RewindMenuItem(rewinder: Rewinder, messageId: String, close: () -> Unit) {
    if (!rewinder.offers(messageId)) return
    DropdownMenuItem(
        text = {
            Column {
                Text(stringResource(R.string.mexerica_rewind_action))
                if (rewinder.busy) Text(stringResource(R.string.mexerica_rewind_wait), style = MaterialTheme.typography.bodySmall)
            }
        },
        leadingIcon = { Icon(Icons.Outlined.History, null) },
        enabled = !rewinder.busy,
        onClick = { close(); rewinder.ask(messageId) },
        modifier = Modifier.testTag("mexerica-rewind"),
    )
}

/** Under the reply the conversation was rewound to: each part set aside after it, with Undo. */
@Composable
internal fun RewindNotice(rewinder: Rewinder, messageId: String) {
    val cuts = rewinder.after(messageId)
    if (cuts.isEmpty()) return
    val muted = MaterialTheme.colorScheme.onSurfaceVariant
    Column(Modifier.fillMaxWidth()) {
        cuts.forEach { cut ->
            Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag("mexerica-rewound:${cut.id}"),
                horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Outlined.History, null, Modifier.size(16.dp), tint = muted)
                Text(listOfNotNull(stringResource(R.string.mexerica_rewind_set_aside, cut.hidden), Instants.parse(cut.at)?.let { ChatTime.label(it) })
                    .joinToString(" · "), Modifier.weight(1f), color = muted, style = MaterialTheme.typography.bodySmall)
                TextButton({ rewinder.undo(cut) }, enabled = !rewinder.busy, modifier = Modifier.testTag("mexerica-rewind-undo:${cut.id}")) {
                    Text(stringResource(R.string.mexerica_rewind_undo))
                }
            }
        }
    }
}

/** Asks, makes the change and says why it was refused. It outlives the row that asked, which the change may remove. */
@Composable
internal fun RewindHost(rewinder: Rewinder) {
    LaunchedEffect(rewinder, rewinder.running) { rewinder.run() }
    rewinder.asking?.let { change ->
        val undo = change is RewindChange.Undo
        AlertDialog(
            onDismissRequest = rewinder::dismiss,
            icon = { Icon(if (undo) Icons.AutoMirrored.Outlined.Undo else Icons.Outlined.History, null) },
            title = { Text(stringResource(if (undo) R.string.mexerica_rewind_undo_title else R.string.mexerica_rewind_title)) },
            text = {
                Text(stringResource(when {
                    undo -> R.string.mexerica_rewind_undo_body
                    rewinder.chat -> R.string.mexerica_rewind_chat_body
                    else -> R.string.mexerica_rewind_body
                }))
            },
            confirmButton = {
                TextButton(rewinder::confirm, Modifier.testTag("mexerica-rewind-confirm")) {
                    Text(stringResource(if (undo) R.string.mexerica_rewind_undo else R.string.mexerica_rewind_confirm))
                }
            },
            dismissButton = { TextButton(rewinder::dismiss) { Text(stringResource(R.string.cancel)) } },
        )
    }
    rewinder.refusal?.let { refusal ->
        AlertDialog(
            onDismissRequest = rewinder::dismiss,
            title = {
                Text(stringResource(if (refusal.change is RewindChange.Undo) R.string.mexerica_rewind_undo_failed else R.string.mexerica_rewind_failed))
            },
            text = { Text(stringResource(refusal.reason), Modifier.testTag("mexerica-rewind-refusal")) },
            confirmButton = { TextButton(rewinder::dismiss) { Text(stringResource(R.string.chats_ok)) } },
        )
    }
}
