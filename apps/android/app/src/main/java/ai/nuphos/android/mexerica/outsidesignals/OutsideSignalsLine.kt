package ai.nuphos.android.mexerica.outsidesignals

import ai.nuphos.android.R
import ai.nuphos.android.model.ChatRow
import ai.nuphos.android.ui.chat.DisclosureChevron
import ai.nuphos.android.ui.chat.DisclosureLine
import ai.nuphos.android.ui.theme.IosColor
import ai.nuphos.android.ui.theme.IosText
import ai.nuphos.android.ui.theme.LocalMuted
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp

/** Something the Bot read may carry an order. It never blocks anything, nor says a text is safe. */
@Composable
internal fun OutsideSignalsLine(row: ChatRow.OutsideSignals) {
    var expanded by rememberSaveable(row.id) { mutableStateOf(false) }
    val muted = LocalMuted.current
    Column(Modifier.fillMaxWidth().testTag("outside-signals")) {
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Icon(painterResource(R.drawable.chat_lucide_triangle_alert), contentDescription = null,
                modifier = Modifier.padding(top = 2.dp).size(14.dp), tint = IosColor.attention)
            Text(stringResource(R.string.mexerica_outside_signals_notice), style = IosText.footnote, color = muted)
        }
        Column(Modifier.padding(start = 22.dp)) {
            DisclosureLine(expanded, { expanded = !expanded }, Modifier.heightIn(min = 48.dp).testTag("outside-signals-details")) {
                Text(stringResource(R.string.mexerica_outside_signals_details), style = IosText.footnote, color = muted)
                DisclosureChevron(expanded)
            }
            if (expanded) Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                row.parts.forEach { part ->
                    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(ChatRow.toolLineLabel(part.displayLabel), style = IosText.footnote, color = MaterialTheme.colorScheme.onSurface)
                        part.outsideSignals.forEach { Text("•  ${stringResource(it.reason)}", style = IosText.footnote, color = muted) }
                    }
                }
                Text(stringResource(R.string.mexerica_outside_signals_advice), style = IosText.footnote, color = muted)
            }
        }
    }
}
