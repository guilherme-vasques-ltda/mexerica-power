package ai.nuphos.android.mexerica.vaulttrust

import ai.nuphos.android.R
import ai.nuphos.android.data.VaultDevice
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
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
import androidx.compose.ui.unit.dp

/**
 * "Confirm this device" (MEP-658), under another enrolled device this phone has not confirmed: the
 * person compares the code on both screens. Until then new items are not locked for it; what it
 * missed reaches it once confirmed.
 */
@Composable
fun ConfirmVaultDevice(device: VaultDevice, confirmed: Boolean, enabled: Boolean, onConfirm: () -> Unit) {
    if (!device.enrolled || confirmed) return
    var asking by remember(device.id) { mutableStateOf(false) }
    Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 8.dp, bottom = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(
            stringResource(R.string.vault_not_confirmed), Modifier.weight(1f).testTag("vault-not-confirmed-${device.id}"),
            style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.primary,
        )
        TextButton(onClick = { asking = true }, enabled = enabled, modifier = Modifier.testTag("vault-confirm-${device.id}")) {
            Text(stringResource(R.string.vault_confirm))
        }
    }
    if (asking) AlertDialog(
        onDismissRequest = { asking = false },
        title = { Text(stringResource(R.string.vault_confirm_title, device.name)) },
        text = { Text(stringResource(R.string.vault_confirm_body, device.name, VaultTrust.printOf(device.publicKey))) },
        confirmButton = {
            TextButton(onClick = { asking = false; onConfirm() }, modifier = Modifier.testTag("vault-confirm-match")) {
                Text(stringResource(R.string.vault_confirm_match))
            }
        },
        dismissButton = { TextButton(onClick = { asking = false }) { Text(stringResource(R.string.cancel)) } },
    )
}
