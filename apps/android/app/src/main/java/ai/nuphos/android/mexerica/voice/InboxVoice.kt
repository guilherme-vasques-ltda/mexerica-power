package ai.nuphos.android.mexerica.voice

import ai.nuphos.android.R
import ai.nuphos.android.data.NuphosApi
import ai.nuphos.android.session.AiAccess
import ai.nuphos.android.session.BotQuestion
import ai.nuphos.android.ui.LocalAgentStore
import ai.nuphos.android.ui.LocalAuthSession
import ai.nuphos.android.voice.*
import android.Manifest
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.DialogProperties
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner

/** All fields in the question share one take. There is no answer callback here. */
internal class InboxVoice(val input: VoiceInput, val start: () -> Unit, val target: AnswerTarget) {
    val busy get() = input.active || input.canRetryAudio || input.pendingText != null
}

@Composable
internal fun rememberInboxVoice(question: BotQuestion, team: String?, allowed: () -> Boolean): InboxVoice? {
    if (team.isNullOrBlank() || !question.typed || !canDictateAnswer(question.request)) return null
    val store = LocalAgentStore.current
    val auth = LocalAuthSession.current
    val token = auth.token ?: return null
    val account = auth.user?.id ?: return null
    val generation = auth.generation
    val workspace = store.workspaceRevision
    val consent = AiAccess.revision
    val latestAllowed by rememberUpdatedState(allowed)
    val context = LocalContext.current
    val resources = LocalResources.current
    val scope = rememberCoroutineScope()
    val focus = LocalFocusManager.current
    val injected = LocalVoiceServices.current
    val services = remember(context, injected) { injected ?: deviceVoiceServices(context) }
    val target = remember(question.id, question.request, team, token, account, generation, workspace, consent) { AnswerTarget() }
    val input = remember(target, services) {
        fun current() = latestAllowed() && !LiveCallRequest.active && auth.token == token &&
            auth.generation == generation && auth.user?.id == account && store.selectedTeam?.id == team &&
            store.workspaceRevision == workspace && AiAccess.revision == consent && AiAccess.allows(token)
        val access = VoiceAccess(token, team, ::current) {
            if (current()) auth.signOut(NuphosApi.Failure.Unauthorized.message)
        }
        VoiceInput(services, scope, access, target::write)
    }
    var waiting by remember { mutableStateOf<VoiceInput?>(null) }
    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        waiting?.permissionResult(granted)
        waiting = null
    }
    fun start() {
        if (input.active || !input.available) return
        focus.clearFocus()
        try {
            input.awaitingPermission()
            if (services.microphonePermissionGranted()) input.permissionResult(true)
            else if (waiting == null) { waiting = input; permission.launch(Manifest.permission.RECORD_AUDIO) }
            else input.cancel()
        } catch (_: Exception) {
            input.cancel()
            input.error = resources.getString(R.string.composer_voice_start_failed)
        }
    }
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    DisposableEffect(input, lifecycle) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_STOP && input.active) input.cancel()
        }
        lifecycle.addObserver(observer)
        onDispose { lifecycle.removeObserver(observer); input.cancel(); target.clear() }
    }
    val available = input.available
    LaunchedEffect(input, available) { if (!available) { input.cancel(); input.discardText(); target.clear() } }
    BackHandler(enabled = input.active) { input.cancel() }
    input.error?.let { message ->
        AlertDialog(onDismissRequest = { input.dismissError(); input.discardText() },
            properties = DialogProperties(dismissOnClickOutside = !input.canRetryAudio),
            title = { Text(stringResource(if (input.reachedLimit) R.string.mexerica_voice_use_dictation else R.string.composer_voice_failed)) },
            text = { Text(message) },
            confirmButton = {
                if (input.canRetryAudio) TextButton(onClick = input::retryAudio) {
                    Text(stringResource(if (input.reachedLimit) R.string.shell_voice_transcribe_edit else R.string.try_again))
                } else TextButton(onClick = input::discardText) { Text(stringResource(R.string.composer_ok)) }
            },
            dismissButton = {
                if (input.canRetryAudio) TextButton(onClick = input::dismissError) { Text(stringResource(R.string.cancel)) }
            })
    }
    return if (available) InboxVoice(input, ::start, target) else null
}

@Composable
internal fun AnswerWithMic(voice: InboxVoice?, index: Int, append: (String) -> Unit, field: @Composable () -> Unit) {
    if (voice == null) { field(); return }
    DisposableEffect(voice.input, index) {
        onDispose {
            if (voice.target.index == index) {
                voice.input.cancel()
                voice.target.clear()
            }
        }
    }
    if (voice.input.active && voice.target.index == index) {
        VoiceRecordingBar(voice.input, taskComposer = true)
    } else {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.weight(1f)) { field() }
            Box(Modifier.size(48.dp), contentAlignment = Alignment.Center) {
                VoiceMic(enabled = !voice.busy, taskComposer = true) {
                    if (!voice.busy) {
                        voice.target.select(index, append)
                        voice.start()
                    }
                }
            }
        }
    }
}
