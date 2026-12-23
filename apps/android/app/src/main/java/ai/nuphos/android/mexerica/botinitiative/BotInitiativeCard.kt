package ai.nuphos.android.mexerica.botinitiative

import ai.nuphos.android.R
import ai.nuphos.android.mexerica.clock.ClockPreference
import ai.nuphos.android.mexerica.whatsapp.SwitchRow
import ai.nuphos.android.ui.chat.SummaryCard
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.ZoneOffset

/**
 * Whether this Bot may write to its owner first (MEP-1769), in its details and for its owner only. Hidden on an
 * older server. The quiet hours are changed on Desktop.
 */
@Composable
internal fun BotInitiativeCard(botId: String, token: String, owner: Boolean) {
    if (!owner) return
    val model = remember(botId, token) { BotInitiativeModel(BotInitiativeApi(token), botId) { ClockPreference.zone().id } }
    LaunchedEffect(model) { model.load() }
    BotInitiativeEntry(model)
}

@Composable
internal fun BotInitiativeEntry(model: BotInitiativeModel) {
    val choice = model.choice
    if (choice == null && !model.unread) return
    val scope = rememberCoroutineScope()
    SummaryCard {
        Column(Modifier.fillMaxWidth().testTag("mexerica-bot-initiative-card"), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(stringResource(R.string.mexerica_bot_initiative_title), style = MaterialTheme.typography.titleSmall)
            if (choice == null) {
                Note(stringResource(R.string.mexerica_bot_initiative_unread))
                TextButton({ scope.launch { model.load() } }, Modifier.testTag("mexerica-bot-initiative-retry")) {
                    Text(stringResource(R.string.try_again))
                }
            } else {
                SwitchRow(stringResource(R.string.mexerica_bot_initiative_switch), help(choice), choice.enabled,
                    !model.busy && (choice.available || choice.enabled), "mexerica-bot-initiative-switch") { scope.launch { model.set(it) } }
                if (choice.enabled && choice.quietStart != choice.quietEnd) {
                    Row(Modifier.fillMaxWidth().testTag("mexerica-bot-initiative-quiet")) {
                        Text(stringResource(R.string.mexerica_bot_initiative_quiet), Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium)
                        Text("${timeOfDay(choice.quietStart)} – ${timeOfDay(choice.quietEnd)}", style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
                if (model.failed) Text(stringResource(R.string.mexerica_whatsapp_error_other), color = MaterialTheme.colorScheme.error,
                    style = MaterialTheme.typography.bodySmall, modifier = Modifier.testTag("mexerica-bot-initiative-problem"))
                Note(stringResource(R.string.mexerica_bot_initiative_about))
            }
        }
    }
}

@Composable
private fun help(choice: BotInitiative) = when {
    choice.deletionPending -> stringResource(R.string.mexerica_bot_initiative_deleting)
    !choice.available -> stringResource(R.string.mexerica_bot_initiative_unavailable)
    !choice.enabled && choice.gaveUp -> stringResource(R.string.mexerica_bot_initiative_gave_up, choice.ignored)
    else -> stringResource(R.string.mexerica_bot_initiative_limits, choice.perBot, choice.perPerson)
}

@Composable
private fun Note(text: String) = Text(text, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)

private fun timeOfDay(minutes: Int) = ClockPreference.label(Instant.ofEpochSecond(minutes * 60L), ZoneOffset.UTC)
