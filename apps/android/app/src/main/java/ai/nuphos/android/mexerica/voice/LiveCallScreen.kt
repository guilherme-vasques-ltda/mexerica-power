package ai.nuphos.android.mexerica.voice

import ai.nuphos.android.R
import ai.nuphos.android.session.ChatSession
import ai.nuphos.android.ui.LocalAuthSession
import android.Manifest
import android.content.pm.PackageManager
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CallEnd
import androidx.compose.material.icons.outlined.GraphicEq
import androidx.compose.material.icons.outlined.Mic
import androidx.compose.material.icons.outlined.MicOff
import androidx.compose.material.icons.outlined.Tune
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.FilledIconButton
import androidx.compose.material3.FilledTonalIconButton
import androidx.compose.material3.FilledTonalIconToggleButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.window.Popup
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import kotlinx.coroutines.launch

/**
 * The live voice button between the composer's microphone and send, shown whenever voice is on.
 * While a call cannot start yet it stays faded, and a tap says what is missing.
 */
@Composable
fun LiveCallButton(session: ChatSession) {
    val token = LocalAuthSession.current.token
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val ownBot = BotVoiceTarget.of(session)
    LaunchedEffect(token, ownBot?.teamId) { VoiceOffer.refresh(token, teamId = ownBot?.teamId ?: VoiceOffer.team) }
    var notice by remember { mutableStateOf<Int?>(null) }
    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) LiveCallRequest.sessionId = session.sessionId else notice = R.string.mexerica_live_error_microphone
    }
    val offer = VoiceOffer.capabilities
    if (token == null || offer == null) return
    val areas = offer.botVoiceAreas
    val target = BotVoiceTarget.of(session)?.takeIf { areas != null }
    LaunchedEffect(token, target) { if (target != null) BotVoiceViews.loadLive(token, areas!!, target) }
    val state = target?.let { BotVoiceViews.live[it] }
    val bot = (state as? BotVoiceViews.State.Known)?.value
    val keys = VoiceOffer.keys.takeIf { VoiceOffer.keysRead == VoiceOffer.KeysRead.Read }
    val blocker = LiveCallChoice.blocker(offer, keys)
    val botBlocker = if (target == null || blocker != null) null else when (BotCall.blocker(bot, LiveCallChoice.usable(offer, keys.orEmpty()))) {
        BotCall.Blocker.Unread -> R.string.mexerica_bot_voice_unknown
        BotCall.Blocker.Off -> R.string.mexerica_bot_live_off
        BotCall.Blocker.Key -> R.string.mexerica_live_voice_needs_key
        null -> null
    }
    FilledIconButton(
        onClick = {
            if (botBlocker != null) {
                notice = botBlocker
                if (state is BotVoiceViews.State.Failed) scope.launch { BotVoiceViews.loadLive(token, areas!!, target, force = true) }
            } else when (blocker) {
                LiveCallChoice.Blocker.Off -> notice = R.string.mexerica_live_voice_off
                LiveCallChoice.Blocker.Key -> notice = R.string.mexerica_live_voice_needs_key
                LiveCallChoice.Blocker.KeysUnread -> if (VoiceOffer.keysRead == VoiceOffer.KeysRead.Failed) {
                    notice = R.string.mexerica_voice_keys_failed
                    scope.launch { VoiceOffer.retryKeys(token) }
                } else notice = R.string.mexerica_voice_keys_loading
                null -> if (ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                    LiveCallRequest.sessionId = session.sessionId
                } else permission.launch(Manifest.permission.RECORD_AUDIO)
            }
        },
        colors = IconButtonDefaults.filledIconButtonColors(
            containerColor = MaterialTheme.colorScheme.primary.let { if (blocker == null && botBlocker == null) it else it.copy(alpha = 0.3f) },
            contentColor = MaterialTheme.colorScheme.onPrimary,
        ),
        modifier = Modifier.size(36.dp).testTag("mexerica-live-call"),
    ) {
        Icon(Icons.Outlined.GraphicEq, contentDescription = stringResource(
            if (blocker == null) R.string.mexerica_live_call else R.string.mexerica_live_voice_button))
    }
    notice?.let { text ->
        AlertDialog(
            onDismissRequest = { notice = null },
            text = { Text(stringResource(text)) },
            confirmButton = { TextButton(onClick = { notice = null }) { Text(stringResource(R.string.mexerica_live_close)) } },
        )
    }
}

/** Which conversation asked for a call; the composer's button sets it and the screen's host shows it. */
private object LiveCallRequest {
    var sessionId by mutableStateOf<String?>(null)
}

/** Holds the call at the conversation's level, so the composer changing layout never drops it. Leaving ends it. */
@Composable
fun LiveCallHost(session: ChatSession) {
    val auth = LocalAuthSession.current
    val token = auth.token
    val context = LocalContext.current
    val language = LocalConfiguration.current.locales[0].toLanguageTag()
    DisposableEffect(session.sessionId) { onDispose { if (LiveCallRequest.sessionId == session.sessionId) LiveCallRequest.sessionId = null } }
    if (LiveCallRequest.sessionId != session.sessionId) return
    val offer = VoiceOffer.capabilities?.relay
    val userId = auth.user?.id
    val usable = LiveCallChoice.usable(VoiceOffer.capabilities, VoiceOffer.keys)
    val account = LiveCallChoice.provider(LiveCallChoice.saved(context, userId, LiveCallChoice.providerKey()), usable)
    // The owner's own Bot calls as its live area says; while that is unknown, no call starts.
    val target = BotVoiceTarget.of(session)?.takeIf { VoiceOffer.capabilities?.botVoiceAreas != null }
    val bot = target?.let { (BotVoiceViews.live[it] as? BotVoiceViews.State.Known)?.value }
    val provider = if (target == null) account else bot?.let { BotCall.provider(it, usable, account) }
    if (token == null || offer == null || provider == null) { LiveCallRequest.sessionId = null; return }
    val api = remember(token) { VoiceApi(token) }
    var attempt by remember { mutableIntStateOf(0) }
    // A new sign-in, account or attempt is a new call: the old one closes with its screen.
    key(token, userId, attempt) {
        val call = remember { LiveCall(api, { frame -> LiveCallAudio(context, frame) }) }
        val voices = remember {
            LiveCallVoices(api, provider, target, bot, LiveCallChoice.saved(context, userId, LiveCallChoice.voiceKey(provider)),
                saveUsual = { LiveCallChoice.save(context, userId, LiveCallChoice.voiceKey(provider), it) },
                onSaved = { changed, view -> BotVoiceViews.remember(token, changed, view) })
        }
        var askBot by remember { mutableStateOf(false) }
        val start = {
            val base = RelayCallRequest(
                sessionId = session.sessionId, teamId = session.teamId, provider = provider, language = language,
                model = LiveCallChoice.saved(context, userId, LiveCallChoice.modelKey(provider)),
                voice = LiveCallChoice.saved(context, userId, LiveCallChoice.voiceKey(provider)),
                silenceSeconds = LiveCallChoice.silence(LiveCallChoice.saved(context, userId, LiveCallChoice.silenceKey()), offer),
            )
            call.start(bot?.let { BotCall.request(it, provider, base, offer.silenceChoices) } ?: base)
        }
        LaunchedEffect(call) {
            ReadAloud.stop()
            LiveCallChoice.refusal(provider, offer)?.let { call.refuse(it); return@LaunchedEffect }
            // A Gemini call asks once, after Google's terms, whether it may reach the Bot; then it starts.
            if (provider == LiveCallOptions.GOOGLE && GeminiBot.beforeCall(api, offer) == GeminiBot.Step.Ask) askBot = true else start()
        }
        val close = { call.hangUp(); LiveCallRequest.sessionId = null }
        if (call.problem == LiveCallProblem.GeminiTerms) GeminiTermsDialog(api, onAccepted = { attempt++ }, onDismiss = close)
        else LiveCallScreen(session, call, voices, close)
        if (askBot) GeminiBotDialog(api) { askBot = false; start() }
    }
}

@Composable
private fun LiveCallScreen(session: ChatSession, call: LiveCall, voices: LiveCallVoices, close: () -> Unit) {
    val scope = rememberCoroutineScope()
    var adjusting by remember { mutableStateOf(false) }
    DisposableEffect(call) { onDispose { call.hangUp() } }
    // Leaving the app ends the call: the microphone never stays open in the background.
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    DisposableEffect(lifecycle) {
        val observer = LifecycleEventObserver { _, event -> if (event == Lifecycle.Event.ON_STOP) close() }
        lifecycle.addObserver(observer)
        onDispose { lifecycle.removeObserver(observer) }
    }
    LaunchedEffect(call.phase, call.problem, call.endReason) {
        if (call.phase == LiveCall.Phase.Ended && call.problem == null && call.endReason == "hangup") close()
    }
    var expanded by remember { mutableStateOf(true) }
    // A card waits in the conversation: the call steps aside so the person can see it.
    LaunchedEffect(call.card) { if (call.card != null) { expanded = false; adjusting = false } }
    val status = status(call)
    if (!expanded) {
        Popup(alignment = Alignment.TopCenter) {
            Surface(shape = RoundedCornerShape(24.dp), tonalElevation = 6.dp, shadowElevation = 6.dp,
                modifier = Modifier.padding(top = 8.dp).widthIn(max = 420.dp).testTag("mexerica-live-call-bar")) {
                Row(Modifier.padding(horizontal = 12.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(status, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f, fill = false))
                    TextButton(onClick = { expanded = true }) { Text(stringResource(R.string.mexerica_live_show)) }
                    Controls(call, close, 48)
                }
            }
        }
        return
    }
    Dialog(onDismissRequest = { expanded = false }, properties = DialogProperties(usePlatformDefaultWidth = false, dismissOnClickOutside = false)) {
        Surface(Modifier.fillMaxSize().testTag("mexerica-live-call-screen"), color = MaterialTheme.colorScheme.surface) {
            Column(Modifier.fillMaxSize().padding(24.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
                ai.nuphos.android.ui.components.AgentAvatar(session.sessionId, session.agentRuntime, 96.dp)
                Spacer(Modifier.height(16.dp))
                Text(session.title, style = MaterialTheme.typography.headlineSmall, textAlign = TextAlign.Center)
                Spacer(Modifier.height(8.dp))
                Text(status, style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant,
                    textAlign = TextAlign.Center, modifier = Modifier.testTag("mexerica-live-call-status"))
                Spacer(Modifier.height(48.dp))
                if (call.phase == LiveCall.Phase.Ended) TextButton(onClick = close) { Text(stringResource(R.string.mexerica_live_close)) }
                else {
                    Controls(call, close, 64, onAdjust = { adjusting = true })
                    Spacer(Modifier.height(16.dp))
                    TextButton(onClick = { expanded = false }) { Text(stringResource(R.string.mexerica_live_show_chat)) }
                }
            }
        }
        if (adjusting && call.phase == LiveCall.Phase.Live) LiveCallVoicePanel(call, voices, scope) { adjusting = false }
    }
}

@Composable
private fun Controls(call: LiveCall, close: () -> Unit, size: Int, onAdjust: (() -> Unit)? = null) {
    if (call.phase == LiveCall.Phase.Ended) { TextButton(onClick = close) { Text(stringResource(R.string.mexerica_live_close)) }; return }
    Row(horizontalArrangement = Arrangement.spacedBy((size / 2).dp), verticalAlignment = Alignment.CenterVertically) {
        FilledTonalIconToggleButton(checked = call.muted, onCheckedChange = { call.toggleMute() }, modifier = Modifier.size(size.dp)) {
            Icon(if (call.muted) Icons.Outlined.MicOff else Icons.Outlined.Mic,
                contentDescription = stringResource(if (call.muted) R.string.mexerica_live_unmute else R.string.mexerica_live_mute))
        }
        if (onAdjust != null && call.phase == LiveCall.Phase.Live) {
            FilledTonalIconButton(onClick = onAdjust, modifier = Modifier.size(size.dp).testTag("mexerica-live-voice-and-pace")) {
                Icon(Icons.Outlined.Tune, contentDescription = stringResource(R.string.mexerica_live_voice_and_pace))
            }
        }
        FilledIconButton(
            onClick = close,
            modifier = Modifier.size(size.dp).testTag("mexerica-live-hang-up"),
            colors = IconButtonDefaults.filledIconButtonColors(containerColor = MaterialTheme.colorScheme.error, contentColor = MaterialTheme.colorScheme.onError),
        ) { Icon(Icons.Outlined.CallEnd, contentDescription = stringResource(R.string.mexerica_live_hang_up)) }
    }
}

@Composable
private fun status(call: LiveCall): String {
    call.problem?.let { return stringResource(problemText(it)) }
    call.warning?.takeIf { call.phase != LiveCall.Phase.Ended }?.let { return stringResource(endingText(it.reason), it.inSeconds) }
    return when {
        call.phase == LiveCall.Phase.Ended -> stringResource(endedText(call.endReason))
        call.phase == LiveCall.Phase.Connecting -> stringResource(R.string.mexerica_live_connecting)
        call.card != null -> stringResource(if (call.card?.canAllowByVoice == true) R.string.mexerica_live_card_voice else R.string.mexerica_live_card)
        call.speaking -> stringResource(R.string.mexerica_live_speaking)
        call.muted -> stringResource(R.string.mexerica_live_muted)
        else -> stringResource(R.string.mexerica_live_listening)
    }
}

/** The server's end codes, as the app says them; a code this app does not know reads as a plain end. */
internal fun endedText(reason: String?): Int = when (reason) {
    "silence" -> R.string.mexerica_live_ended_silence
    "goodbye" -> R.string.mexerica_live_ended_goodbye
    "limit" -> R.string.mexerica_live_ended_limit
    "dropped" -> R.string.mexerica_live_error_connection
    "provider" -> R.string.mexerica_live_ended_provider
    "key" -> R.string.mexerica_live_error_key_invalid
    "busy" -> R.string.mexerica_live_ended_busy
    "protocol" -> R.string.mexerica_live_error_update
    "server" -> R.string.mexerica_live_ended_server
    "consent" -> R.string.mexerica_live_ended_consent
    "connection" -> R.string.mexerica_live_ended_connection
    "lost" -> R.string.mexerica_live_ended_lost
    else -> R.string.mexerica_live_ended
}

internal fun endingText(reason: String): Int = when (reason) {
    "silence" -> R.string.mexerica_live_ending_silence
    "limit" -> R.string.mexerica_live_ending_limit
    "server" -> R.string.mexerica_live_ending_server
    "connection" -> R.string.mexerica_live_ending_connection
    else -> R.string.mexerica_live_ending
}
