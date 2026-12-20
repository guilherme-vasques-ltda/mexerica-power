package ai.nuphos.android.mexerica.compose

import ai.nuphos.android.R
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp

/** Settings -> Appearance -> "Enter starts a new line": local to this phone, for a physical keyboard. */
@Composable
fun ComposerSendKeySetting() {
    val context = LocalContext.current
    val preference = remember { ComposerSendKeyPreference.shared(context) }
    val label = stringResource(R.string.mexerica_composer_send_newline)
    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(label)
            Text(stringResource(R.string.mexerica_composer_send_newline_help), style = MaterialTheme.typography.bodySmall)
        }
        Switch(
            checked = preference.mode == ComposerSendKeyMode.EnterForNewline,
            onCheckedChange = { on -> preference.updateMode(if (on) ComposerSendKeyMode.EnterForNewline else ComposerSendKeyMode.EnterToSend) },
            modifier = Modifier.testTag("mexerica-composer-send-newline").semantics { contentDescription = label },
        )
    }
}
