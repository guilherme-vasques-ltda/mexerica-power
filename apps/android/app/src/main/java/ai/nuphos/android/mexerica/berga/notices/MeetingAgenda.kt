package ai.nuphos.android.mexerica.berga.notices

import ai.nuphos.android.R
import ai.nuphos.android.data.JsonValue
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp

data class MeetingAgendaOffer(val id: String, val label: String, val ready: Boolean) {
    companion object {
        fun parse(json: JsonValue?): MeetingAgendaOffer? {
            val raw = json ?: return null
            val id = raw["id"]?.stringValue?.takeIf { it.isNotEmpty() } ?: return null
            val label = raw["label"]?.stringValue?.takeIf { it.isNotEmpty() } ?: return null
            return MeetingAgendaOffer(id, label, raw["ready"]?.boolValue == true)
        }
    }
}

internal data class MeetingAgendaDraft(
    val id: String, val title: String, val estimate: String, val body: String, val revision: Long, val conflict: String?,
) {
    companion object {
        fun parse(raw: JsonValue?): MeetingAgendaDraft {
            requireNotNull(raw)
            val revision = requireNotNull(raw["revision"]?.numberValue).toLong()
            require(revision > 0)
            return MeetingAgendaDraft(
                requireNotNull(raw["id"]?.stringValue), requireNotNull(raw["title"]?.stringValue),
                requireNotNull(raw["estimate"]?.stringValue), requireNotNull(raw["body"]?.stringValue),
                revision, raw["conflict"]?.stringValue,
            )
        }
    }
}

@Composable
internal fun MeetingAgendaEditor(draft: MeetingAgendaDraft, model: BergaNoticesModel, act: (suspend () -> Unit) -> Unit) {
    var edited by remember(draft.id) { mutableStateOf<String?>(null) }
    var discard by remember(draft.id) { mutableStateOf(false) }
    val body = edited ?: draft.body
    val dirty = body != draft.body
    val close = { if (!model.saving) { if (dirty) discard = true else model.closeAgenda() } }
    AlertDialog(
        onDismissRequest = close,
        title = { Text(draft.title) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text(draft.estimate)
                draft.conflict?.let {
                    Text(it, color = MaterialTheme.colorScheme.error)
                    Text(draft.body, Modifier.heightIn(max = 120.dp).verticalScroll(rememberScrollState()))
                }
                if (model.failure != null) Text(stringResource(R.string.mexerica_notices_save_failed), color = MaterialTheme.colorScheme.error)
                OutlinedTextField(
                    value = body, onValueChange = { if (it.length <= 5_000) edited = it },
                    enabled = !model.saving, label = { Text(draft.title) }, minLines = 4, maxLines = 8,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        },
        confirmButton = {
            TextButton(onClick = { act { model.saveAgenda(draft, body) } }, enabled = dirty && !model.saving) { Text(stringResource(R.string.mexerica_save)) }
        },
        dismissButton = { TextButton(onClick = close, enabled = !model.saving) { Text(stringResource(R.string.mexerica_close)) } },
    )
    if (discard) AlertDialog(
        onDismissRequest = { discard = false },
        title = { Text(stringResource(R.string.mexerica_drive_discard_title)) },
        confirmButton = { TextButton(onClick = model::closeAgenda) { Text(stringResource(R.string.mexerica_drive_discard)) } },
        dismissButton = { TextButton(onClick = { discard = false }) { Text(stringResource(R.string.cancel)) } },
    )
}
