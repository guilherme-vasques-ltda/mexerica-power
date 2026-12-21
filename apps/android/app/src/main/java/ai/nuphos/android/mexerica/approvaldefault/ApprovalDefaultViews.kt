package ai.nuphos.android.mexerica.approvaldefault

import ai.nuphos.android.R
import ai.nuphos.android.model.PermissionMode
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.selection.selectable
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp

/** Account -> "Action approval": how new conversations on this phone start (MEP-1429). */
@Composable
fun ActionApprovalSetting(model: ApprovalDefaultModel) {
    model.revision
    model.guarded
    val current = model.current()
    Column(Modifier.fillMaxWidth()) {
        ApprovalChoice(PermissionMode.Bypass, R.string.mexerica_approve_automatically, R.string.mexerica_approve_automatically_help, current, model)
        ApprovalChoice(PermissionMode.Auto, R.string.mexerica_ask_first, R.string.mexerica_ask_first_help, current, model)
    }
}

@Composable
private fun ApprovalChoice(mode: PermissionMode, title: Int, help: Int, current: PermissionMode, model: ApprovalDefaultModel) {
    val selected = mode == current
    Row(
        Modifier.fillMaxWidth()
            .selectable(selected = selected, role = Role.RadioButton, onClick = { model.save(mode) })
            .padding(horizontal = 16.dp, vertical = 8.dp)
            .testTag("mexerica-action-approval-${mode.raw}"),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Text(stringResource(title), style = MaterialTheme.typography.bodyLarge)
            Text(stringResource(help), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        RadioButton(selected = selected, onClick = null)
    }
}

/** Once, for someone who never picked, on a server that checks destructive commands. */
@Composable
fun ApprovalNotice(model: ApprovalDefaultModel, onOpenAccount: () -> Unit) {
    if (!model.noticeDue) return
    val account = stringResource(R.string.account)
    AlertDialog(
        onDismissRequest = model::dismissNotice,
        title = { Text(stringResource(R.string.mexerica_approval_notice_title)) },
        text = { Text(stringResource(R.string.mexerica_approval_notice_body, account)) },
        confirmButton = { TextButton(onClick = model::dismissNotice) { Text(stringResource(R.string.chat_ok)) } },
        dismissButton = {
            TextButton(onClick = { model.dismissNotice(); onOpenAccount() }) { Text(stringResource(R.string.mexerica_open_account, account)) }
        },
        modifier = Modifier.testTag("mexerica-approval-notice"),
    )
}
