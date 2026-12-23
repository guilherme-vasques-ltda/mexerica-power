package ai.nuphos.android.mexerica.whatsapp

import ai.nuphos.android.R
import ai.nuphos.android.ui.chat.SummaryCard
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * The bot's WhatsApp in its details, for its owner only (MEP-174). Hidden until the server answers
 * `/mexerica-whatsapp/capabilities`, so on an older server, or with WhatsApp off, the details stay as they were.
 */
@Composable
internal fun WhatsappBotCard(teamId: String, botId: String, token: String, owner: Boolean) {
    if (!owner) return
    val model = remember(teamId, botId, token) { WhatsappModel(WhatsappApi(token), teamId, botId) }
    LaunchedEffect(model) { model.load() }
    WhatsappEntry(model)
}

/** The card itself, once the model is known; nothing on a server that does not offer WhatsApp. */
@Composable
internal fun WhatsappEntry(model: WhatsappModel) {
    if (!model.offered) return
    var open by remember(model) { mutableStateOf(false) }
    if (open) WhatsappSheet(model) { open = false }
    val number = model.number
    SummaryCard {
        Row(Modifier.fillMaxWidth().testTag("mexerica-whatsapp-card"), verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Column(Modifier.weight(1f)) {
                Text(stringResource(R.string.mexerica_whatsapp_title), style = MaterialTheme.typography.titleSmall)
                Text(number?.let { stateLine(it) } ?: stringResource(R.string.mexerica_whatsapp_entry_hint),
                    style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            OutlinedButton(onClick = { open = true }, modifier = Modifier.testTag("mexerica-whatsapp-open")) {
                Text(stringResource(R.string.mexerica_whatsapp_open))
            }
        }
        number?.turnRefusal?.let { RefusalNotice(it) }
    }
}

@Composable
private fun stateLine(number: WhatsappNumber): String {
    val state = stringResource(WhatsappText.state(number.state))
    val masked = number.maskedNumber?.takeIf { WhatsappContract.linked(number.state) } ?: return state
    return "$state · $masked"
}

/** Why the bot's last WhatsApp turn did not run, and what to do about it. */
@Composable
internal fun RefusalNotice(refusal: TurnRefusal) {
    Column(Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.errorContainer, MaterialTheme.shapes.small).padding(12.dp)
        .testTag("mexerica-whatsapp-refusal"), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(stringResource(R.string.mexerica_whatsapp_refusal_title), style = MaterialTheme.typography.labelLarge,
            color = MaterialTheme.colorScheme.onErrorContainer)
        Text(stringResource(WhatsappText.refusal(refusal.reason)), style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onErrorContainer)
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun WhatsappSheet(model: WhatsappModel, onDismiss: () -> Unit) {
    val scope = rememberCoroutineScope()
    val capabilities = model.capabilities ?: return
    val number = model.number
    // While a code is open, the number is read again until the phone is linked or the window closes.
    LaunchedEffect(model, number?.state) {
        while (model.number?.state == "pairing") {
            delay(3_000)
            model.refresh()
        }
    }
    var confirm by remember { mutableStateOf(false) }
    if (confirm) AlertDialog(
        onDismissRequest = { confirm = false },
        title = { Text(stringResource(R.string.mexerica_whatsapp_disconnect_title)) },
        text = { Text(stringResource(R.string.mexerica_whatsapp_disconnect_body)) },
        confirmButton = {
            TextButton(onClick = { confirm = false; scope.launch { model.disconnect() } }, modifier = Modifier.testTag("mexerica-whatsapp-disconnect-confirm")) {
                Text(stringResource(R.string.mexerica_whatsapp_disconnect))
            }
        },
        dismissButton = { TextButton(onClick = { confirm = false }) { Text(stringResource(R.string.cancel)) } },
    )
    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)) {
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(start = 20.dp, end = 20.dp, bottom = 32.dp)
            .testTag("mexerica-whatsapp-sheet"), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text(stringResource(R.string.mexerica_whatsapp_title), style = MaterialTheme.typography.titleLarge)
            if (number == null) {
                Text(stringResource(R.string.mexerica_whatsapp_error_other), style = MaterialTheme.typography.bodyMedium)
                return@Column
            }
            Text(stateLine(number), style = MaterialTheme.typography.bodyLarge, modifier = Modifier.testTag("mexerica-whatsapp-state"))
            number.turnRefusal?.let { RefusalNotice(it) }
            model.problem?.let {
                Text(stringResource(WhatsappText.problem(it)), color = MaterialTheme.colorScheme.error,
                    style = MaterialTheme.typography.bodyMedium, modifier = Modifier.testTag("mexerica-whatsapp-problem"))
            }
            model.disconnected?.takeIf { it == "stopped" || it == "forgotten" }?.let {
                Text(stringResource(R.string.mexerica_whatsapp_disconnect_stopped), style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            if (model.disconnected == WhatsappContract.CONTENT_LEFT) {
                Text(stringResource(R.string.mexerica_whatsapp_disconnect_content_left), style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.testTag("mexerica-whatsapp-content-left"))
            }
            val linked = WhatsappContract.linked(number.state)
            when {
                linked -> Unit
                !WhatsappContract.canShowNotice(capabilities) ->
                    Text(stringResource(R.string.mexerica_whatsapp_risk_newer), style = MaterialTheme.typography.bodyMedium)
                !number.riskAccepted -> RiskNotice(model)
                else -> Pairing(model)
            }
            if (number.riskAccepted || linked) {
                WhatsappSettingsSection(model, capabilities, number.settings)
                model.transcription?.let { TranscriptionSection(model, it) }
            }
            if (linked && capabilities.inbox) ContactsSection(model.contacts)
            if (number.state != "off" && number.state != "pairing") {
                OutlinedButton(onClick = { confirm = true }, enabled = !model.busy,
                    modifier = Modifier.fillMaxWidth().testTag("mexerica-whatsapp-disconnect")) {
                    Text(stringResource(R.string.mexerica_whatsapp_disconnect), color = MaterialTheme.colorScheme.error)
                }
            }
        }
    }
}
