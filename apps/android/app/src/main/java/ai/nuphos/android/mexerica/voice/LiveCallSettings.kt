package ai.nuphos.android.mexerica.voice

import ai.nuphos.android.R
import android.media.MediaPlayer
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Job
import kotlinx.coroutines.job
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

/**
 * Settings > Voice > Live: the provider, model and voice of calls with the Bot, saved per account.
 * [details] holds the silence, model and voice choices, so the Voice screen in areas can keep them closed;
 * the provider, its alerts and the cost stay outside.
 */
@Composable
internal fun LiveCallSettings(
    api: VoiceApi,
    offer: VoiceCapabilities,
    userId: String?,
    titled: Boolean = true,
    details: @Composable (choices: @Composable () -> Unit) -> Unit = { it() },
) {
    val relay = offer.relay ?: return
    val context = LocalContext.current
    val language = LocalConfiguration.current.locales[0].toLanguageTag()
    val usable = LiveCallChoice.usable(offer, VoiceOffer.keys)
    // On the Voice screen in blocks, the block above already names the call.
    if (titled) Text(stringResource(R.string.mexerica_live_title), style = MaterialTheme.typography.titleSmall,
        modifier = Modifier.testTag("mexerica-live-settings"))
    Text(stringResource(R.string.mexerica_live_help), style = MaterialTheme.typography.bodySmall)
    if (usable.isEmpty()) {
        Text(stringResource(R.string.mexerica_live_no_key), style = MaterialTheme.typography.bodySmall)
        return
    }
    var provider by remember(userId, usable) {
        mutableStateOf(LiveCallChoice.provider(LiveCallChoice.saved(context, userId, LiveCallChoice.providerKey()), usable)!!)
    }
    var readTerms by remember(userId) { mutableStateOf(false) }
    if (usable.size > 1) {
        Text(stringResource(R.string.mexerica_live_provider), style = MaterialTheme.typography.bodyMedium)
        Column(Modifier.selectableGroup()) {
            usable.forEach { option ->
                Row(
                    Modifier.fillMaxWidth().selectable(selected = provider == option, role = Role.RadioButton, onClick = {
                        if (provider != option && option == LiveCallOptions.GOOGLE) readTerms = true
                        provider = option
                        LiveCallChoice.save(context, userId, LiveCallChoice.providerKey(), option)
                    }),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    RadioButton(selected = provider == option, onClick = null)
                    Text(VoiceKey.NAMES[option] ?: option, modifier = Modifier.padding(start = 8.dp))
                }
            }
        }
    }
    providerNote(provider)?.let {
        Text(stringResource(it), style = MaterialTheme.typography.bodySmall, modifier = Modifier.testTag("mexerica-live-provider-note"))
    }
    if (provider == LiveCallOptions.GOOGLE && relay.geminiTerms != null) GeminiTermsStatus(api, readTerms) { readTerms = it }
    if (provider == LiveCallOptions.GOOGLE && GeminiBot.known(relay.geminiBot)) GeminiBotCard(api)
    val savedKey = LiveCallChoice.optionsLoad(provider, VoiceOffer.keys)
    var options by remember(provider, savedKey) { mutableStateOf<LiveCallOptions?>(null) }
    var problem by remember(provider, savedKey) { mutableStateOf<LiveCallProblem?>(null) }
    var attempt by remember(provider, savedKey) { mutableStateOf(0) }
    LaunchedEffect(provider, attempt, savedKey) {
        problem = null
        runCatching { api.liveOptions(provider) }
            .onSuccess { options = it }
            .onFailure { if (it is kotlinx.coroutines.CancellationException) throw it; problem = LiveCallProblem.of(it) }
    }
    val loaded = options
    var previewProblem by remember(provider) { mutableStateOf<LiveCallProblem?>(null) }
    // What failed stays in sight, even with the details closed.
    problem?.let {
        Text(stringResource(problemText(it)), color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
        TextButton(onClick = { attempt++ }) { Text(stringResource(R.string.try_again)) }
    }
    details {
        SilencePicker(relay, offer.silenceSeconds, userId)
        if (loaded == null) {
            if (problem == null) Text(stringResource(R.string.mexerica_live_loading), style = MaterialTheme.typography.bodySmall)
        } else LiveCallChoices(api, provider, loaded, userId, language) { previewProblem = it }
    }
    previewProblem?.let { Text(stringResource(problemText(it)), color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall) }
    if (loaded != null) Text(stringResource(R.string.mexerica_live_cost), style = MaterialTheme.typography.bodySmall)
}

@Composable
private fun LiveCallChoices(api: VoiceApi, provider: String, loaded: LiveCallOptions, userId: String?, language: String, onProblem: (LiveCallProblem?) -> Unit) {
    val context = LocalContext.current
    var model by remember(provider, loaded) { mutableStateOf(loaded.model(LiveCallChoice.saved(context, userId, LiveCallChoice.modelKey(provider)))) }
    var voice by remember(provider, loaded) { mutableStateOf(loaded.voice(LiveCallChoice.saved(context, userId, LiveCallChoice.voiceKey(provider)))) }
    val scope = rememberCoroutineScope()
    var previewing by remember(provider) { mutableStateOf<Job?>(null) }
    DisposableEffect(provider) { onDispose { previewing?.cancel() } }
    Choice(stringResource(R.string.mexerica_live_model), model, loaded.models, "mexerica-live-model") {
        previewing?.cancel()
        model = it
        LiveCallChoice.save(context, userId, LiveCallChoice.modelKey(provider), it)
    }
    Row(verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.weight(1f)) {
            Choice(stringResource(R.string.mexerica_live_voice), voice, loaded.voices, "mexerica-live-voice") {
                previewing?.cancel()
                voice = it
                LiveCallChoice.save(context, userId, LiveCallChoice.voiceKey(provider), it)
            }
        }
        val playing = previewing?.isActive == true
        OutlinedButton(modifier = Modifier.testTag("mexerica-live-preview"), onClick = {
            previewing?.cancel()
            if (playing) { previewing = null; return@OutlinedButton }
            onProblem(null)
            val picked = voice
            val pickedModel = model
            previewing = scope.launch {
                val mine = coroutineContext.job
                LivePreviewTurn.start(mine)
                try {
                    playFromMemory(api.livePreview(provider, pickedModel, picked, language))
                } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) {
                    onProblem(LiveCallProblem.of(e))
                } finally { previewing = null; LivePreviewTurn.ended(mine) }
            }
        }) { Text(stringResource(if (playing) R.string.mexerica_live_preview_stop else R.string.mexerica_live_preview)) }
    }
}

@Composable
private fun Choice(label: String, value: String, values: List<String>, tag: String, onPick: (String) -> Unit) {
    var open by remember { mutableStateOf(false) }
    Column {
        Text(label, style = MaterialTheme.typography.bodyMedium)
        Box {
            TextButton(onClick = { open = true }, modifier = Modifier.testTag(tag)) { Text(value) }
            DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
                values.forEach { option ->
                    DropdownMenuItem(text = { Text(option) }, onClick = { open = false; onPick(option) })
                }
            }
        }
    }
}

/** Plays a short clip held in memory; it is never written to disk. */
internal suspend fun playFromMemory(audio: ByteArray) {
    val media = MediaPlayer()
    try {
        suspendCancellableCoroutine { done ->
            media.setAudioAttributes(ReadAloud.SPEECH)
            media.setDataSource(ReadAloud.MemoryAudio(audio))
            media.setOnCompletionListener { if (done.isActive) done.resume(Unit) }
            media.setOnErrorListener { _, _, _ -> if (done.isActive) done.resumeWithException(PreviewPlaybackFailed()); true }
            media.setOnPreparedListener { it.start() }
            media.prepareAsync()
        }
    } finally {
        media.release()
    }
}

/** Whether this person accepted Google's terms for Gemini calls, with the way to read and accept them. */
@Composable
private fun GeminiTermsStatus(api: VoiceApi, open: Boolean, onOpen: (Boolean) -> Unit) {
    var accepted by remember { mutableStateOf<Boolean?>(null) }
    LaunchedEffect(Unit) { accepted = runCatching { api.geminiTerms().accepted }.getOrNull() }
    if (accepted == false) {
        Text(stringResource(R.string.mexerica_live_gemini_needed), style = MaterialTheme.typography.bodySmall)
        TextButton(onClick = { onOpen(true) }, modifier = Modifier.testTag("mexerica-gemini-read")) { Text(stringResource(R.string.mexerica_live_gemini_read)) }
    }
    if (open && accepted != true) GeminiTermsDialog(api, onAccepted = { accepted = true; onOpen(false) }, onDismiss = { onOpen(false) })
}

/** How long a call may stay silent before it ends: the server's choices, saved per account on this phone. */
@Composable
private fun SilencePicker(relay: VoiceCapabilities.Relay, serverDefault: Int, userId: String?) {
    if (relay.silenceChoices.isEmpty()) return
    val context = LocalContext.current
    var picked by remember(userId, relay) {
        mutableStateOf(LiveCallChoice.silence(LiveCallChoice.saved(context, userId, LiveCallChoice.silenceKey()), relay)
            ?: serverDefault.takeIf(relay.silenceChoices::contains) ?: relay.silenceChoices.first())
    }
    val labels = relay.silenceChoices.associateWith { seconds ->
        if (seconds % 60 == 0) stringResource(R.string.mexerica_live_silence_minutes, seconds / 60)
        else stringResource(R.string.mexerica_live_silence_seconds, seconds)
    }
    Choice(stringResource(R.string.mexerica_live_silence), labels.getValue(picked), labels.values.toList(), "mexerica-live-silence") { label ->
        val seconds = labels.entries.first { it.value == label }.key
        picked = seconds
        LiveCallChoice.save(context, userId, LiveCallChoice.silenceKey(), seconds.toString())
    }
}
