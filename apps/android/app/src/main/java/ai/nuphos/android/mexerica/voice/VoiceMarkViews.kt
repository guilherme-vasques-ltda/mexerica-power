package ai.nuphos.android.mexerica.voice

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.model.ChatRow
import ai.nuphos.android.session.ChatSession
import ai.nuphos.android.ui.LocalAuthSession
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException

/** Says a message came from a call, above it. Never the provider's name, nor whether it was proven. */
@Composable
fun VoiceMarkLabel(row: ChatRow.User, session: ChatSession) {
    val messages = session.messages
    val mark = remember(row.id, row.messageId, messages) { VoiceMark.of(row.id, row.messageId, messages) } ?: return
    Text(stringResource(mark.label), style = MaterialTheme.typography.labelSmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.testTag("mexerica-voice-mark"))
}

/** The switch's answer as the server gave it; null when it cannot be read, which shows nothing. */
internal suspend fun readVoiceSuspension(
    token: String,
    sessionId: String,
    read: suspend (String, String) -> String = { t, id -> AgentChatApi.send("GET", "agent/auto-mode/bypass", t, listOf("sessionId" to id)) },
): VoiceSuspension? = try {
    VoiceSuspension.parse(JsonValue.parse(read(token, sessionId)))
} catch (e: CancellationException) { throw e } catch (e: Exception) { null }

/**
 * Beside the Full Access switch: why it has no effect now. Read again when a turn starts or ends and
 * when the switch moves, since only the server knows. Nothing shows unless the server says so.
 */
@Composable
fun VoiceSuspensionNotice(session: ChatSession) {
    val token = LocalAuthSession.current.token
    var suspension by remember(session.sessionId) { mutableStateOf<VoiceSuspension?>(null) }
    val readable = token != null && session.readAllowed && !session.isNew && session.canManage
    val busy = session.isStreaming || session.runtimeTurnActive
    LaunchedEffect(session.sessionId, token, readable, busy, session.permissionMode) {
        suspension = if (token != null && readable) readVoiceSuspension(token, session.sessionId) else null
    }
    val shown = suspension ?: return
    Text(stringResource(shown.notice), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.outline,
        modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp).testTag("mexerica-voice-suspended"))
}
