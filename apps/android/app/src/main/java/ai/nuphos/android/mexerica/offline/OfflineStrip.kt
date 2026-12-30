package ai.nuphos.android.mexerica.offline

import ai.nuphos.android.R
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import java.text.NumberFormat

/** What this conversation keeps on the device, above the composer; [onDelivered] runs after the server takes one. */
@Composable
internal fun OfflineStrip(chat: OfflineChat?, onDelivered: suspend () -> Unit) {
    if (chat == null) return
    LaunchedEffect(chat, chat.delivered) { if (chat.delivered > 0) onDelivered() }
    OfflineMessages(listOf(chat))
}

/** Conversations whose first message still waits here: no list shows them yet, so a new Task does. */
@Composable
internal fun OfflineNewChats(token: String?, teamId: String?) {
    if (token != null && teamId != null) OfflineMessages(OfflineSends.newChats(token, teamId))
}

@Composable
private fun OfflineMessages(chats: List<OfflineChat>) {
    val messages = chats.flatMap { it.sends }
    val first = messages.minByOrNull { it.since } ?: return
    var openId by remember { mutableStateOf<String?>(null) }
    fun toggle(id: String) { openId = if (openId == id) null else id }
    val count = NumberFormat.getIntegerInstance(LocalConfiguration.current.locales[0]).format(messages.size)
    Surface(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 4.dp).testTag("offline-queue"), shape = MaterialTheme.shapes.medium,
        color = MaterialTheme.colorScheme.surfaceContainerHigh) {
        Column(Modifier.padding(8.dp).heightIn(max = 210.dp).verticalScroll(rememberScrollState())) {
            Row {
                Text("${stringResource(R.string.mexerica_offline_queued)} · $count", style = MaterialTheme.typography.labelLarge,
                    modifier = Modifier.weight(1f).semantics { heading(); liveRegion = LiveRegionMode.Polite })
                TextButton(onClick = { toggle(first.id) }) { Text(stringResource(R.string.mexerica_offline_read_first)) }
            }
            chats.forEach { chat ->
                val next = chat.sends.firstOrNull { it.state != KeptState.Failed }?.id
                chat.sends.forEach { send ->
                    key(send.id) {
                        OfflineMessage(chat, send, canTry = send.state == KeptState.Failed || send.id == next,
                            expanded = openId == send.id, onRead = { toggle(send.id) })
                    }
                }
            }
        }
    }
}

@Composable
private fun OfflineMessage(chat: OfflineChat, send: KeptSend, canTry: Boolean, expanded: Boolean, onRead: () -> Unit) {
    val percent = chat.percent(send.id)
    val failed = send.state == KeptState.Failed || !chat.supported
    val status = when {
        percent != null && percent < 100 -> NumberFormat.getPercentInstance(LocalConfiguration.current.locales[0]).format(percent / 100.0)
        percent != null -> stringResource(R.string.chat_upload_sending)
        failed -> stringResource(R.string.mexerica_offline_not_sent)
        send.state == KeptState.Unconfirmed -> stringResource(R.string.mexerica_offline_unconfirmed)
        else -> stringResource(R.string.mexerica_offline_waiting)
    }
    Column(Modifier.testTag("offline-message:${send.id}")) {
        if (send.text.isNotEmpty()) Text(send.text, maxLines = if (expanded) Int.MAX_VALUE else 3, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.bodySmall)
        if (send.files.isNotEmpty()) Text(send.files.joinToString(", ") { it.name }, maxLines = if (expanded) Int.MAX_VALUE else 2, overflow = TextOverflow.Ellipsis,
            style = MaterialTheme.typography.bodySmall)
        Text(status, style = MaterialTheme.typography.bodySmall,
            color = if (failed && percent == null) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = if (percent == null) Modifier.semantics { liveRegion = LiveRegionMode.Polite } else Modifier)
        Row {
            TextButton(onClick = onRead) { Text(stringResource(if (expanded) R.string.done else R.string.mexerica_offline_read)) }
            TextButton(enabled = canTry && chat.online && percent == null, onClick = { chat.tryNow(send.id) }) { Text(stringResource(R.string.mexerica_offline_try_now)) }
            TextButton(onClick = { chat.cancel(send.id) }) { Text(stringResource(R.string.cancel)) }
        }
    }
}
