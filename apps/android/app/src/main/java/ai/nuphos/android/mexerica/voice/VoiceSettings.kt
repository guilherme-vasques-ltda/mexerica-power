package ai.nuphos.android.mexerica.voice

import ai.nuphos.android.R
import ai.nuphos.android.ui.LocalAuthSession
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/** Settings -> Voice: the voice offer, then transcription of received media, each only where the server offers it. */
@Composable
fun MexericaVoiceSettings() {
    VoiceSection()
    ai.nuphos.android.mexerica.transcription.TranscriptionSettings()
}

@Composable
private fun VoiceSection() {
    val token = LocalAuthSession.current.token
    var voice by remember(token) { mutableStateOf<VoiceCapabilities?>(null) }
    LaunchedEffect(token) {
        voice = token?.let { runCatching { VoiceApi(it).capabilities() }.getOrNull() }
        VoiceOffer.refresh(token, force = true)
    }
    val api = remember(token) { token?.let(::VoiceApi) }
    val offer = voice
    val account = VoiceToText.accountFor(LocalAuthSession.current.user?.id, token)
    // A provider picked earlier keeps the choice reachable, so the person can go back to standard
    // dictation even where the server no longer offers voice to text.
    val picked = VoiceToText.chosen(LocalContext.current, account).let { it != null && it != VoiceToText.SERVER }
    if (offer == null) {
        if (picked) VoiceToTextPicker(null, account)
        if (api != null) SavedVoiceKeys(api, null)
        return
    }
    Text(stringResource(R.string.mexerica_voice_title), style = MaterialTheme.typography.titleSmall,
        modifier = Modifier.testTag("mexerica-voice-settings"))
    Text(stringResource(R.string.mexerica_voice_privacy))
    Text(stringResource(R.string.mexerica_voice_call_answers), style = MaterialTheme.typography.bodySmall)
    Text(stringResource(R.string.mexerica_voice_limits, maxOf(1, offer.maxCallSeconds / 60), offer.silenceSeconds),
        style = MaterialTheme.typography.bodySmall)
    if (offer.insecureServer) Text(stringResource(R.string.mexerica_voice_insecure_server), style = MaterialTheme.typography.bodySmall)
    if (offer.tts.isNotEmpty()) ReadAloudPicker(offer, LocalAuthSession.current.user?.id, api)
    if (api != null) LiveCallSettings(api, offer, LocalAuthSession.current.user?.id)
    if (offer.stt.isNotEmpty() || picked || OnDeviceSpeech.available(LocalContext.current)) VoiceToTextPicker(offer, account)
    if (api != null) { if (offer.keys.isNotEmpty()) VoiceKeys(api, offer.keys) { VoiceOffer.refresh(token, force = true) } else SavedVoiceKeys(api, offer) }
}

/** Who reads replies aloud on this phone: its own voice, or a provider the person has a working key for. */
@Composable
private fun ReadAloudPicker(offer: VoiceCapabilities, userId: String?, api: VoiceApi?) {
    val context = LocalContext.current
    var chosen by remember(userId) { mutableStateOf(ReadAloud.chosen(context, userId)) }
    val usable = offer.tts.filter { provider -> VoiceOffer.keys.any { it.provider == provider && it.working } }
    val options = listOf(ReadAloudText.DEVICE) + usable
    Text(stringResource(R.string.mexerica_voice_read_aloud), style = MaterialTheme.typography.titleSmall)
    Column(Modifier.selectableGroup()) {
        options.forEach { option ->
            Row(
                Modifier.fillMaxWidth().selectable(
                    selected = (chosen.takeIf { it in options } ?: ReadAloudText.DEVICE) == option,
                    role = Role.RadioButton,
                    onClick = { chosen = option; ReadAloud.choose(context, userId, option) },
                ).testTag("mexerica-read-aloud-$option"),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                RadioButton(selected = (chosen.takeIf { it in options } ?: ReadAloudText.DEVICE) == option, onClick = null)
                Text(
                    if (option == ReadAloudText.DEVICE) stringResource(R.string.mexerica_voice_read_device) else VoiceKey.NAMES[option] ?: option,
                    modifier = Modifier.padding(start = 8.dp),
                )
            }
        }
    }
    val shown = chosen.takeIf { it in options } ?: ReadAloudText.DEVICE
    // One picker per provider, so a save still on its way for the previous one never shows under the next.
    if (api != null && shown != ReadAloudText.DEVICE && shown in offer.speechVoices) key(shown) { SpeechVoicePicker(api, shown) }
    Text(stringResource(R.string.mexerica_voice_read_help), style = MaterialTheme.typography.bodySmall)
}

/**
 * Who turns dictation into text: the server's dictation, this phone where it recognizes speech
 * offline, or a provider the person has a working key for.
 */
@Composable
private fun VoiceToTextPicker(offer: VoiceCapabilities?, account: String?) {
    val context = LocalContext.current
    var chosen by remember(account) { mutableStateOf(VoiceToText.chosen(context, account)) }
    val usable = offer?.stt.orEmpty().filter { provider -> VoiceOffer.keys.any { it.provider == provider && it.working } }
    val lost = VoiceToText.lost(chosen, offer, VoiceOffer.keys)
    val device = remember { OnDeviceSpeech.available(context) }
    // A lost pick stays shown as picked, so standard dictation is only marked when it is used.
    val options = VoiceToText.options(chosen, device, usable, lost)
    val selected = (if (lost || chosen == VoiceToText.DEVICE) chosen else VoiceToText.provider(chosen, offer, VoiceOffer.keys))
        ?: VoiceToText.SERVER
    Text(stringResource(R.string.mexerica_voice_stt_title), style = MaterialTheme.typography.titleSmall)
    Column(Modifier.selectableGroup()) {
        options.forEach { option ->
            Row(
                Modifier.fillMaxWidth().selectable(
                    selected = selected == option,
                    role = Role.RadioButton,
                    onClick = { chosen = option; VoiceToText.choose(context, account, option) },
                ).testTag("mexerica-voice-to-text-$option"),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                RadioButton(selected = selected == option, onClick = null)
                Text(
                    when (option) {
                        VoiceToText.SERVER -> stringResource(R.string.mexerica_voice_stt_server)
                        VoiceToText.DEVICE -> stringResource(R.string.mexerica_voice_stt_device)
                        else -> VoiceKey.NAMES[option] ?: option
                    },
                    modifier = Modifier.padding(start = 8.dp),
                )
            }
        }
    }
    if (lost) {
        Text(
            stringResource(R.string.mexerica_voice_stt_key_lost),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.error,
            modifier = Modifier.testTag("mexerica-voice-to-text-lost"),
        )
    }
    if (selected == VoiceToText.DEVICE) {
        Text(
            stringResource(if (device) R.string.mexerica_voice_stt_device_help else R.string.mexerica_voice_stt_device_unavailable),
            style = MaterialTheme.typography.bodySmall,
            color = if (device) Color.Unspecified else MaterialTheme.colorScheme.error,
        )
    }
    Text(stringResource(R.string.mexerica_voice_stt_help), style = MaterialTheme.typography.bodySmall)
}

/**
 * Keys saved while voice was on, shown where it is now off or the server offers no keys: they can
 * only be removed. A server without voice answers with an error, read as none.
 */
@Composable
internal fun SavedVoiceKeys(
    api: VoiceApi,
    offer: VoiceCapabilities?,
    title: Int = R.string.mexerica_voice_keys_title,
    off: Int = R.string.mexerica_voice_keys_off,
    unreachableText: Int = R.string.mexerica_voice_key_unreachable,
) {
    val scope = rememberCoroutineScope()
    var keys by remember(api) { mutableStateOf<List<VoiceKey>>(emptyList()) }
    var busy by remember(api) { mutableStateOf(false) }
    var failed by remember(api) { mutableStateOf(false) }
    var unreachable by remember(api) { mutableStateOf(false) }
    var attempt by remember(api) { mutableStateOf(0) }
    // A server that refuses, like one without voice, has none; a server error or a lost connection keeps the last list.
    LaunchedEffect(api, attempt) {
        VoiceKey.afterRead(keys, runCatching { api.keys() }).let { (read, offline) -> keys = read; unreachable = offline }
    }
    val shown = VoiceKey.onlyToRemove(offer, keys)
    if (shown.isEmpty() && !unreachable) return
    Text(stringResource(title), style = MaterialTheme.typography.titleSmall,
        modifier = Modifier.testTag("mexerica-voice-saved-keys"))
    Text(stringResource(off), style = MaterialTheme.typography.bodySmall)
    if (unreachable) {
        Text(stringResource(R.string.mexerica_voice_keys_failed), color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
        TextButton(onClick = { attempt++ }) { Text(stringResource(R.string.try_again)) }
    }
    shown.forEach { saved ->
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Column(Modifier.weight(1f)) {
                Text(VoiceKey.NAMES[saved.provider] ?: saved.provider, style = MaterialTheme.typography.bodyLarge)
                Text(
                    stringResource(if (saved.working) R.string.mexerica_voice_key_ending else R.string.mexerica_voice_key_broken, saved.last4),
                    style = MaterialTheme.typography.bodySmall,
                )
            }
            TextButton(enabled = !busy, onClick = {
                busy = true
                failed = false
                scope.launch {
                    failed = runCatching { api.removeKey(saved.provider) }.isFailure
                    keys = runCatching { api.keys() }.getOrNull() ?: keys.filter { failed || it.provider != saved.provider }
                    busy = false
                }
            }) { Text(stringResource(R.string.mexerica_voice_key_remove)) }
        }
    }
    if (failed) Text(stringResource(unreachableText), color = MaterialTheme.colorScheme.error)
}

@Composable
internal fun VoiceKeys(
    api: VoiceApi,
    providers: List<String>,
    title: Int = R.string.mexerica_voice_keys_title,
    help: Int = R.string.mexerica_voice_keys_help,
    unreachableText: Int = R.string.mexerica_voice_key_unreachable,
    onChanged: suspend () -> Unit,
) {
    val scope = rememberCoroutineScope()
    var keys by remember(api) { mutableStateOf<List<VoiceKey>?>(null) }
    var failed by remember(api) { mutableStateOf(false) }
    var attempt by remember(api) { mutableStateOf(0) }
    val drafts = remember(api) { mutableStateMapOf<String, String>() }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    // The outcome of the last test of each key, shown under it, and the key being tested.
    val tested = remember(api) { mutableStateMapOf<String, Pair<Boolean, Int>>() }
    var testing by remember { mutableStateOf<String?>(null) }
    val refusals = mapOf(
        "key_invalid" to stringResource(R.string.mexerica_voice_key_invalid),
        "key_malformed" to stringResource(R.string.mexerica_voice_key_malformed),
        "key_checks_limited" to stringResource(R.string.mexerica_voice_key_limited),
        "provider_limited" to stringResource(R.string.mexerica_voice_provider_limited),
    )
    val unreachable = stringResource(unreachableText)
    LaunchedEffect(api, attempt) {
        failed = false
        val fresh = runCatching { api.keys() }.getOrNull()
        if (fresh != null) keys = fresh
        failed = fresh == null
    }
    /** The confirmed answer shows at once, even if reading the list again fails. */
    fun run(provider: String, action: suspend () -> VoiceKey?) {
        if (busy) return
        busy = true
        error = null
        tested.remove(provider)
        scope.launch {
            runCatching { action() }
                .onSuccess { confirmed -> keys = keys?.let { list -> list.filter { it.provider != provider } + listOfNotNull(confirmed) } }
                .onFailure { error = refusals[(it as? VoiceApi.Refused)?.reason] ?: unreachable }
            val fresh = runCatching { api.keys() }.getOrNull()
            if (fresh != null) keys = fresh
            failed = fresh == null
            onChanged()
            busy = false
        }
    }
    /** "Testing…" while the provider is asked, then whether the key works or why it could not be told. */
    fun test(provider: String) {
        if (busy) return
        busy = true
        testing = provider
        error = null
        tested.remove(provider)
        scope.launch {
            val result = runCatching { api.testKey(provider) }
            (result.exceptionOrNull() as? CancellationException)?.let { throw it }
            result.onSuccess { confirmed -> keys = keys?.let { list -> list.filter { it.provider != provider } + confirmed } }
            tested[provider] = VoiceKeyTest.outcome(result, unreachableText)
            val fresh = runCatching { api.keys() }.getOrNull()
            if (fresh != null) keys = fresh
            failed = fresh == null
            onChanged()
            busy = false
            testing = null
        }
    }
    val uri = LocalUriHandler.current
    Text(stringResource(title), style = MaterialTheme.typography.titleSmall)
    Text(stringResource(help), style = MaterialTheme.typography.bodySmall)
    val loaded = keys
    if (failed) {
        Text(stringResource(R.string.mexerica_voice_keys_failed), color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
        TextButton(onClick = { attempt++ }) { Text(stringResource(R.string.try_again)) }
    } else if (loaded == null) Text(stringResource(R.string.mexerica_voice_keys_loading), style = MaterialTheme.typography.bodySmall)
    if (loaded != null) providers.forEach { provider ->
        val saved = loaded.firstOrNull { it.provider == provider }
        val name = VoiceKey.NAMES[provider] ?: provider
        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(name, style = MaterialTheme.typography.bodyLarge)
            Text(
                when {
                    saved == null -> stringResource(R.string.mexerica_voice_key_none)
                    saved.working -> stringResource(R.string.mexerica_voice_key_ending, saved.last4)
                    else -> stringResource(R.string.mexerica_voice_key_broken, saved.last4)
                },
                color = if (saved?.working == false) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant,
                style = MaterialTheme.typography.bodySmall,
            )
            if (saved != null) tested[provider]?.let { (works, text) ->
                Text(
                    stringResource(text),
                    color = if (works) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.error,
                    style = MaterialTheme.typography.bodySmall,
                    modifier = Modifier.testTag("mexerica-voice-key-tested-$provider"),
                )
            }
            OutlinedTextField(
                value = drafts[provider].orEmpty(),
                onValueChange = { drafts[provider] = it },
                label = { Text(stringResource(if (saved == null) R.string.mexerica_voice_key_paste else R.string.mexerica_voice_key_replace)) },
                singleLine = true,
                visualTransformation = PasswordVisualTransformation(),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, autoCorrectEnabled = false),
                modifier = Modifier.fillMaxWidth().testTag("mexerica-voice-key-$provider"),
            )
            Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                TextButton(enabled = !busy && drafts[provider].orEmpty().isNotBlank(), onClick = {
                    val key = drafts.remove(provider).orEmpty().trim()
                    run(provider) { api.saveKey(provider, key) }
                }) { Text(stringResource(R.string.mexerica_voice_key_save)) }
                if (saved != null) {
                    TextButton(enabled = !busy, onClick = { test(provider) }) {
                        Text(stringResource(if (testing == provider) R.string.mexerica_voice_key_testing else R.string.mexerica_voice_key_test))
                    }
                    TextButton(enabled = !busy, onClick = { run(provider) { api.removeKey(provider); null } }) { Text(stringResource(R.string.mexerica_voice_key_remove)) }
                }
            }
            VoiceKey.KEY_PAGES[provider]?.let { page ->
                TextButton(onClick = { uri.openUri(page) }) { Text(stringResource(VoiceKeyTest.pageLabel(provider))) }
            }
        }
    }
    error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
}

/** Next to the dictation notice: a working voice key sends recordings to its provider instead. */
@Composable
fun DictationProviderNote() {
    val offer = VoiceOffer.capabilities ?: return
    if (offer.stt.isEmpty()) return
    Text(stringResource(R.string.mexerica_voice_stt_dictation_note), style = MaterialTheme.typography.bodySmall)
}
