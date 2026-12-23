package ai.nuphos.android.mexerica.whatsapp

import ai.nuphos.android.R
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.mexerica.voice.Choice
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.selection.toggleable
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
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
    val retention = if (settings.retentionChosen) settings.retentionDays else 0
    if (retention != null && capabilities.retentionDays.isNotEmpty()) {
        Group(R.string.mexerica_whatsapp_retention_label, capabilities.retentionDays, retention, "retention", model.busy,
            { if (it == 0) stringResource(R.string.mexerica_whatsapp_retention_unset) else pluralStringResource(R.plurals.mexerica_whatsapp_days, it, it) }) {
            save("retentionDays", JsonValue.Number(it.toDouble()))
        }
        if (capabilities.host) {
            Note(if (settings.retentionChosen) R.string.mexerica_whatsapp_retention_help else R.string.mexerica_whatsapp_retention_unset_help)
        }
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
        SwitchRow(stringResource(words.first), stringResource(words.second), on, enabled, "mexerica-whatsapp-transcription-$media") {
            scope.launch { model.transcribe(media, JsonValue.Bool(it)) }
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

/** A labelled switch, with an optional line below; the whole row toggles it. */
@Composable
internal fun SwitchRow(title: String, help: String?, on: Boolean, enabled: Boolean, tag: String, change: (Boolean) -> Unit) {
    Row(Modifier.fillMaxWidth().toggleable(on, enabled = enabled, role = Role.Switch, onValueChange = change).testTag(tag),
        horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.bodyMedium)
            help?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
        }
        Switch(on, null, enabled = enabled)
    }
}

@Composable
private fun Note(text: Int) = Text(stringResource(text), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)

@Composable
private fun <T> Group(title: Int, options: List<T>, selected: T, tag: String, busy: Boolean, label: @Composable (T) -> String, pick: (T) -> Unit) {
    if (options.isEmpty()) return
    val labels = (options + selected).associate { it.toString() to label(it) }
    Choice(title, selected.toString(), options.map { it.toString() }, { labels[it] ?: it }, !busy, "mexerica-whatsapp-$tag") { key ->
        options.firstOrNull { it.toString() == key }?.let(pick)
    }
}
