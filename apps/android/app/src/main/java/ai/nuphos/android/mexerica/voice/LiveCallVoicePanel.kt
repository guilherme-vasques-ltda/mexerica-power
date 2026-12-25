package ai.nuphos.android.mexerica.voice

import ai.nuphos.android.R
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ExpandMore
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.RadioButton
import androidx.compose.material3.RadioButtonDefaults
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch

/** A text button's own padding, taken back so its words line up with the title above. */
private val TEXT_BUTTON_INSET = (-12).dp

/** What a segmented button keeps around its name, with its border and a hair to spare. */
private val SEGMENT_PADDING = 26.dp

/** The voice and the pace of the call in progress, over the call's screen. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun LiveCallVoicePanel(call: LiveCall, voices: LiveCallVoices, scope: CoroutineScope, onDismiss: () -> Unit) {
    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)) {
        LiveCallVoiceChoices(call.pace, voices, scope) { value -> call.setPace(value) { scope.launch { voices.keepPace(it) } } }
    }
}

/**
 * The pace changes now, and the one marked is the one the voice confirmed: a Gemini call says it cannot, and a call
 * whose server does not offer it leaves it out. The voice waits for the next call.
 */
@Composable
internal fun LiveCallVoiceChoices(pace: LiveCall.Pace?, voices: LiveCallVoices, scope: CoroutineScope, onPace: (String) -> Unit) {
    LaunchedEffect(voices) { voices.load() }
    Column(
        Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).navigationBarsPadding().padding(start = 24.dp, end = 24.dp, bottom = 24.dp)
            .testTag("mexerica-live-voice-panel"),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text(stringResource(R.string.mexerica_live_voice_and_pace), style = MaterialTheme.typography.titleLarge, modifier = Modifier.semantics { heading() })
        if (pace != null || voices.provider == LiveCallOptions.GOOGLE) {
            Title(R.string.mexerica_live_pace)
            if (pace != null) PaceChoices(pace, voices.keepsPace, voices.paceNotKept, onPace)
            else Note(R.string.mexerica_live_pace_gemini, "mexerica-live-pace-note")
            HorizontalDivider(Modifier.padding(vertical = 8.dp))
        }
        Title(R.string.mexerica_live_voice)
        val options = voices.options
        val voice = voices.voice
        val note = if (voices.own) R.string.mexerica_live_voice_next_bot else R.string.mexerica_live_voice_next_usual
        when {
            options != null && voice != null -> {
                VoiceRow(voice, options.voices, enabled = voices.saving == null) { scope.launch { voices.pickVoice(it) } }
                if (voices.voiceNotSaved) Problem(R.string.mexerica_live_voice_not_saved) else Note(note, "mexerica-live-voice-note")
            }
            voices.optionsFailed -> {
                Problem(R.string.mexerica_live_voices_failed)
                TextButton(onClick = { scope.launch { voices.load() } }, modifier = Modifier.offset(x = TEXT_BUTTON_INSET)) { Text(stringResource(R.string.try_again)) }
            }
            // As tall as the list that comes next, so the pace above does not move under the finger.
            else -> {
                Box(Modifier.heightIn(min = 56.dp), contentAlignment = Alignment.CenterStart) { Note(R.string.mexerica_live_loading, "mexerica-live-voice-loading") }
                Note(note, "mexerica-live-voice-note")
            }
        }
    }
}

/** The voice of the next call, as a line that opens the list; off while a pick is saved, so another is never lost in silence. */
@Composable
private fun VoiceRow(voice: String, voices: List<String>, enabled: Boolean, onPick: (String) -> Unit) {
    var open by remember { mutableStateOf(false) }
    val colors = MaterialTheme.colorScheme
    val off = colors.onSurface.copy(alpha = 0.38f)
    Box(Modifier.fillMaxWidth()) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = 56.dp).clickable(enabled = enabled, role = Role.DropdownList) { open = true }.testTag("mexerica-live-next-voice"),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(SpeechVoices.label(voice), Modifier.weight(1f), style = MaterialTheme.typography.bodyLarge, color = if (enabled) colors.onSurface else off,
                maxLines = 1, overflow = TextOverflow.Ellipsis)
            Icon(Icons.Outlined.ExpandMore, null, tint = if (enabled) colors.onSurfaceVariant else off)
        }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            voices.forEach { DropdownMenuItem(text = { Text(SpeechVoices.label(it)) }, onClick = { open = false; if (it != voice) onPick(it) }) }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun PaceChoices(pace: LiveCall.Pace, kept: Boolean, notKept: Boolean, onPick: (String) -> Unit) {
    val colors = MaterialTheme.colorScheme
    val free = pace.asked == null
    val names = BOT_VOICE_PACES.map { stringResource(wordLabel(it)) }
    val measurer = rememberTextMeasurer()
    val style = MaterialTheme.typography.labelLarge
    BoxWithConstraints(Modifier.fillMaxWidth()) {
        val widest = with(LocalDensity.current) { names.maxOf { measurer.measure(it, style, maxLines = 1, softWrap = false).size.width }.toDp() }
        if (widest + SEGMENT_PADDING <= maxWidth / names.size) SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth()) {
            BOT_VOICE_PACES.forEachIndexed { index, value ->
                SegmentedButton(
                    selected = pace.current == value,
                    onClick = { onPick(value) },
                    enabled = free,
                    shape = SegmentedButtonDefaults.itemShape(index, BOT_VOICE_PACES.size),
                    // Inverted, like the muted microphone; the mark stays as strong while a pace is on its way.
                    colors = SegmentedButtonDefaults.colors(
                        activeContainerColor = colors.onSurface, activeContentColor = colors.surface,
                        disabledActiveContainerColor = colors.onSurface, disabledActiveContentColor = colors.surface,
                    ),
                    icon = {},
                    modifier = Modifier.testTag("mexerica-live-pace-$value"),
                ) { Text(names[index], style = style, maxLines = 1) }
            }
        } else Column(Modifier.selectableGroup()) {
            // With large text a name does not fit in a third of the line: one below the other, each one whole.
            BOT_VOICE_PACES.forEachIndexed { index, value ->
                Row(
                    Modifier.fillMaxWidth().heightIn(min = 48.dp)
                        .selectable(selected = pace.current == value, enabled = free, role = Role.RadioButton) { onPick(value) }
                        .testTag("mexerica-live-pace-$value"),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    RadioButton(selected = pace.current == value, onClick = null, enabled = free,
                        colors = RadioButtonDefaults.colors(selectedColor = colors.onSurface, disabledSelectedColor = colors.onSurface))
                    Text(names[index], Modifier.padding(start = 12.dp), style = MaterialTheme.typography.bodyLarge)
                }
            }
        }
    }
    val status = when {
        pace.asked != null -> R.string.mexerica_live_pace_changing
        pace.refused -> R.string.mexerica_live_pace_refused
        notKept -> R.string.mexerica_live_pace_not_kept
        kept -> R.string.mexerica_live_pace_kept
        else -> R.string.mexerica_live_pace_once
    }
    val failed = pace.asked == null && (pace.refused || notKept)
    // Always two lines tall: the panel grows upwards and would move the buttons away.
    Text(stringResource(status), style = MaterialTheme.typography.bodySmall, color = if (failed) colors.error else colors.onSurfaceVariant, minLines = 2,
        modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }.testTag("mexerica-live-pace-note"))
}

@Composable
private fun Title(text: Int) = Text(stringResource(text), style = MaterialTheme.typography.titleSmall, modifier = Modifier.semantics { heading() })

@Composable
private fun Note(text: Int, tag: String) = Text(stringResource(text), style = MaterialTheme.typography.bodySmall,
    color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.testTag(tag))

@Composable
private fun Problem(text: Int) = Text(stringResource(text), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error,
    modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }.testTag("mexerica-live-voice-problem"))
