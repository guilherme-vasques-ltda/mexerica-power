package ai.nuphos.android.mexerica.voice

import ai.nuphos.android.R
import ai.nuphos.android.session.ChatSession
import ai.nuphos.android.ui.LocalAuthSession
import android.net.Uri
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import java.text.DateFormat
import java.time.Instant
import java.util.Date
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

@Serializable
private data class VoiceRequest(val id: String, val callId: String, val at: String, val preview: String, val state: String, val answer: String? = null)

@Serializable
private data class VoiceRequestList(val requests: List<VoiceRequest>)

@Composable
internal fun VoiceRequestsControl(session: ChatSession) {
    val token = LocalAuthSession.current.token ?: return
    if (!session.isOwner || session.readOnly || session.isNew || VoiceOffer.capabilities?.relay?.requests != true) return
    var open by remember(token, session.teamId, session.sessionId) { mutableStateOf(false) }
    TextButton(onClick = { open = true }) { Text(stringResource(R.string.voice_requests_title)) }
    if (open) VoiceRequestDialog(token, session.teamId, session.sessionId, close = { open = false })
}

@Composable
private fun VoiceRequestDialog(token: String, teamId: String, sessionId: String, close: () -> Unit) {
    val api = remember(token) { VoiceApi(token) }
    val path = "relay/requests/${Uri.encode(sessionId)}?teamId=${Uri.encode(teamId)}"
    val scope = rememberCoroutineScope()
    var rows by remember(path) { mutableStateOf<List<VoiceRequest>?>(null) }
    var failed by remember(path) { mutableStateOf(false) }
    var clear by remember(path) { mutableStateOf(false) }
    var refresh by remember(path) { mutableIntStateOf(0) }
    var expanded by remember(path) { mutableStateOf<String?>(null) }
    LaunchedEffect(api, path, refresh) {
        rows = null
        failed = false
        try {
            rows = Json { ignoreUnknownKeys = true }.decodeFromString<VoiceRequestList>(api.send("GET", path)).requests
        } catch (error: CancellationException) {
            throw error
        } catch (_: Exception) {
            failed = true
        }
    }
    AlertDialog(
        onDismissRequest = close,
        title = { Text(stringResource(R.string.voice_requests_title)) },
        text = {
            val entries = rows
            when {
                failed -> Column {
                    Text(stringResource(R.string.phone_runtime_unavailable))
                    TextButton(onClick = { refresh++ }) { Text(stringResource(R.string.try_again)) }
                }
                entries == null -> Text(stringResource(R.string.voice_requests_loading))
                entries.isEmpty() -> Text(stringResource(R.string.voice_requests_empty))
                else -> LazyColumn(Modifier.heightIn(max = 360.dp)) {
                    entries.groupBy { it.callId }.forEach { (_, requests) ->
                        item { Text(requestTime(requests.last().at), style = MaterialTheme.typography.labelSmall) }
                        items(requests, key = { it.id }) { row ->
                            Column {
                                Text(row.preview)
                                Text("${stringResource(requestStatus(row.state))} · ${requestTime(row.at)}", style = MaterialTheme.typography.bodySmall)
                                if (!row.answer.isNullOrEmpty()) {
                                    TextButton(onClick = { expanded = if (expanded == row.id) null else row.id }) {
                                        Text(stringResource(if (expanded == row.id) R.string.done else R.string.voice_requests_result))
                                    }
                                    if (expanded == row.id) Text(row.answer, style = MaterialTheme.typography.bodySmall)
                                }
                            }
                        }
                    }
                }
            }
        },
        confirmButton = { TextButton(onClick = close) { Text(stringResource(R.string.done)) } },
        dismissButton = {
            if (rows?.isNotEmpty() == true && !failed) {
                TextButton(onClick = { clear = true }) { Text(stringResource(R.string.voice_requests_clear)) }
            }
        },
    )
    if (clear) AlertDialog(
        onDismissRequest = { clear = false },
        title = { Text(stringResource(R.string.voice_requests_clear)) },
        confirmButton = {
            TextButton(onClick = {
                clear = false
                scope.launch {
                    try {
                        api.send("DELETE", path, expect = 204)
                        refresh++
                    } catch (error: CancellationException) {
                        throw error
                    } catch (_: Exception) {
                        failed = true
                    }
                }
            }) { Text(stringResource(R.string.voice_requests_clear)) }
        },
        dismissButton = { TextButton(onClick = { clear = false }) { Text(stringResource(R.string.cancel)) } },
    )
}

private fun requestTime(at: String): String = runCatching {
    DateFormat.getDateTimeInstance(DateFormat.SHORT, DateFormat.SHORT).format(Date.from(Instant.parse(at)))
}.getOrDefault("")

private fun requestStatus(state: String): Int = when (state) {
    "pending" -> R.string.chat_upload_sending
    "queued" -> R.string.voice_requests_queued
    "received" -> R.string.voice_requests_delivered
    "failed" -> R.string.mexerica_offline_not_sent
    "unconfirmed" -> R.string.mexerica_offline_unconfirmed
    "result" -> R.string.voice_requests_response
    else -> R.string.phone_runtime_unavailable
}
