package ai.nuphos.android.mexerica.voice

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.model.ChatRow
import ai.nuphos.android.model.PermissionMode
import ai.nuphos.android.session.ChatSession
import ai.nuphos.android.ui.LocalAuthSession
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/** Says a message came from a call, above it. Never the provider's name, nor whether it was proven. */
@Composable
fun VoiceMarkLabel(row: ChatRow.User, session: ChatSession) {
    val messages = session.shownMessages
    val mark = remember(row.id, row.messageId, messages) { VoiceMark.of(row.id, row.messageId, messages) } ?: return
    Text(stringResource(mark.label), style = MaterialTheme.typography.labelSmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.testTag("mexerica-voice-mark"))
}

/** The switch as the server answers now: whether it is in effect, and what suspends it. */
data class VoiceSwitchAnswer(val inEffect: Boolean, val suspension: VoiceSuspension?)

/**
 * Reads the switch; throws when it cannot be read or the answer does not say how it stands, so that is
 * never taken for "not suspended": no `bypass` that is a boolean, a `suspended` of another shape, or
 * one held by something this app does not know.
 */
internal suspend fun readVoiceSwitch(
    token: String,
    sessionId: String,
    read: suspend (String, String) -> String = { t, id -> AgentChatApi.send("GET", "agent/auto-mode/bypass", t, listOf("sessionId" to id)) },
): VoiceSwitchAnswer {
    val answer = JsonValue.parse(read(token, sessionId))
    val inEffect = answer?.get("bypass")?.boolValue ?: throw java.io.IOException("unexpected switch answer")
    val suspended = answer["suspended"]?.takeUnless { it.isNull }
    if (suspended != null && suspended["by"]?.stringValue != "voice") throw java.io.IOException("unexpected switch answer")
    return VoiceSwitchAnswer(inEffect, VoiceSuspension.parse(answer))
}

/** The switch's answer as the server gave it; null when it cannot be read, which shows nothing. */
internal suspend fun readVoiceSuspension(
    token: String,
    sessionId: String,
    read: suspend (String, String) -> String = { t, id -> AgentChatApi.send("GET", "agent/auto-mode/bypass", t, listOf("sessionId" to id)) },
): VoiceSuspension? = try {
    readVoiceSwitch(token, sessionId, read).suspension
} catch (e: CancellationException) { throw e } catch (e: Exception) { null }

/**
 * Beside the Full Access switch: why it has no effect now. Read again when a turn starts or ends and
 * when the switch moves, since only the server knows. Nothing shows unless the server says so. It
 * shows to whoever can read the conversation, with or without a selector to act on.
 */
/** A conversation the server has, even one still empty; one made here and never sent has no switch there. */
internal fun voiceSuspensionReadable(session: ChatSession, token: String?) = token != null && session.readAllowed && session.mexericaServerKnown

@Composable
fun VoiceSuspensionNotice(session: ChatSession) {
    val token = LocalAuthSession.current.token
    val readable = voiceSuspensionReadable(session, token)
    val busy = session.isStreaming || session.runtimeTurnActive
    LaunchedEffect(session.sessionId, token, readable, busy, session.permissionMode) {
        if (token != null && readable) VoiceSwitch.refresh(session.sessionId, token) else VoiceSwitch.note(session.sessionId, null)
    }
    val shown = VoiceSwitch.suspension(session.sessionId) ?: return
    Text(stringResource(shown.notice), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.outline,
        modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp).testTag("mexerica-voice-suspended"))
}

/** What the selector calls with a pick: [VoiceSwitch.choose] with this screen's sign-in. */
@Composable
fun voiceSwitchChoice(session: ChatSession): (PermissionMode) -> Unit {
    val token = LocalAuthSession.current.token
    val scope = rememberCoroutineScope()
    return { mode -> scope.launch { VoiceSwitch.choose(session, mode, token) } }
}
