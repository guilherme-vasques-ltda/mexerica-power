package ai.nuphos.android.mexerica.voice

import ai.nuphos.android.R
import ai.nuphos.android.mexerica.transcription.TranscriptionConnection
import ai.nuphos.android.mexerica.transcription.TranscriptionSettings
import ai.nuphos.android.ui.LocalAuthSession
import ai.nuphos.android.ui.theme.NuphosRadius
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.outlined.KeyboardArrowDown
import androidx.compose.material3.Button
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/**
 * Settings -> Voice: the voice offer, then transcription of received media, each only where the server offers it.
 * A server that announces the screen in blocks gets the blocks; any other keeps the earlier screen.
 */
@Composable
fun MexericaVoiceSettings() {
    val token = LocalAuthSession.current.token
    val teamId = LocalOwnBots.current?.read()?.first
    var voice by remember(token, teamId) { mutableStateOf<VoiceCapabilities?>(null) }
    LaunchedEffect(token, teamId) {
        voice = token?.let { runCatching { VoiceApi(it).capabilities(teamId) }.getOrNull() }
        VoiceOffer.refresh(token, force = true, teamId = teamId ?: VoiceOffer.team)
    }
    val offer = voice
    if (offer?.settingsV2 == true) VoiceBlocks(offer) else {
        VoiceSection(offer)
        TranscriptionSettings()
    }
}

@Composable
private fun VoiceSection(offer: VoiceCapabilities?) {
    val token = LocalAuthSession.current.token
    val api = remember(token) { token?.let(::VoiceApi) }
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
private fun ReadAloudPicker(offer: VoiceCapabilities, userId: String?, api: VoiceApi?, titled: Boolean = true) {
    val context = LocalContext.current
    val token = LocalAuthSession.current.token
    val scope = rememberCoroutineScope()
    var chosen by remember(userId) { mutableStateOf(ReadAloud.chosen(context, userId)) }
    val usable = offer.tts.filter { provider -> VoiceOffer.keys.any { it.provider == provider && it.working } }
    val options = listOf(ReadAloudText.DEVICE) + usable
    if (titled) Text(stringResource(R.string.mexerica_voice_read_aloud), style = MaterialTheme.typography.titleSmall)
    Column(Modifier.selectableGroup()) {
        options.forEach { option ->
            Row(
                Modifier.fillMaxWidth().selectable(
                    selected = (chosen.takeIf { it in options } ?: ReadAloudText.DEVICE) == option,
                    role = Role.RadioButton,
                    onClick = {
                        chosen = option; ReadAloud.choose(context, userId, option)
                        // Another main provider ends the reserve authorized for the previous one.
                        if (token != null && offer.reserve?.readAloud != null) scope.launch {
                            VoiceReserves.primaryChanged(VoiceReserves.read(token), option.takeUnless { it == ReadAloudText.DEVICE })
                        }
                    },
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
    if (api != null && shown != ReadAloudText.DEVICE) key(shown) { AccountReadReserve(offer, shown, api) }
}

/**
 * Who turns dictation into text: the server's dictation, this phone where it recognizes speech
 * offline, or a provider the person has a working key for.
 */
@Composable
private fun VoiceToTextPicker(offer: VoiceCapabilities?, account: String?, titled: Boolean = true) {
    val context = LocalContext.current
    val token = LocalAuthSession.current.token
    val scope = rememberCoroutineScope()
    var chosen by remember(account) { mutableStateOf(VoiceToText.chosen(context, account)) }
    val usable = offer?.stt.orEmpty().filter { provider -> VoiceOffer.keys.any { it.provider == provider && it.working } }
    val lost = VoiceToText.lost(chosen, offer, VoiceOffer.keys)
    val device = remember { OnDeviceSpeech.available(context) }
    // A lost pick stays shown as picked, so standard dictation is only marked when it is used.
    val options = VoiceToText.options(chosen, device, usable, lost)
    val selected = (if (lost || chosen == VoiceToText.DEVICE) chosen else VoiceToText.provider(chosen, offer, VoiceOffer.keys))
        ?: VoiceToText.SERVER
    if (titled) Text(stringResource(R.string.mexerica_voice_stt_title), style = MaterialTheme.typography.titleSmall)
    Column(Modifier.selectableGroup()) {
        options.forEach { option ->
            Row(
                Modifier.fillMaxWidth().selectable(
                    selected = selected == option,
                    role = Role.RadioButton,
                    onClick = {
                        chosen = option; VoiceToText.choose(context, account, option)
                        if (token != null && offer?.reserve?.dictation != null) scope.launch {
                            VoiceReserves.primaryChanged(VoiceReserves.dictation(token), option.takeUnless { it == VoiceToText.SERVER || it == VoiceToText.DEVICE })
                        }
                    },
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
    if (offer != null && !lost && selected != VoiceToText.SERVER && selected != VoiceToText.DEVICE) key(selected) { AccountDictationReserve(offer, selected) }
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
    title: Int? = R.string.mexerica_voice_keys_title,
    help: Int? = R.string.mexerica_voice_keys_help,
    unreachableText: Int = R.string.mexerica_voice_key_unreachable,
    /** On the Voice screen in blocks: which blocks each provider's key serves, by provider. */
    uses: Map<String, List<VoiceUse>>? = null,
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
    title?.let { Text(stringResource(it), style = MaterialTheme.typography.titleSmall) }
    help?.let { Text(stringResource(it), style = MaterialTheme.typography.bodySmall) }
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
            uses?.let { VoiceUsesLine(it[provider].orEmpty(), Modifier.testTag("mexerica-voice-key-uses-$provider")) }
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

/**
 * Settings -> Voice as the Bots' voice is set: one "Add connection" list on top for every provider's account, then
 * three tabs (reading and dictation, live conversation, transcription and translation). Each tab sets the person's
 * Bots, All or one at a time, where the server announces it, and keeps the account's own choices below with costs
 * and alerts in sight; only details sit in the collapsed parts.
 */
@Composable
private fun VoiceBlocks(offer: VoiceCapabilities) {
    val token = LocalAuthSession.current.token
    val userId = LocalAuthSession.current.user?.id
    val api = remember(token) { token?.let(::VoiceApi) }
    val account = VoiceToText.accountFor(userId, token)
    val keys = VoiceOffer.keys
    val refresh: suspend () -> Unit = { VoiceOffer.refresh(token, force = true) }
    fun broken(providers: List<String>) = keys.any { !it.working && it.provider in providers }
    Text(stringResource(R.string.mexerica_voice_title), style = MaterialTheme.typography.titleSmall,
        modifier = Modifier.testTag("mexerica-voice-settings"))
    Text(stringResource(R.string.mexerica_voice_privacy), style = MaterialTheme.typography.bodySmall)
    if (offer.insecureServer) Text(stringResource(R.string.mexerica_voice_insecure_server), style = MaterialTheme.typography.bodySmall)

    val used = offer.keys.filter { offer.uses(it).isNotEmpty() }
    if (api != null && used.isNotEmpty()) VoiceConnections(api, used, offer, keys, attention = broken(used), refresh = refresh)

    var tab by rememberSaveable { mutableStateOf(VoiceTab.Speech) }
    VoiceTabs(tab) { tab = it }
    when (tab) {
        VoiceTab.Speech -> {
            if (api != null) BotVoicePart(tab, offer, api)
            VoiceArea(R.string.mexerica_voice_area_speech_title, null, "speech") {
                VoiceFunction(R.string.mexerica_voice_block_dictation_title, R.string.mexerica_voice_block_dictation_help, "dictation") {
                    VoiceToTextPicker(offer, account, titled = false)
                    VoiceOptionLines(R.string.mexerica_voice_stt_server to R.string.mexerica_voice_tag_included, offer.stt, keys)
                }
                VoiceFunction(R.string.mexerica_voice_block_read_title, R.string.mexerica_voice_block_read_help, "read") {
                    ReadAloudPicker(offer, userId, api, titled = false)
                    VoiceOptionLines(R.string.mexerica_voice_phone_voice to R.string.mexerica_voice_tag_free, offer.tts, keys)
                }
            }
        }
        VoiceTab.Live -> {
            val relay = offer.relay
            if (api != null && relay != null) BotVoicePart(tab, offer, api)
            VoiceArea(R.string.mexerica_voice_block_live_title, R.string.mexerica_voice_block_live_help, "live",
                tag = R.string.mexerica_voice_tag_costs_more to MaterialTheme.colorScheme.tertiary) {
                if (relay == null) {
                    Text(stringResource(R.string.mexerica_voice_block_live_unavailable), style = MaterialTheme.typography.bodySmall,
                        modifier = Modifier.testTag("mexerica-voice-live-unavailable"))
                } else {
                    VoiceOptionLines(null, relay.providers, keys)
                    if (api != null) LiveCallSettings(api, offer, userId, titled = false) { choices ->
                        VoiceDetails(R.string.mexerica_voice_advanced_settings, "live") {
                            choices()
                            Text(stringResource(R.string.mexerica_voice_limits, maxOf(1, offer.maxCallSeconds / 60), offer.silenceSeconds),
                                style = MaterialTheme.typography.bodySmall)
                        }
                    }
                    Text(stringResource(R.string.mexerica_voice_call_answers), style = MaterialTheme.typography.bodySmall)
                }
            }
        }
        VoiceTab.Files -> {
            if (api != null) BotVoicePart(tab, offer, api)
            TranscriptionSettings(block = true)
        }
    }

    val elsewhere = offer.keys.filter { offer.uses(it).isEmpty() }
    VoiceDetails(R.string.mexerica_voice_advanced, "advanced", open = broken(elsewhere)) {
        Text(stringResource(R.string.mexerica_voice_block_tools_title), style = MaterialTheme.typography.titleSmall)
        Text(stringResource(R.string.mexerica_voice_block_tools_help), style = MaterialTheme.typography.bodySmall)
        Text(stringResource(R.string.mexerica_voice_block_tools_empty), style = MaterialTheme.typography.bodySmall)
        if (api != null) {
            if (offer.keys.isEmpty()) SavedVoiceKeys(api, offer)
            else if (elsewhere.isNotEmpty()) {
                VoiceAccountsTitle()
                VoiceKeys(api, elsewhere, title = null, help = null, uses = elsewhere.associateWith(offer::uses), onChanged = refresh)
            }
        }
    }
}

/**
 * One list of connections for every tab: the providers connected, and "Add connection" opening each provider's
 * key with what it serves. A key that stopped working opens it by itself and keeps the alert in sight.
 */
@Composable
private fun VoiceConnections(api: VoiceApi, providers: List<String>, offer: VoiceCapabilities, keys: List<VoiceKey>, attention: Boolean, refresh: suspend () -> Unit) {
    var adding by rememberSaveable { mutableStateOf(attention) }
    LaunchedEffect(attention) { if (attention) adding = true }
    val state = stringResource(if (adding) R.string.chat_expanded else R.string.chat_collapsed)
    Surface(
        modifier = Modifier.padding(top = 12.dp).fillMaxWidth().testTag("mexerica-voice-connections"),
        shape = NuphosRadius.card,
        color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
    ) {
        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(stringResource(R.string.mexerica_voice_accounts_title), style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
                Button(
                    onClick = { adding = !adding },
                    contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp),
                    modifier = Modifier.testTag("mexerica-voice-add").semantics { stateDescription = state },
                ) { Text(stringResource(R.string.mexerica_voice_add_connection), style = MaterialTheme.typography.labelLarge) }
            }
            VoiceOptionLines(null, providers, keys)
            if (adding) HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
            Column(Modifier.then(if (adding) Modifier.testTag("mexerica-voice-accounts") else Modifier), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                if (adding) VoiceKeys(api, providers, title = null, help = R.string.mexerica_voice_accounts_help,
                    uses = providers.associateWith(offer::uses), onChanged = refresh)
                TranscriptionConnection(adding) { adding = true }
            }
        }
    }
}

/** The connected accounts' title: one key per provider serves every area that provider does. */
@Composable
internal fun VoiceAccountsTitle() {
    Text(stringResource(R.string.mexerica_voice_accounts_title), style = MaterialTheme.typography.titleSmall,
        modifier = Modifier.padding(top = 12.dp).testTag("mexerica-voice-accounts"))
    Text(stringResource(R.string.mexerica_voice_accounts_help), style = MaterialTheme.typography.bodySmall)
}

/** An area of the Voice screen, a card like the Bots' AI: its title, an optional tag, what it does, then its functions. */
@Composable
internal fun VoiceArea(
    title: Int,
    help: Int?,
    name: String,
    tag: Pair<Int, Color>? = null,
    content: @Composable () -> Unit,
) {
    Surface(
        modifier = Modifier.padding(top = 12.dp).fillMaxWidth().testTag("mexerica-voice-block-$name"),
        shape = NuphosRadius.card,
        color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
    ) {
        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(stringResource(title), style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f, fill = false))
                tag?.let { (text, tone) -> VoiceTag(text, tone) }
            }
            help?.let { Text(stringResource(it), style = MaterialTheme.typography.bodySmall) }
            content()
        }
    }
}

/** One function of an area, with the selector that picks its main provider. */
@Composable
private fun VoiceFunction(title: Int, help: Int, name: String, content: @Composable () -> Unit) {
    Column(Modifier.testTag("mexerica-voice-function-$name"), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(stringResource(title), style = MaterialTheme.typography.titleSmall)
        Text(stringResource(help), style = MaterialTheme.typography.bodySmall)
        content()
    }
}

/** Details kept closed until the person opens them; [open] opens them when something inside needs attention. */
@Composable
internal fun VoiceDetails(title: Int, name: String, open: Boolean = false, content: @Composable () -> Unit) {
    var expanded by rememberSaveable(name) { mutableStateOf(open) }
    LaunchedEffect(open) { if (open) expanded = true }
    val state = stringResource(if (expanded) R.string.chat_expanded else R.string.chat_collapsed)
    Column(Modifier.padding(top = 8.dp).testTag("mexerica-voice-details-$name"), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = 48.dp)
                .clickable(role = Role.Button) { expanded = !expanded }
                .semantics { stateDescription = state }
                .testTag("mexerica-voice-details-toggle-$name"),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(
                if (expanded) Icons.Outlined.KeyboardArrowDown else Icons.AutoMirrored.Outlined.KeyboardArrowRight,
                contentDescription = null,
                modifier = Modifier.size(20.dp),
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Text(stringResource(title), style = MaterialTheme.typography.bodyLarge, modifier = Modifier.padding(start = 6.dp))
        }
        if (expanded) content()
    }
}

/** A short word on what an option costs or needs, never a number. */
@Composable
private fun VoiceTag(text: Int, tone: Color) {
    Text(
        stringResource(text),
        style = MaterialTheme.typography.labelSmall,
        color = tone,
        modifier = Modifier.background(tone.copy(alpha = 0.12f), RoundedCornerShape(4.dp)).padding(horizontal = 6.dp, vertical = 2.dp),
    )
}

/**
 * What a block can use, one line each: the default that needs nothing, then each provider with whether
 * the person's key pays for it or the account still needs connecting.
 */
@Composable
private fun VoiceOptionLines(standard: Pair<Int, Int>?, providers: List<String>, keys: List<VoiceKey>) {
    @Composable
    fun line(name: String, tag: Int, tone: Color) = Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text(name, style = MaterialTheme.typography.bodySmall, modifier = Modifier.weight(1f))
        VoiceTag(tag, tone)
    }
    standard?.let { (name, tag) -> line(stringResource(name), tag, MaterialTheme.colorScheme.primary) }
    providers.forEach { provider ->
        if (keys.any { it.provider == provider && it.working }) {
            line(VoiceKey.NAMES[provider] ?: provider, R.string.mexerica_voice_tag_paid, MaterialTheme.colorScheme.onSurfaceVariant)
        } else {
            line(VoiceKey.NAMES[provider] ?: provider, R.string.mexerica_voice_tag_needs_connecting, MaterialTheme.colorScheme.tertiary)
        }
    }
}

/** "Used for: Dictation, Bot voice", or that nothing on this server uses the key yet. */
@Composable
internal fun VoiceUsesLine(uses: List<VoiceUse>, modifier: Modifier = Modifier) {
    val names = uses.map { use ->
        stringResource(
            when (use) {
                VoiceUse.DICTATION -> R.string.mexerica_voice_use_dictation
                VoiceUse.BOT_VOICE -> R.string.mexerica_voice_use_bot_voice
                VoiceUse.LIVE_CONVERSATION -> R.string.mexerica_voice_block_live_title
                VoiceUse.TRANSCRIPTION -> R.string.mexerica_voice_block_transcription_title
            },
        )
    }
    Text(
        if (names.isEmpty()) stringResource(R.string.mexerica_voice_used_nowhere)
        else stringResource(R.string.mexerica_voice_used_for, names.joinToString(", ")),
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = modifier,
    )
}
