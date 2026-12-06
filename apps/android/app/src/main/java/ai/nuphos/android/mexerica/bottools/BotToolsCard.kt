package ai.nuphos.android.mexerica.bottools

import ai.nuphos.android.R
import ai.nuphos.android.mexerica.whatsapp.SwitchRow
import ai.nuphos.android.ui.chat.SummaryCard
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch

/**
 * The bot's tools in its details, for its owner only (MEP-191), apart from WhatsApp: they work in any chat with
 * the bot. Hidden on a server that does not announce `botTools`.
 */
@Composable
internal fun BotToolsCard(botId: String, token: String, owner: Boolean) {
    if (!owner) return
    val model = remember(botId, token) { BotToolsModel(BotToolsApi(token), botId) }
    LaunchedEffect(model) { model.load() }
    BotToolsEntry(model)
}

@Composable
internal fun BotToolsEntry(model: BotToolsModel) {
    val offer = model.offer ?: return
    val tools = model.tools ?: return
    val scope = rememberCoroutineScope()
    SummaryCard {
        Column(Modifier.fillMaxWidth().testTag("mexerica-bot-tools-card"), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(stringResource(R.string.mexerica_bot_tools_title), style = MaterialTheme.typography.titleSmall)
            SwitchRow(stringResource(R.string.mexerica_bot_tools_transcription), null, tools.transcription, !model.busy,
                "mexerica-bot-tools-transcription") { scope.launch { model.save(tools.copy(transcription = it)) } }
            if (offer.translation) {
                SwitchRow(stringResource(R.string.mexerica_bot_tools_translation), null, tools.translation, !model.busy,
                    "mexerica-bot-tools-translation") { scope.launch { model.save(tools.copy(translation = it)) } }
            }
            if (model.failed) Text(stringResource(R.string.mexerica_whatsapp_error_other), color = MaterialTheme.colorScheme.error,
                style = MaterialTheme.typography.bodySmall, modifier = Modifier.testTag("mexerica-bot-tools-problem"))
            Text(stringResource(R.string.mexerica_bot_tools_notice), style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}
