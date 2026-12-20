package ai.nuphos.android.mexerica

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
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.scale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp

private val SwipeRowHeight = 51.5.dp

/** Settings -> "Swipe actions": local to this phone, for the Bots list. */
@Composable
fun ConversationSwipeSettingsSection() {
    val context = LocalContext.current
    val preference = remember { ConversationSwipePreference.shared(context) }
    val settings = preference.settings
    val rtl = LocalLayoutDirection.current == LayoutDirection.Rtl
    val right = conversationSwipeEdge(ConversationSwipeSide.Right, rtl)
    val left = conversationSwipeEdge(ConversationSwipeSide.Left, rtl)
    val fullLabel = stringResource(R.string.mexerica_swipe_full)

    Column(Modifier.fillMaxWidth()) {
        SwipeChoiceRow(stringResource(R.string.mexerica_swipe_right), settings.choice(right)) {
            preference.setChoice(right, it)
        }
        HorizontalDivider(Modifier.fillMaxWidth().padding(horizontal = 16.dp), thickness = 0.5.dp,
            color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.5f))
        SwipeChoiceRow(stringResource(R.string.mexerica_swipe_left), settings.choice(left)) {
            preference.setChoice(left, it)
        }
        HorizontalDivider(Modifier.fillMaxWidth().padding(horizontal = 16.dp), thickness = 0.5.dp,
            color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.5f))
        Row(Modifier.fillMaxWidth().heightIn(min = SwipeRowHeight).padding(horizontal = 16.dp),
            verticalAlignment = Alignment.CenterVertically) {
            Text(fullLabel, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
            Switch(checked = settings.fullSwipe, onCheckedChange = preference::setFullSwipe,
                modifier = Modifier.testTag("mexerica-swipe-full").semantics { contentDescription = fullLabel })
        }
    }
}

@Composable
private fun SwipeChoiceRow(label: String, choice: ConversationSwipeChoice, onChoose: (ConversationSwipeChoice) -> Unit) {
    var open by remember { mutableStateOf(false) }
    Box(Modifier.fillMaxWidth()) {
        Row(Modifier.fillMaxWidth().heightIn(min = SwipeRowHeight).clickable { open = true }
            .padding(horizontal = 16.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(label, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
            Text(choiceLabel(choice), style = MaterialTheme.typography.bodyLarge,
                color = MaterialTheme.colorScheme.onSurfaceVariant)
            Icon(painterResource(R.drawable.chats_lucide_chevron_right), contentDescription = null,
                modifier = Modifier.padding(start = 6.dp).size(18.dp)
                    .scale(scaleX = if (LocalLayoutDirection.current == LayoutDirection.Rtl) -1f else 1f, scaleY = 1f),
                tint = MaterialTheme.colorScheme.outline)
        }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            ConversationSwipeChoice.entries.forEach { option ->
                DropdownMenuItem(text = { Text(choiceLabel(option)) }, onClick = {
                    open = false
                    onChoose(option)
                }, modifier = Modifier.testTag("mexerica-swipe-choice-${option.stored}"))
            }
        }
    }
}

@Composable
private fun choiceLabel(choice: ConversationSwipeChoice): String = stringResource(when (choice) {
    ConversationSwipeChoice.Pin -> R.string.pins_pin
    ConversationSwipeChoice.Archive -> R.string.agent_archive
    ConversationSwipeChoice.None -> R.string.mexerica_swipe_none
})
