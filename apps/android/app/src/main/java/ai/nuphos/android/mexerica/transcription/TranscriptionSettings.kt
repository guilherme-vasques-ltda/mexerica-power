package ai.nuphos.android.mexerica.transcription

import ai.nuphos.android.R
import ai.nuphos.android.mexerica.voice.SavedVoiceKeys
import ai.nuphos.android.mexerica.voice.VoiceKeys
import ai.nuphos.android.ui.LocalAuthSession
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource

/** Settings -> Voice -> transcription of received audio and video, shown only when the server offers it; a key saved earlier can always be removed. */
@Composable
fun TranscriptionSettings() {
    val token = LocalAuthSession.current.token ?: return
    val api = remember(token) { TranscriptionApi(token) }
    var offer by remember(token) { mutableStateOf<TranscriptionOffer?>(null) }
    var usage by remember(token) { mutableStateOf<Result<TranscriptionUsage?>>(Result.success(null)) }
    var refresh by remember(token) { mutableStateOf(0) }
    var loaded by remember(token) { mutableStateOf(false) }
    LaunchedEffect(api) { offer = api.offer(); loaded = true }
    LaunchedEffect(api, offer, refresh) { usage = if (offer?.managed == true) api.usage() else Result.success(null) }
    val current = offer
    if (current == null) {
        if (loaded) SavedKeyToRemove(api)
        return
    }
    Text(stringResource(R.string.mexerica_transcription_title), style = MaterialTheme.typography.titleSmall,
        modifier = Modifier.testTag("mexerica-transcription-settings"))
    if (usage.isFailure) {
        Text(stringResource(R.string.mexerica_transcription_usage_failed), color = MaterialTheme.colorScheme.error,
            style = MaterialTheme.typography.bodySmall)
        TextButton(onClick = { refresh++ }) { Text(stringResource(R.string.try_again)) }
    }
    usage.getOrNull()?.let { month ->
        Text(stringResource(R.string.mexerica_transcription_usage, duration(month.usedMinutes), duration(month.limitMinutes)),
            style = MaterialTheme.typography.bodySmall)
        if (month.quotaExceeded) Text(
            stringResource(api.quotaNotice(current), duration(month.limitMinutes)),
            color = MaterialTheme.colorScheme.error,
            style = MaterialTheme.typography.bodySmall,
        )
        month.translation?.let { TranslationUsageLines(it) }
    }
    if (api.ownKey(current)) VoiceKeys(
        api.keys,
        listOf(TranscriptionOffer.KEY_PROVIDER),
        title = R.string.mexerica_transcription_key_title,
        help = R.string.mexerica_transcription_key_privacy,
        unreachableText = R.string.mexerica_transcription_key_unreachable,
    ) { refresh++ } else SavedKeyToRemove(api)
}

@Composable
private fun TranslationUsageLines(chars: TranslationUsage) {
    val locale = LocalConfiguration.current.locales[0]
    Text(
        stringResource(
            R.string.mexerica_translation_usage,
            TranslationUsage.number(chars.shownChars, locale),
            TranslationUsage.number(chars.limitChars, locale),
        ),
        style = MaterialTheme.typography.bodySmall,
    )
    if (chars.quotaExceeded) Text(
        stringResource(R.string.mexerica_translation_quota_exceeded),
        color = MaterialTheme.colorScheme.error,
        style = MaterialTheme.typography.bodySmall,
    )
}

@Composable
private fun SavedKeyToRemove(api: TranscriptionApi) = SavedVoiceKeys(
    api.keys,
    null,
    title = R.string.mexerica_transcription_key_title,
    off = R.string.mexerica_transcription_key_off,
    unreachableText = R.string.mexerica_transcription_key_unreachable,
)

@Composable
private fun duration(minutes: Int): String {
    val (hours, rest) = TranscriptionUsage.hoursAndMinutes(minutes)
    return when {
        hours > 0 && rest > 0 -> stringResource(R.string.mexerica_transcription_hours_minutes, hours, rest)
        hours > 0 -> stringResource(R.string.mexerica_transcription_hours, hours)
        else -> stringResource(R.string.mexerica_transcription_minutes, rest)
    }
}
