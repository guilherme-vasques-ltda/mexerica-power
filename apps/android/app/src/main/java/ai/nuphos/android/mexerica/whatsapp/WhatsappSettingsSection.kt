package ai.nuphos.android.mexerica.whatsapp

import ai.nuphos.android.R
import ai.nuphos.android.data.JsonValue
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.toggleable
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch

/** What the bot does with the number: each choice the server offers, saved on its own as soon as it is picked. */
@Composable
internal fun WhatsappSettingsSection(model: WhatsappModel, capabilities: WhatsappCapabilities, settings: WhatsappSettings) {
    val scope = rememberCoroutineScope()
    val save = { name: String, value: JsonValue -> scope.launch { model.change(name, value) }; Unit }
    HorizontalDivider()
    Text(stringResource(R.string.mexerica_whatsapp_settings_title), style = MaterialTheme.typography.titleMedium)
    Group(R.string.mexerica_whatsapp_wake_label, capabilities.wake, settings.wake, "wake", model.busy,
        { stringResource(WhatsappText.wake(it)) }) { save("wake", JsonValue.Str(it)) }
    if (settings.wake == "interval") {
        Group(R.string.mexerica_whatsapp_interval_label, WhatsappContract.intervals(capabilities, settings.intervalMinutes),
            settings.intervalMinutes, "interval", model.busy, { stringResource(R.string.mexerica_whatsapp_minutes, it) }) {
            save("intervalMinutes", JsonValue.Number(it.toDouble()))
        }
    }
    Group(R.string.mexerica_whatsapp_power_label, capabilities.power, settings.power, "power", model.busy,
        { stringResource(WhatsappText.power(it)) }) { save("power", JsonValue.Str(it)) }
    Group(R.string.mexerica_whatsapp_send_label, capabilities.sendModes, settings.sendMode, "send", model.busy,
        { stringResource(WhatsappText.sendMode(it)) }) { save("sendMode", JsonValue.Str(it)) }
    val retention = settings.retentionDays
    if (retention != null && capabilities.retentionDays.isNotEmpty()) {
        Group(R.string.mexerica_whatsapp_retention_label, capabilities.retentionDays, retention, "retention", model.busy,
            { pluralStringResource(R.plurals.mexerica_whatsapp_days, it, it) }) { save("retentionDays", JsonValue.Number(it.toDouble())) }
    }
}

/** The two switches (received audios and videos sent to be transcribed, off on a new bot) and whose. */
@Composable
internal fun TranscriptionSection(model: WhatsappModel, transcription: Transcription) {
    val scope = rememberCoroutineScope()
    val enabled = transcription.ready && !model.busy
    HorizontalDivider()
    Text(stringResource(R.string.mexerica_whatsapp_transcription_title), style = MaterialTheme.typography.titleMedium)
    if (!transcription.ready) Note(R.string.mexerica_whatsapp_transcription_not_ready)
    for ((media, words) in listOf(
        "audio" to (R.string.mexerica_whatsapp_transcription_audio to R.string.mexerica_whatsapp_transcription_audio_help),
        "video" to (R.string.mexerica_whatsapp_transcription_video to R.string.mexerica_whatsapp_transcription_video_help),
    )) {
        val on = if (media == "audio") transcription.audio else transcription.video
        Row(Modifier.fillMaxWidth().toggleable(on, enabled = enabled, role = Role.Switch) { scope.launch { model.transcribe(media, JsonValue.Bool(it)) } }
            .testTag("mexerica-whatsapp-transcription-$media"), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(stringResource(words.first), style = MaterialTheme.typography.bodyMedium)
                Note(words.second)
            }
            Switch(on, null, enabled = enabled)
        }
    }
    Group(R.string.mexerica_whatsapp_transcription_contacts_label, WhatsappContract.TRANSCRIPTION_CONTACTS, transcription.contacts,
        "transcription-contacts", !enabled, { stringResource(
            if (it == "all") R.string.mexerica_whatsapp_transcription_contacts_all else R.string.mexerica_whatsapp_transcription_contacts_marked) }) {
        scope.launch { model.transcribe("contacts", JsonValue.Str(it)) }
    }
    if (transcription.pending) Note(R.string.mexerica_whatsapp_transcription_pending)
    Note(R.string.mexerica_whatsapp_transcription_notice)
}

@Composable
private fun Note(text: Int) = Text(stringResource(text), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)

@Composable
private fun <T> Group(title: Int, options: List<T>, selected: T, tag: String, busy: Boolean, label: @Composable (T) -> String, pick: (T) -> Unit) {
    if (options.isEmpty()) return
    Column(Modifier.fillMaxWidth().testTag("mexerica-whatsapp-$tag"), verticalArrangement = Arrangement.spacedBy(0.dp)) {
        Text(stringResource(title), style = MaterialTheme.typography.labelLarge)
        for (option in options) {
            Row(Modifier.fillMaxWidth().selectable(option == selected, enabled = !busy, role = Role.RadioButton) { if (option != selected) pick(option) },
                verticalAlignment = Alignment.CenterVertically) {
                RadioButton(option == selected, null, enabled = !busy)
                Text(label(option), style = MaterialTheme.typography.bodyMedium)
            }
        }
    }
}
