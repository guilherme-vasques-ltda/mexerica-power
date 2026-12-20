// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.mexerica.notifications

import android.content.Context
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import ai.nuphos.android.NuphosApplication
import ai.nuphos.android.R

@Composable
fun MexericaNotifyOnCompletionRow() {
    val context = LocalContext.current
    val prefs = remember(context) {
        context.getSharedPreferences(MexericaPushPreferences.FILE, Context.MODE_PRIVATE)
    }
    var enabled by remember(prefs) { mutableStateOf(MexericaPushPreferences.notifyOnCompletion(prefs)) }
    val label = stringResource(R.string.mexerica_notify_on_completion)
    Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp)) {
        Row(Modifier.fillMaxWidth().heightIn(min = 45.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(label, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
            Switch(checked = enabled, onCheckedChange = { on ->
                enabled = on
                prefs.edit().putBoolean(MexericaPushPreferences.NOTIFY_ON_COMPLETION, on).apply()
                (context.applicationContext as NuphosApplication).pushNotifications.notifyOnCompletionChanged()
            }, modifier = Modifier.testTag("account-notify-on-completion").semantics {
                contentDescription = label
            })
        }
        Text(
            stringResource(R.string.mexerica_notify_on_completion_help),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}
