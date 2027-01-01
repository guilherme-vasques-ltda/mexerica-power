package ai.nuphos.android.mexerica.settings

import ai.nuphos.android.R
import android.content.SharedPreferences
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp

/** Settings starts in Simple. The mode only shows or hides: nothing changes place or value. */
object SettingsMode {
    private const val KEY = "mexerica.settings.complete"
    private var preferences: SharedPreferences? = null
    var complete by mutableStateOf(false)
        private set

    fun install(appearance: SharedPreferences) {
        preferences = appearance
        complete = appearance.getBoolean(KEY, false)
    }

    fun set(next: Boolean) {
        preferences?.edit()?.putBoolean(KEY, next)?.apply()
        complete = next
    }
}

/** Settings most people never change. In Simple they wait behind one button, unless a search led to the page ([whole]). */
@Composable
fun MoreSettings(whole: Boolean, content: @Composable () -> Unit) {
    var shown by rememberSaveable { mutableStateOf(false) }
    if (SettingsMode.complete || whole || shown) {
        content()
    } else {
        TextButton(onClick = { shown = true }, modifier = Modifier.testTag("settings-more")) {
            Text(stringResource(R.string.mexerica_settings_more), color = MaterialTheme.colorScheme.onSurfaceVariant)
            Icon(painterResource(R.drawable.home_toolbar_chevron_down), null, Modifier.padding(start = 8.dp).size(16.dp),
                tint = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

/** Simple or Complete, at the end of the list. */
@Composable
fun SettingsModePicker() {
    val label = stringResource(R.string.mexerica_settings_mode)
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth().testTag("settings-mode").semantics { contentDescription = label }) {
            listOf(false to R.string.mexerica_settings_simple, true to R.string.mexerica_settings_complete).forEachIndexed { index, (value, name) ->
                SegmentedButton(selected = SettingsMode.complete == value, onClick = { SettingsMode.set(value) },
                    shape = SegmentedButtonDefaults.itemShape(index, 2)) { Text(stringResource(name)) }
            }
        }
        Text(stringResource(if (SettingsMode.complete) R.string.mexerica_settings_complete_hint else R.string.mexerica_settings_simple_hint),
            Modifier.padding(horizontal = 16.dp), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}
