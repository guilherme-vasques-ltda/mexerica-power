package ai.nuphos.android.mexerica.berga

import ai.nuphos.android.R
import ai.nuphos.android.ui.theme.IosText
import ai.nuphos.android.ui.theme.LocalMuted
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp

@Composable
internal fun BergaRequestCard(request: BergaRequest, busy: Boolean, change: (BergaRequest, BergaAction) -> Unit) {
    var expanded by remember(request.id) { mutableStateOf(false) }
    var confirming by remember(request) { mutableStateOf<BergaAction?>(null) }
    val title = request.title.ifBlank { stringResource(R.string.mexerica_berga_untitled) }
    val state = stringResource(when (request.state) {
        RequestState.Paused -> R.string.mexerica_berga_paused
        RequestState.Pausing -> R.string.mexerica_berga_pausing
        RequestState.Running -> R.string.mexerica_berga_progress
    })
    val colors = MaterialTheme.colorScheme
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(colors.surfaceVariant)) {
        Row(Modifier.fillMaxWidth().clickable(role = Role.Button) { expanded = !expanded }
            .testTag("berga-request:${request.id}").padding(12.dp)) {
            Column(Modifier.weight(1f)) {
                Text(title, style = IosText.headline)
                Text("$state · ${stringResource(R.string.mexerica_berga_steps)}: ${request.done}/${request.total}",
                    style = IosText.footnote, color = LocalMuted.current)
            }
            Text(if (expanded) "−" else "+", color = colors.primary)
        }
        if (expanded) Column(Modifier.padding(horizontal = 12.dp).padding(bottom = 8.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)) {
            val counts = listOf(
                R.string.mexerica_berga_pending to request.pending,
                R.string.mexerica_berga_starting to request.starting,
                R.string.mexerica_berga_running to request.running,
                R.string.mexerica_berga_waiting_step to request.waiting,
                R.string.mexerica_berga_uncertain to request.uncertain,
            )
            counts.filter { it.second > 0 }.forEach { (label, count) ->
                Text("${stringResource(label)}: $count", style = IosText.subheadline)
            }
            when (request.state) {
                RequestState.Pausing -> Text(stringResource(R.string.mexerica_berga_hold))
                RequestState.Paused -> Text(stringResource(if (request.pending > 0) R.string.mexerica_berga_saved else R.string.mexerica_berga_result))
                RequestState.Running -> if (request.pending == 0) Text(stringResource(R.string.mexerica_berga_sent))
            }
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                if (request.allows(BergaAction.Pause)) Button(enabled = !busy, onClick = { change(request, BergaAction.Pause) }) {
                    Text(stringResource(R.string.mexerica_berga_pause))
                }
                if (request.allows(BergaAction.Resume)) Button(enabled = !busy, onClick = { confirming = BergaAction.Resume }) {
                    Text(stringResource(R.string.mexerica_berga_resume))
                }
                TextButton(enabled = !busy, onClick = { confirming = BergaAction.Stop }) {
                    Text(stringResource(R.string.mexerica_berga_stop), color = colors.error)
                }
            }
        }
    }
    confirming?.let { action ->
        val stop = action == BergaAction.Stop
        val label = stringResource(if (stop) R.string.mexerica_berga_stop else R.string.mexerica_berga_resume)
        AlertDialog(onDismissRequest = { confirming = null }, title = { Text(label) },
            text = { Text("$title\n\n" + stringResource(if (stop) R.string.mexerica_berga_final else R.string.mexerica_berga_permissions)) },
            dismissButton = { TextButton(onClick = { confirming = null }) { Text(stringResource(R.string.mexerica_berga_back)) } },
            confirmButton = { TextButton(enabled = !busy, modifier = Modifier.testTag("berga-confirm-request"),
                onClick = { confirming = null; change(request, action) }) {
                Text(label, color = if (stop) colors.error else colors.primary)
            } })
    }
}
