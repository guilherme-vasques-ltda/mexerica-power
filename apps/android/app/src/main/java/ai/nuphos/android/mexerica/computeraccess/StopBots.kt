package ai.nuphos.android.mexerica.computeraccess

import ai.nuphos.android.R
import ai.nuphos.android.data.RuntimeDevice
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource

/**
 * MEP-1145: "Stop bots" on a computer's card. It shows only when the computer says whether it is paused, so an
 * older server or Desktop shows nothing. There is no resume here: only the computer itself resumes.
 */
@Composable
internal fun StopBots(computer: RuntimeDevice, enabled: Boolean, onStop: () -> Unit) {
    val paused = computer.computerPaused ?: return
    if (paused) {
        Text(stringResource(R.string.mexerica_bots_paused), style = MaterialTheme.typography.titleSmall,
            modifier = Modifier.testTag("bots-paused.${computer.id}"))
        return
    }
    var confirming by remember(computer.id) { mutableStateOf(false) }
    OutlinedButton(onClick = { confirming = true }, enabled = enabled,
        colors = ButtonDefaults.outlinedButtonColors(contentColor = MaterialTheme.colorScheme.onSurface),
        modifier = Modifier.testTag("stop-bots.${computer.id}")) {
        Text(stringResource(R.string.mexerica_stop_bots))
    }
    if (confirming) AlertDialog(
        onDismissRequest = { confirming = false },
        title = { Text(stringResource(R.string.mexerica_stop_bots_title, computer.label)) },
        text = { Text(stringResource(R.string.mexerica_stop_bots_body)) },
        confirmButton = {
            TextButton(onClick = { confirming = false; onStop() }, modifier = Modifier.testTag("stop-bots-confirm")) {
                Text(stringResource(R.string.mexerica_stop_bots), color = MaterialTheme.colorScheme.error)
            }
        },
        dismissButton = {
            TextButton(onClick = { confirming = false }) { Text(stringResource(R.string.mexerica_chat_connect_cancel)) }
        },
    )
}
