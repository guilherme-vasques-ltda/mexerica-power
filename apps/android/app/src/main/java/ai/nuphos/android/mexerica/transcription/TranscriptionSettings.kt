package ai.nuphos.android.mexerica.transcription

import ai.nuphos.android.R
import ai.nuphos.android.mexerica.voice.SavedVoiceKeys
import ai.nuphos.android.mexerica.voice.VoiceArea
import ai.nuphos.android.mexerica.voice.VoiceKeys
import ai.nuphos.android.mexerica.voice.VoiceUse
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

/**
 * Settings -> Voice -> transcription of received audio and video, shown only when the server offers it; a key saved earlier can always be removed.
 * As an area of the Voice screen it always shows, with its month in sight; its own key sits in the screen's single connection list.
 */
@Composable
fun TranscriptionSettings(block: Boolean = false) {
    val token = LocalAuthSession.current.token ?: return
    val api = remember(token) { TranscriptionApi(token) }
    var offer by remember(token) { mutableStateOf<TranscriptionOffer?>(null) }
    var usage by remember(token) { mutableStateOf<Result<TranscriptionUsage?>>(Result.success(null)) }
    var refresh by remember(token) { mutableStateOf(0) }
    var loaded by remember(token) { mutableStateOf(false) }
    LaunchedEffect(api) { offer = api.offer(); loaded = true }
    LaunchedEffect(api, offer, refresh) { usage = if (offer?.managed == true) api.usage() else Result.success(null) }
    val current = offer
    if (block) {
        val ownKey = current != null && api.ownKey(current)
        VoiceArea(R.string.mexerica_voice_area_files_title, R.string.mexerica_voice_block_transcription_help, "transcription") {
            Text(
                stringResource(if (current == null) R.string.mexerica_voice_block_transcription_unavailable else R.string.mexerica_transcription_key_privacy),
                style = MaterialTheme.typography.bodySmall,
            )
            if (current != null) UsageLines(api, current, usage) { refresh++ }
        }
        if (loaded && !ownKey) SavedKeyToRemove(api)
        return
    }
    if (current == null) {
        if (loaded) SavedKeyToRemove(api)
        return
    }
    Text(stringResource(R.string.mexerica_transcription_title), style = MaterialTheme.typography.titleSmall,
        modifier = Modifier.testTag("mexerica-transcription-settings"))
    UsageLines(api, current, usage) { refresh++ }
    if (api.ownKey(current)) VoiceKeys(
        api.keys,
        listOf(TranscriptionOffer.KEY_PROVIDER),
        title = R.string.mexerica_transcription_key_title,
        help = R.string.mexerica_transcription_key_privacy,
        unreachableText = R.string.mexerica_transcription_key_unreachable,
    ) { refresh++ } else SavedKeyToRemove(api)
}

/**
 * The transcription key as one more account in the Voice screen's single connection list, shown while [open]; nothing
 * where the server takes no own key. A saved key that stopped working calls [onBroken], so the list opens by itself.
 */
@Composable
fun TranscriptionConnection(open: Boolean, onBroken: () -> Unit) {
    val token = LocalAuthSession.current.token ?: return
    val api = remember(token) { TranscriptionApi(token) }
    var offer by remember(token) { mutableStateOf<TranscriptionOffer?>(null) }
    LaunchedEffect(api) { offer = api.offer() }
    val current = offer ?: return
    if (!api.ownKey(current)) return
    LaunchedEffect(api) { if (runCatching { api.keys.keys() }.getOrNull().orEmpty().any { !it.working }) onBroken() }
    if (open) VoiceKeys(
        api.keys,
        listOf(TranscriptionOffer.KEY_PROVIDER),
        title = null,
        help = null,
        unreachableText = R.string.mexerica_transcription_key_unreachable,
        uses = mapOf(TranscriptionOffer.KEY_PROVIDER to listOf(VoiceUse.TRANSCRIPTION)),
    ) {}
}

/** This month's minutes and any limit reached, for transcription and for translation. */
@Composable
private fun UsageLines(api: TranscriptionApi, current: TranscriptionOffer, usage: Result<TranscriptionUsage?>, retry: () -> Unit) {
    if (usage.isFailure) {
        Text(stringResource(R.string.mexerica_transcription_usage_failed), color = MaterialTheme.colorScheme.error,
            style = MaterialTheme.typography.bodySmall)
        TextButton(onClick = retry) { Text(stringResource(R.string.try_again)) }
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
