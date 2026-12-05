package ai.nuphos.android.mexerica.voice

import ai.nuphos.android.R
import android.media.AudioAttributes
import android.media.MediaDataSource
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
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

/** Settings > Voice > Live: the provider, model and voice of calls with the Bot, saved per account. */
@Composable
internal fun LiveCallSettings(api: VoiceApi, offer: VoiceCapabilities, userId: String?) {
    if ("realtime" !in offer.call || offer.realtime.isEmpty()) return
    val context = LocalContext.current
    val language = LocalConfiguration.current.locales[0].toLanguageTag()
    val usable = LiveCallChoice.usable(offer, VoiceOffer.keys)
    Text(stringResource(R.string.mexerica_live_title), style = MaterialTheme.typography.titleSmall,
        modifier = Modifier.testTag("mexerica-live-settings"))
    Text(stringResource(R.string.mexerica_live_help), style = MaterialTheme.typography.bodySmall)
    if (usable.isEmpty()) {
        Text(stringResource(R.string.mexerica_live_no_key), style = MaterialTheme.typography.bodySmall)
        return
    }
    var provider by remember(userId, usable) {
        mutableStateOf(LiveCallChoice.provider(LiveCallChoice.saved(context, userId, LiveCallChoice.providerKey()), usable)!!)
    }
    if (usable.size > 1) {
        Text(stringResource(R.string.mexerica_live_provider), style = MaterialTheme.typography.bodyMedium)
        Column(Modifier.selectableGroup()) {
            usable.forEach { option ->
                Row(
                    Modifier.fillMaxWidth().selectable(selected = provider == option, role = Role.RadioButton, onClick = {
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
    var options by remember(provider) { mutableStateOf<LiveCallOptions?>(null) }
    var problem by remember(provider) { mutableStateOf<LiveCallProblem?>(null) }
    var attempt by remember(provider) { mutableStateOf(0) }
    LaunchedEffect(provider, attempt) {
        problem = null
        runCatching { api.liveOptions(provider) }
            .onSuccess { options = it }
            .onFailure { if (it is kotlinx.coroutines.CancellationException) throw it; problem = LiveCallProblem.of(it) }
    }
    val loaded = options
    problem?.let {
        Text(stringResource(problemText(it)), color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
        TextButton(onClick = { attempt++ }) { Text(stringResource(R.string.try_again)) }
    }
    if (loaded == null) {
        if (problem == null) Text(stringResource(R.string.mexerica_live_loading), style = MaterialTheme.typography.bodySmall)
        return
    }
    var model by remember(provider, loaded) { mutableStateOf(loaded.model(LiveCallChoice.saved(context, userId, LiveCallChoice.modelKey(provider)))) }
    var voice by remember(provider, loaded) { mutableStateOf(loaded.voice(LiveCallChoice.saved(context, userId, LiveCallChoice.voiceKey(provider)))) }
    Choice(stringResource(R.string.mexerica_live_model), model, loaded.models, "mexerica-live-model") {
        model = it
        LiveCallChoice.save(context, userId, LiveCallChoice.modelKey(provider), it)
    }
    val scope = rememberCoroutineScope()
    var previewing by remember { mutableStateOf<Job?>(null) }
    var previewProblem by remember(provider) { mutableStateOf<LiveCallProblem?>(null) }
    DisposableEffect(Unit) { onDispose { previewing?.cancel() } }
    Row(verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.weight(1f)) {
            Choice(stringResource(R.string.mexerica_live_voice), voice, loaded.voices, "mexerica-live-voice") {
                voice = it
                LiveCallChoice.save(context, userId, LiveCallChoice.voiceKey(provider), it)
            }
        }
        val playing = previewing?.isActive == true
        OutlinedButton(modifier = Modifier.testTag("mexerica-live-preview"), onClick = {
            previewing?.cancel()
            if (playing) { previewing = null; return@OutlinedButton }
            previewProblem = null
            val picked = voice
            val pickedModel = model
            previewing = scope.launch {
                try {
                    playFromMemory(api.livePreview(provider, pickedModel, picked, language))
                } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) {
                    previewProblem = LiveCallProblem.of(e)
                } finally { previewing = null }
            }
        }) { Text(stringResource(if (playing) R.string.mexerica_live_preview_stop else R.string.mexerica_live_preview)) }
    }
    previewProblem?.let { Text(stringResource(problemText(it)), color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall) }
    Text(stringResource(R.string.mexerica_live_cost), style = MaterialTheme.typography.bodySmall)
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
private suspend fun playFromMemory(audio: ByteArray) {
    val media = MediaPlayer()
    try {
        suspendCancellableCoroutine { done ->
            media.setAudioAttributes(AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
            media.setDataSource(object : MediaDataSource() {
                override fun readAt(position: Long, buffer: ByteArray, offset: Int, size: Int): Int {
                    if (position >= audio.size) return -1
                    val count = minOf(size, audio.size - position.toInt())
                    System.arraycopy(audio, position.toInt(), buffer, offset, count)
                    return count
                }
                override fun getSize(): Long = audio.size.toLong()
                override fun close() {}
            })
            media.setOnCompletionListener { if (done.isActive) done.resume(Unit) }
            media.setOnErrorListener { _, _, _ -> if (done.isActive) done.resumeWithException(PreviewPlaybackFailed()); true }
            media.setOnPreparedListener { it.start() }
            media.prepareAsync()
        }
    } finally {
        media.release()
    }
}
