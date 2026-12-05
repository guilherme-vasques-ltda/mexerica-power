package ai.nuphos.android.mexerica.voice

import ai.nuphos.android.R
import ai.nuphos.android.model.ChatPart
import ai.nuphos.android.model.ComposerSubmission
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
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Call
import androidx.compose.material.icons.outlined.CallEnd
import androidx.compose.material.icons.outlined.Mic
import androidx.compose.material.icons.outlined.MicOff
import androidx.compose.material3.FilledIconButton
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
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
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
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner

/**
 * The phone button beside the composer's microphone: only where the server offers live calls and
 * the person has a working key for one of its providers.
 */
@Composable
fun LiveCallButton(session: ChatSession) {
    val auth = LocalAuthSession.current
    val token = auth.token
    val context = LocalContext.current
    LaunchedEffect(token) { VoiceOffer.refresh(token) }
    val usable = LiveCallChoice.usable(VoiceOffer.capabilities, VoiceOffer.keys)
    var micRefused by remember { mutableStateOf(false) }
    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        micRefused = !granted
        if (granted) LiveCallRequest.sessionId = session.sessionId
    }
    if (token == null || usable.isEmpty()) return
    IconButton(
        onClick = {
            if (ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) LiveCallRequest.sessionId = session.sessionId
            else permission.launch(Manifest.permission.RECORD_AUDIO)
        },
        modifier = Modifier.size(36.dp).testTag("mexerica-live-call"),
    ) { Icon(Icons.Outlined.Call, contentDescription = stringResource(R.string.mexerica_live_call)) }
    if (micRefused) LiveCallNotice(stringResource(R.string.mexerica_live_error_microphone)) { micRefused = false }
}

/** Which conversation asked for a call; the composer's button sets it and the screen's host shows it. */
private object LiveCallRequest {
    var sessionId by mutableStateOf<String?>(null)
}

/**
 * Holds the call screen at the conversation's level, so the composer changing its layout never
 * drops a call. Leaving the conversation ends it.
 */
@Composable
fun LiveCallHost(session: ChatSession) {
    val auth = LocalAuthSession.current
    val token = auth.token
    val context = LocalContext.current
    DisposableEffect(session.sessionId) { onDispose { if (LiveCallRequest.sessionId == session.sessionId) LiveCallRequest.sessionId = null } }
    if (LiveCallRequest.sessionId != session.sessionId) return
    val usable = LiveCallChoice.usable(VoiceOffer.capabilities, VoiceOffer.keys)
    val userId = auth.user?.id
    val provider = LiveCallChoice.provider(LiveCallChoice.saved(context, userId, LiveCallChoice.providerKey()), usable)
    if (token == null || provider == null) { LiveCallRequest.sessionId = null; return }
    // A new sign-in or account is a new call: the old one closes with its screen.
    androidx.compose.runtime.key(token, userId) {
        LiveCallScreen(
            session = session,
            api = remember { VoiceApi(token) },
            provider = provider,
            model = LiveCallChoice.saved(context, userId, LiveCallChoice.modelKey(provider)),
            voice = LiveCallChoice.saved(context, userId, LiveCallChoice.voiceKey(provider)),
            onClose = { LiveCallRequest.sessionId = null },
        )
    }
}

@Composable
private fun LiveCallNotice(text: String, onDismiss: () -> Unit) {
    androidx.compose.material3.AlertDialog(
        onDismissRequest = onDismiss,
        text = { Text(text) },
        confirmButton = { TextButton(onClick = onDismiss) { Text(stringResource(R.string.mexerica_live_close)) } },
    )
}

/** The chat a call talks to, through the same paths as the conversation screen. */
private class SessionChat(private val session: ChatSession) : LiveCallChat {
    private val writable get() = session.loaded && session.loadError == null && !session.readOnly && !session.isArchived

    override fun send(text: String): String? = when {
        !writable -> "not_allowed"
        session.send(ComposerSubmission(text)) -> null
        else -> "not_sent"
    }

    override val working get() = session.isStreaming
    override val approvals get() = LiveCallApproval.waiting(session.messages)
    override val toolIds get() = session.messages.flatMap { it.parts }.filterIsInstance<ChatPart.Tool>().map { it.toolCallId }
    override fun recent(count: Int) = liveCallRecent(session.messages, count)
    override val latestReply get() = liveCallLatestReply(session.messages)

    override fun allowOnce(card: String): Boolean {
        if (!writable || !(if (session.isNative) session.canReply else session.canSubmit)) return false
        // Read again now: a card answered in the app meanwhile is never answered twice.
        if (LiveCallApproval.waiting(session.messages).none { it.card == card }) return false
        session.decide(card, ChatSession.ApprovalDecision.Once)
        return LiveCallApproval.waiting(session.messages).none { it.card == card }
    }
}

@Composable
private fun LiveCallScreen(session: ChatSession, api: VoiceApi, provider: String, model: String?, voice: String?, onClose: () -> Unit) {
    val context = LocalContext.current
    val language = LocalConfiguration.current.locales[0].toLanguageTag()
    val call = remember { LiveCall(context, SessionChat(session), api) }
    LaunchedEffect(call) {
        ReadAloud.stop()
        call.start(provider, model, voice, language)
    }
    DisposableEffect(call) { onDispose { call.end() } }
    // Leaving the app ends the call: the microphone never stays open in the background.
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    DisposableEffect(lifecycle) {
        val observer = LifecycleEventObserver { _, event -> if (event == Lifecycle.Event.ON_STOP) { call.end(); onClose() } }
        lifecycle.addObserver(observer)
        onDispose { lifecycle.removeObserver(observer) }
    }
    LaunchedEffect(call.phase, call.problem, call.ending) {
        if (call.phase == LiveCall.Phase.Ended && call.problem == null && call.ending == LiveCall.Ending.Hangup) onClose()
    }
    val hangUp = { call.end(); onClose() }
    Dialog(onDismissRequest = hangUp, properties = DialogProperties(usePlatformDefaultWidth = false, dismissOnClickOutside = false)) {
        Surface(Modifier.fillMaxSize().testTag("mexerica-live-call-screen"), color = MaterialTheme.colorScheme.surface) {
            Column(Modifier.fillMaxSize().padding(24.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
                ai.nuphos.android.ui.components.AgentAvatar(session.sessionId, session.agentRuntime, 96.dp)
                Spacer(Modifier.height(16.dp))
                Text(session.title, style = MaterialTheme.typography.headlineSmall, textAlign = TextAlign.Center)
                Spacer(Modifier.height(8.dp))
                Text(status(call, session), style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant,
                    textAlign = TextAlign.Center, modifier = Modifier.testTag("mexerica-live-call-status"))
                Spacer(Modifier.height(48.dp))
                if (call.phase == LiveCall.Phase.Ended) {
                    TextButton(onClick = onClose) { Text(stringResource(R.string.mexerica_live_close)) }
                } else Row(horizontalArrangement = Arrangement.spacedBy(32.dp), verticalAlignment = Alignment.CenterVertically) {
                    FilledTonalIconToggleButton(checked = call.muted, onCheckedChange = { call.toggleMute() }, modifier = Modifier.size(64.dp)) {
                        Icon(if (call.muted) Icons.Outlined.MicOff else Icons.Outlined.Mic,
                            contentDescription = stringResource(if (call.muted) R.string.mexerica_live_unmute else R.string.mexerica_live_mute))
                    }
                    FilledIconButton(
                        onClick = hangUp,
                        modifier = Modifier.size(64.dp).testTag("mexerica-live-hang-up"),
                        colors = IconButtonDefaults.filledIconButtonColors(containerColor = Color(0xFFD32F2F), contentColor = Color.White),
                    ) { Icon(Icons.Outlined.CallEnd, contentDescription = stringResource(R.string.mexerica_live_hang_up)) }
                }
            }
        }
    }
}

@Composable
private fun status(call: LiveCall, session: ChatSession): String {
    call.problem?.let { return stringResource(problemText(it)) }
    return when {
        call.phase == LiveCall.Phase.Ended -> stringResource(when (call.ending) {
            LiveCall.Ending.TimeLimit -> R.string.mexerica_live_ended_time
            LiveCall.Ending.Silence -> R.string.mexerica_live_ended_silence
            else -> R.string.mexerica_live_ended
        })
        call.phase == LiveCall.Phase.Connecting -> stringResource(R.string.mexerica_live_connecting)
        call.speaking -> stringResource(R.string.mexerica_live_speaking)
        LiveCallApproval.waiting(session.messages).isNotEmpty() -> stringResource(R.string.mexerica_live_waiting_approval)
        session.isStreaming -> stringResource(R.string.mexerica_live_bot_working)
        call.muted -> stringResource(R.string.mexerica_live_muted)
        else -> stringResource(R.string.mexerica_live_listening)
    }
}

internal fun problemText(problem: LiveCallProblem): Int = when (problem) {
    LiveCallProblem.KeyMissing -> R.string.mexerica_live_error_key_missing
    LiveCallProblem.KeyInvalid -> R.string.mexerica_live_error_key_invalid
    LiveCallProblem.ModelUnavailable -> R.string.mexerica_live_error_model
    LiveCallProblem.VoiceUnavailable -> R.string.mexerica_live_error_voice
    LiveCallProblem.CallsLimited -> R.string.mexerica_live_error_calls_limited
    LiveCallProblem.ProviderLimited -> R.string.mexerica_live_error_provider_limited
    LiveCallProblem.ProviderUnreachable -> R.string.mexerica_live_error_unreachable
    LiveCallProblem.NoRealtimeModel -> R.string.mexerica_live_error_no_model
    LiveCallProblem.NotAvailable -> R.string.mexerica_live_error_not_available
    LiveCallProblem.ConsentRequired -> R.string.mexerica_live_error_consent
    LiveCallProblem.Microphone -> R.string.mexerica_live_error_microphone
    LiveCallProblem.ConnectionLost -> R.string.mexerica_live_error_connection
    LiveCallProblem.Failed -> R.string.mexerica_live_error_failed
}
