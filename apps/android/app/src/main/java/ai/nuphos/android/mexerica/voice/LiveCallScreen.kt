package ai.nuphos.android.mexerica.voice

import ai.nuphos.android.R
import ai.nuphos.android.session.ChatSession
import ai.nuphos.android.ui.LocalAuthSession
import ai.nuphos.android.ui.theme.IosColor
import ai.nuphos.android.ui.theme.IosText
import android.Manifest
import android.content.pm.PackageManager
import android.os.SystemClock
import ai.nuphos.android.ui.onboarding.rememberReduceMotion
import android.text.format.DateUtils
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.GraphicEq
import androidx.compose.material.icons.outlined.Mic
import androidx.compose.material.icons.outlined.MicOff
import androidx.compose.material.icons.outlined.Tune
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.FilledIconButton
import androidx.compose.material3.Icon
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
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameMillis
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import kotlin.math.abs
import kotlin.math.sin
import kotlinx.coroutines.delay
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
    // During a call its strip has the controls.
    if (token == null || offer == null || LiveCallRequest.active) return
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

/** Which conversation asked for a call; the composer's button sets it and the chat's host shows it. */
internal object LiveCallRequest {
    var sessionId by mutableStateOf<String?>(null)

    /** A call holds the microphone and the speaker, so nothing else records or plays. */
    val active: Boolean get() = sessionId != null
}

/** The call's place in the chat, under its header, so the composer changing layout never drops it. Leaving ends it. */
@Composable
fun LiveCallHost(session: ChatSession) {
    val auth = LocalAuthSession.current
    val token = auth.token
    val context = LocalContext.current
    val language = LocalConfiguration.current.locales[0].toLanguageTag()
    DisposableEffect(session.sessionId) { onDispose { if (LiveCallRequest.sessionId == session.sessionId) LiveCallRequest.sessionId = null } }
    // A call asked for as the app leaves ends before its strip exists. Google's terms open outside the app, so they stay.
    var readingTerms by remember(session.sessionId) { mutableStateOf(false) }
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    DisposableEffect(lifecycle, session.sessionId) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_STOP && !readingTerms && LiveCallRequest.sessionId == session.sessionId) LiveCallRequest.sessionId = null
        }
        lifecycle.addObserver(observer)
        onDispose { lifecycle.removeObserver(observer) }
    }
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
        if (call.problem == LiveCallProblem.GeminiTerms) {
            DisposableEffect(Unit) { readingTerms = true; onDispose { readingTerms = false } }
            GeminiTermsDialog(api, onAccepted = { attempt++ }, onDismiss = close)
        } else LiveCallStrip(session.title, call, voices, close)
        if (askBot) GeminiBotDialog(api) { askBot = false; start() }
    }
}

/**
 * The call in the chat, under its header: who speaks, for how long, and the controls. The composer stays free to
 * write while it goes on. A failure stays until it is closed.
 */
@Composable
internal fun LiveCallStrip(title: String, call: LiveCall, voices: LiveCallVoices, close: () -> Unit) {
    val scope = rememberCoroutineScope()
    var adjusting by remember(call) { mutableStateOf(false) }
    // A card waits in the conversation: the panel closes so the person can see it.
    LaunchedEffect(call.card) { if (call.card != null) adjusting = false }
    DisposableEffect(call) { onDispose { call.hangUp() } }
    // Leaving the app ends the call: the microphone never stays open in the background.
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    DisposableEffect(lifecycle) {
        val observer = LifecycleEventObserver { _, event -> if (event == Lifecycle.Event.ON_STOP) close() }
        lifecycle.addObserver(observer)
        onDispose { lifecycle.removeObserver(observer) }
    }
    val view = LocalView.current
    val ended = call.phase == LiveCall.Phase.Ended
    DisposableEffect(view, ended) {
        if (ended) return@DisposableEffect onDispose {}
        val before = view.keepScreenOn
        view.keepScreenOn = true
        onDispose { view.keepScreenOn = before }
    }
    LaunchedEffect(call.phase, call.problem, call.endReason) {
        if (call.phase == LiveCall.Phase.Ended && call.problem == null && call.endReason == "hangup") close()
    }
    var seconds by remember(call) { mutableIntStateOf(0) }
    LaunchedEffect(call, call.phase) {
        if (call.phase != LiveCall.Phase.Live) return@LaunchedEffect
        val since = SystemClock.elapsedRealtime()
        while (true) {
            seconds = ((SystemClock.elapsedRealtime() - since) / 1000).toInt()
            delay(1000)
        }
    }
    LiveCallStripBody(
        status = status(title, call),
        failed = call.problem != null,
        ended = call.phase == LiveCall.Phase.Ended,
        moving = call.phase == LiveCall.Phase.Live && (call.speaking || !call.muted),
        muted = call.muted,
        seconds = seconds.takeIf { call.phase == LiveCall.Phase.Live },
        note = when {
            call.phase == LiveCall.Phase.Ended -> null
            call.warning != null -> call.warning?.let { stringResource(endingText(it.reason), it.inSeconds) }
            call.card != null -> stringResource(if (call.card?.canAllowByVoice == true) R.string.mexerica_live_card_voice else R.string.mexerica_live_card)
            else -> null
        },
        onMute = call::toggleMute,
        onClose = close,
        onAdjust = if (call.phase == LiveCall.Phase.Live) ({ adjusting = true }) else null,
    )
    if (adjusting && call.phase == LiveCall.Phase.Live) LiveCallVoicePanel(call, voices, scope) { adjusting = false }
}

@Composable
internal fun LiveCallStripBody(
    status: String,
    failed: Boolean,
    ended: Boolean,
    moving: Boolean,
    muted: Boolean,
    seconds: Int?,
    note: String?,
    onMute: () -> Unit,
    onClose: () -> Unit,
    onAdjust: (() -> Unit)? = null,
) {
    val colors = MaterialTheme.colorScheme
    Surface(
        Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 6.dp).testTag("mexerica-live-call-strip"),
        shape = RoundedCornerShape(16.dp), color = colors.surface, border = BorderStroke(1.dp, colors.outlineVariant),
    ) {
        BoxWithConstraints(Modifier.padding(horizontal = 14.dp, vertical = 10.dp)) {
            // With large text or on a narrow phone, who speaks would break letter by letter beside the buttons.
            val apart = maxWidth / LocalDensity.current.fontScale < CONTROLS_BESIDE
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
                    LiveCallWave(moving)
                    Column(Modifier.weight(1f)) {
                        Text(status, style = IosText.subheadline, fontWeight = FontWeight.SemiBold,
                            color = if (failed) IosColor.attention else colors.onSurface,
                            modifier = Modifier.testTag("mexerica-live-call-status").semantics { liveRegion = LiveRegionMode.Polite })
                        if (!ended) Text(
                            listOfNotNull(stringResource(R.string.mexerica_live_voice_button), seconds?.let { DateUtils.formatElapsedTime(it.toLong()) }).joinToString(" "),
                            style = IosText.footnote.copy(fontFeatureSettings = "tnum"), color = colors.onSurfaceVariant)
                    }
                    if (ended) TextButton(onClick = onClose) { Text(stringResource(R.string.mexerica_live_close)) }
                    else if (!apart) MuteAndHangUp(muted, onMute, onClose)
                }
                if (apart && !ended) Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
                    MuteAndHangUp(muted, onMute, onClose)
                }
                onAdjust?.let {
                    TextButton(onClick = it, modifier = Modifier.heightIn(min = 48.dp).testTag("mexerica-live-voice-and-pace"),
                        contentPadding = PaddingValues(horizontal = 0.dp)) {
                        Icon(Icons.Outlined.Tune, contentDescription = null, modifier = Modifier.padding(end = 8.dp).size(20.dp))
                        Text(stringResource(R.string.mexerica_live_voice_and_pace), style = IosText.subheadline)
                    }
                }
                note?.let { Text(it, style = IosText.footnote, color = IosColor.attention) }
            }
        }
    }
}

/** The strip's width, at the regular text size, from which who speaks and the buttons share a line. */
private val CONTROLS_BESIDE = 240.dp

@Composable
private fun MuteAndHangUp(muted: Boolean, onMute: () -> Unit, onHangUp: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    FilledIconButton(
        onClick = onMute, modifier = Modifier.size(48.dp).testTag("mexerica-live-mute"),
        colors = IconButtonDefaults.filledIconButtonColors(
            containerColor = if (muted) colors.onSurface else colors.surfaceVariant,
            contentColor = if (muted) colors.surface else colors.onSurface),
    ) {
        Icon(if (muted) Icons.Outlined.MicOff else Icons.Outlined.Mic,
            stringResource(if (muted) R.string.mexerica_live_unmute else R.string.mexerica_live_mute))
    }
    val hangUp = stringResource(R.string.mexerica_live_hang_up)
    Button(
        onClick = onHangUp,
        modifier = Modifier.heightIn(min = 48.dp).testTag("mexerica-live-hang-up").semantics { contentDescription = hangUp },
        colors = ButtonDefaults.buttonColors(containerColor = colors.error, contentColor = colors.onError),
        contentPadding = PaddingValues(horizontal = 16.dp),
    ) { Text(stringResource(R.string.mexerica_look_end), style = IosText.subheadline, fontWeight = FontWeight.SemiBold) }
}

private val WAVE_REST = floatArrayOf(0.35f, 0.7f, 1f, 0.55f, 0.8f)

/** Bars that move while someone may be heard; still when the phone turns animations off. */
@Composable
private fun LiveCallWave(moving: Boolean) {
    val still = rememberReduceMotion()
    var time by remember { mutableFloatStateOf(0f) }
    LaunchedEffect(moving, still) {
        if (moving && !still) while (true) withFrameMillis { time = (it % 100_000L) / 1000f }
    }
    val color = if (moving) IosColor.link else MaterialTheme.colorScheme.onSurfaceVariant
    Canvas(Modifier.size(27.dp, 22.dp)) {
        val bar = 3.dp.toPx()
        WAVE_REST.forEachIndexed { index, rest ->
            val level = when {
                !moving -> 0.2f
                still || time == 0f -> rest
                else -> 0.3f + 0.7f * abs(sin(time * 4 + index * 1.1f))
            }
            val height = size.height * level
            drawRoundRect(color, Offset(index * bar * 2, (size.height - height) / 2), Size(bar, height), CornerRadius(bar / 2))
        }
    }
}

@Composable
private fun status(title: String, call: LiveCall): String {
    call.problem?.let { return stringResource(problemText(it)) }
    val label = when {
        call.phase == LiveCall.Phase.Ended -> stringResource(endedText(call.endReason))
        call.phase == LiveCall.Phase.Connecting -> stringResource(R.string.mexerica_live_connecting)
        call.speaking -> stringResource(R.string.mexerica_look_speaking, title)
        call.muted -> stringResource(R.string.mexerica_look_muted)
        else -> stringResource(R.string.mexerica_look_listening)
    }
    val destination = call.destination.takeIf { call.phase == LiveCall.Phase.Live }
    return if (destination == null) label else "$destination · $label"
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
