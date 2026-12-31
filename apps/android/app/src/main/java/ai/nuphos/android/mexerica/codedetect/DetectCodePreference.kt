package ai.nuphos.android.mexerica.codedetect

import ai.nuphos.android.R
import android.content.SharedPreferences
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp

/** Whether code written in a message shows in a block; on until the person turns it off on this phone. */
object DetectCodePreference {
    private const val KEY = "mexerica.detectCode"
    private var preferences: SharedPreferences? = null
    var on by mutableStateOf(true)
        private set

    fun install(appearance: SharedPreferences) {
        preferences = appearance
        on = appearance.getBoolean(KEY, true)
    }

    fun set(next: Boolean) {
        preferences?.edit()?.putBoolean(KEY, next)?.apply()
        on = next
    }
}

/** Settings -> Appearance -> "Code in messages". */
@Composable
fun DetectCodeSetting() {
    val label = stringResource(R.string.mexerica_detect_code)
    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f).padding(end = 12.dp)) {
            Text(label, style = MaterialTheme.typography.bodyLarge)
            Text(stringResource(R.string.mexerica_detect_code_help), style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Switch(checked = DetectCodePreference.on, onCheckedChange = DetectCodePreference::set,
            modifier = Modifier.testTag("mexerica-detect-code").semantics { contentDescription = label })
    }
}
