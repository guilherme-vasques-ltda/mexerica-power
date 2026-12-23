package ai.nuphos.android.mexerica.voice

import ai.nuphos.android.R
import ai.nuphos.android.ui.LocalAuthSession
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.width
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

private const val PREVIEW = "mexerica-voice-preview"

/**
 * The model and voice [provider] reads with, saved for the person on the server, and a short
 * preview read with what is shown, billed to the person's key like any reading.
 */
@Composable
internal fun SpeechVoicePicker(api: VoiceApi, provider: String) {
    val context = LocalContext.current
    val session = LocalAuthSession.current
    val scope = rememberCoroutineScope()
    var attempt by remember { mutableIntStateOf(0) }
    var offers by remember(api) { mutableStateOf<Map<String, SpeechVoiceOffer>?>(null) }
    var loadFailed by remember(api) { mutableStateOf(false) }
    var saving by remember { mutableStateOf(false) }
    var failure by remember { mutableStateOf<Int?>(null) }
    LaunchedEffect(api, attempt) {
        loadFailed = false
        try { offers = api.speechVoices() } catch (e: CancellationException) { throw e } catch (_: Exception) { loadFailed = true }
    }
    if (loadFailed) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(stringResource(R.string.mexerica_voice_choices_failed), style = MaterialTheme.typography.bodySmall)
            TextButton(onClick = { attempt++ }) { Text(stringResource(R.string.mexerica_voice_choices_retry)) }
        }
        return
    }
    val offer = offers?.get(provider) ?: return
    val previewText = stringResource(R.string.mexerica_voice_preview_text)
    DisposableEffect(provider) { onDispose { if (ReadAloud.readingId == PREVIEW) ReadAloud.stop() } }
    fun pick(choice: SpeechChoice) {
        ReadAloud.stop()
        failure = null
        saving = true
        scope.launch {
            try {
                val chosen = api.saveSpeechVoice(provider, choice)
                offers = offers?.plus(provider to offer.copy(chosen = chosen))
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                failure = R.string.mexerica_voice_choice_failed
            } finally {
                saving = false
            }
        }
    }
    Column {
        if (offer.models.size > 1) {
            Choice(R.string.mexerica_voice_model, offer.chosen.model.orEmpty(), offer.models, { it }, !saving, "mexerica-voice-model") {
                pick(offer.chosen.copy(model = it))
            }
        }
        Choice(R.string.mexerica_voice_voice, offer.chosen.voice, offer.voices, SpeechVoices::label, !saving, "mexerica-voice-voice") {
            pick(offer.chosen.copy(voice = it))
        }
        val previewing = ReadAloud.readingId == PREVIEW
        OutlinedButton(
            onClick = {
                failure = null
                ReadAloud.toggle(context, PREVIEW, previewText, session, provider to offer.chosen) {
                    failure = R.string.mexerica_voice_preview_failed
                }
            },
            enabled = !saving,
            modifier = Modifier.testTag("mexerica-voice-preview"),
        ) {
            Text(stringResource(if (previewing) R.string.mexerica_voice_preview_stop else R.string.mexerica_voice_preview))
        }
        failure?.let { Text(stringResource(it), color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall) }
    }
}

@Composable
internal fun Choice(
    title: Int?,
    value: String,
    options: List<String>,
    label: (String) -> String,
    enabled: Boolean,
    tag: String,
    onPick: (String) -> Unit,
) {
    var open by remember { mutableStateOf(false) }
    // With no title before it, a short name starts at the button's edge instead of centered in its minimum width.
    val width = if (title == null) Modifier.defaultMinSize(minWidth = 1.dp) else Modifier
    Row(verticalAlignment = Alignment.CenterVertically) {
        if (title != null) {
            Text(stringResource(title), style = MaterialTheme.typography.bodyMedium)
            Spacer(Modifier.width(8.dp))
        }
        Box {
            TextButton(onClick = { open = true }, enabled = enabled, modifier = width.testTag(tag)) { Text(label(value)) }
            DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
                options.forEach { option ->
                    DropdownMenuItem(text = { Text(label(option)) }, onClick = { open = false; if (option != value) onPick(option) })
                }
            }
        }
    }
}
