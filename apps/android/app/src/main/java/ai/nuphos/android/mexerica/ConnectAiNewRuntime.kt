// Connect your AI on the phone: the cards the new-runtime sheet offers beside the agents.
// Each one adds its own OpenCode on the computer, named after the card.
package ai.nuphos.android.mexerica

import ai.nuphos.android.R
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp

@Composable
fun ConnectAiNewRuntimeCards(enabled: Boolean, onPick: (String) -> Unit) {
    val other = connectAiOtherName()
    Text(stringResource(R.string.connect_ai_title), style = MaterialTheme.typography.titleMedium)
    ConnectAiCards.cards.forEach { card ->
        val name = ConnectAiCards.name(card, other)
        OutlinedButton(onClick = { onPick(name) }, enabled = enabled,
            modifier = Modifier.fillMaxWidth().testTag("connect-ai-card-${card.id}")) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                ConnectAiMark(card, 30.dp)
                Text(name)
            }
        }
    }
}
