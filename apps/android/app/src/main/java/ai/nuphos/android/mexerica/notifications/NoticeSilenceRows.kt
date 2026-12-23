package ai.nuphos.android.mexerica.notifications

import ai.nuphos.android.R
import ai.nuphos.android.mexerica.clock.ClockPreference
import ai.nuphos.android.session.returnTime
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import java.time.Duration
import java.time.Instant
import java.time.ZonedDateTime
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

@Composable
internal fun rememberNoticeSilence(token: String?): NoticeSilenceModel? {
    val model = remember(token) { token?.let(::NoticeSilenceModel) }
    LaunchedEffect(model) { model?.load() }
    return model
}

/** Account sheet: "Do not disturb", with an end. Shown only while the server offers it. */
@Composable
internal fun NoticeSilenceRows(model: NoticeSilenceModel) {
    val scope = rememberCoroutineScope()
    val silence = model.silence
    val choose = { choice: NoticeSilence.Choice ->
        scope.launch { model.choose(choice, ClockPreference.zone().id) }
        Unit
    }

    LaunchedEffect(silence) {
        if (silence !is NoticeSilence.Until) return@LaunchedEffect
        delay(Duration.between(Instant.now(), silence.end).toMillis().coerceAtLeast(0) + 50)
        model.refresh()
    }
    Column(Modifier.fillMaxWidth()) {
        when (silence) {
            null -> {
                Line(stringResource(R.string.mexerica_silence_load_failed), Modifier.testTag("notices-load-failed"),
                    MaterialTheme.colorScheme.onSurfaceVariant)
                Action(stringResource(R.string.try_again), "notices-retry", enabled = true) { scope.launch { model.load() } }
            }
            NoticeSilence.Off -> Pause(enabled = !model.saving, choose)
            else -> {
                Line(
                    if (silence is NoticeSilence.Until) stringResource(R.string.mexerica_silence_paused_until, returnTime(silence.end))
                    else stringResource(R.string.mexerica_silence_paused_by_hand),
                    Modifier.testTag("notices-paused").semantics { liveRegion = LiveRegionMode.Polite },
                )
                Action(stringResource(R.string.mexerica_silence_resume), "notices-resume", enabled = !model.saving) {
                    choose(NoticeSilence.Choice.Off)
                }
            }
        }
        if (model.saveFailed) Line(stringResource(R.string.mexerica_silence_save_failed),
            Modifier.testTag("notices-save-failed").semantics { liveRegion = LiveRegionMode.Polite }, MaterialTheme.colorScheme.error)
    }
}

@Composable
private fun Pause(enabled: Boolean, choose: (NoticeSilence.Choice) -> Unit) {
    var open by remember { mutableStateOf(false) }
    Box(Modifier.fillMaxWidth()) {
        Action(stringResource(R.string.mexerica_silence_pause), "notices-pause", enabled) { open = true }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            @Composable
            fun item(choice: NoticeSilence.Choice, label: String) = DropdownMenuItem(
                text = { Text(label) },
                onClick = { open = false; choose(choice) },
                modifier = Modifier.testTag("notices-${choice.raw}"),
            )
            item(NoticeSilence.Choice.OneHour, stringResource(R.string.mexerica_silence_one_hour))
            item(NoticeSilence.Choice.TwoHours, stringResource(R.string.mexerica_silence_two_hours))
            item(NoticeSilence.Choice.Morning, stringResource(R.string.mexerica_silence_until,
                returnTime(NoticeSilence.morning(ZonedDateTime.now(ClockPreference.zone())))))
            HorizontalDivider()
            item(NoticeSilence.Choice.Manual, stringResource(R.string.mexerica_silence_by_hand))
        }
    }
}

@Composable
private fun Line(text: String, modifier: Modifier, color: Color = MaterialTheme.colorScheme.onSurface) =
    Text(text, modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp),
        style = MaterialTheme.typography.bodyLarge, color = color)

@Composable
private fun Action(label: String, tag: String, enabled: Boolean, onClick: () -> Unit) =
    Row(
        Modifier.fillMaxWidth().heightIn(min = 51.5.dp).clickable(enabled = enabled, role = Role.Button, onClick = onClick)
            .padding(horizontal = 16.dp).testTag(tag),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(label, style = MaterialTheme.typography.bodyLarge,
            color = MaterialTheme.colorScheme.onSurface.copy(alpha = if (enabled) 1f else 0.38f))
    }
