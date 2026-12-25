package ai.nuphos.android.mexerica.voice

import ai.nuphos.android.R
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch

/** A text button's own padding, taken back so its words line up with the title above. */
private val TEXT_BUTTON_INSET = (-12).dp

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
        if (pace != null || voices.provider == LiveCallOptions.GOOGLE) {
            Title(R.string.mexerica_live_pace)
            if (pace != null) PaceChoices(pace, voices.keepsPace, voices.paceNotKept, onPace)
            else Note(R.string.mexerica_live_pace_gemini, "mexerica-live-pace-note")
            HorizontalDivider(Modifier.padding(vertical = 8.dp))
        }
        Title(R.string.mexerica_live_voice)
        val options = voices.options
        val voice = voices.voice
        when {
            options != null && voice != null -> {
                Box(Modifier.offset(x = TEXT_BUTTON_INSET)) {
                    Choice(null, voice, options.voices, SpeechVoices::label, voices.saving == null, "mexerica-live-next-voice") {
                        scope.launch { voices.pickVoice(it) }
                    }
                }
                Note(if (voices.own) R.string.mexerica_live_voice_next_bot else R.string.mexerica_live_voice_next_usual, "mexerica-live-voice-note")
                if (voices.voiceNotSaved) Problem(R.string.mexerica_live_voice_not_saved)
            }
            voices.optionsFailed -> {
                Problem(R.string.mexerica_live_voices_failed)
                TextButton(onClick = { scope.launch { voices.load() } }, modifier = Modifier.offset(x = TEXT_BUTTON_INSET)) { Text(stringResource(R.string.try_again)) }
            }
            else -> Note(R.string.mexerica_live_loading, "mexerica-live-voice-note")
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun PaceChoices(pace: LiveCall.Pace, kept: Boolean, notKept: Boolean, onPick: (String) -> Unit) {
    SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth()) {
        BOT_VOICE_PACES.forEachIndexed { index, value ->
            SegmentedButton(
                selected = pace.current == value,
                onClick = { onPick(value) },
                enabled = pace.asked == null,
                shape = SegmentedButtonDefaults.itemShape(index, BOT_VOICE_PACES.size),
                icon = {},
                modifier = Modifier.testTag("mexerica-live-pace-$value"),
            ) { Text(stringResource(wordLabel(value)), maxLines = 1) }
        }
    }
    val status = when {
        pace.asked != null -> R.string.mexerica_live_pace_changing
        pace.refused -> R.string.mexerica_live_pace_refused
        notKept -> R.string.mexerica_live_pace_not_kept
        kept -> R.string.mexerica_live_pace_kept
        else -> R.string.mexerica_live_pace_once
    }
    // Always two lines tall: the panel grows upwards and would move the buttons away.
    Text(stringResource(status), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, minLines = 2,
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
