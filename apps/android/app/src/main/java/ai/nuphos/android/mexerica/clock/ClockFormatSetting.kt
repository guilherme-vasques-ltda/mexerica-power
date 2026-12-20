package ai.nuphos.android.mexerica.clock

import ai.nuphos.android.R
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp

/** Settings -> Appearance -> "Time format": System, 12-hour or 24-hour, saved on this phone. The time zone never changes. */
@Composable
fun ClockFormatSetting() {
    var open by remember { mutableStateOf(false) }
    val label = stringResource(R.string.mexerica_clock_format)
    val current = optionLabel(ClockPreference.format)
    Column(Modifier.fillMaxWidth()) {
        HorizontalDivider(Modifier.fillMaxWidth().padding(horizontal = 16.dp), thickness = 0.5.dp,
            color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.5f))
        Box(Modifier.fillMaxWidth()) {
            Row(Modifier.fillMaxWidth().heightIn(min = 51.5.dp).clickable { open = true }
                .padding(horizontal = 16.dp).testTag("mexerica-clock-format")
                .semantics { contentDescription = "$label, $current" },
                verticalAlignment = Alignment.CenterVertically) {
                Text(label, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
                Text(current, style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Icon(painterResource(R.drawable.home_toolbar_chevron_down), contentDescription = null,
                    modifier = Modifier.padding(start = 6.dp).size(18.dp), tint = MaterialTheme.colorScheme.outline)
            }
            DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
                ClockFormat.entries.forEach { option ->
                    DropdownMenuItem(text = { Text(optionLabel(option)) }, onClick = {
                        open = false
                        ClockPreference.set(option)
                    }, modifier = Modifier.testTag("mexerica-clock-format-${option.stored}"))
                }
            }
        }
        Text(stringResource(R.string.mexerica_clock_help), style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(start = 16.dp, end = 16.dp, bottom = 8.dp))
    }
}

@Composable
private fun optionLabel(format: ClockFormat): String = stringResource(R.string.mexerica_clock_option,
    stringResource(when (format) {
        ClockFormat.System -> R.string.mexerica_clock_system
        ClockFormat.TwelveHour -> R.string.mexerica_clock_12h
        ClockFormat.TwentyFourHour -> R.string.mexerica_clock_24h
    }),
    ClockPreference.example(format))
