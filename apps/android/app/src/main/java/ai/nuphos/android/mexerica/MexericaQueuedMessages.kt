package ai.nuphos.android.mexerica

import ai.nuphos.android.R
import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.session.ServerQueueStore
import ai.nuphos.android.ui.chat.usageHoldNotice
import androidx.compose.foundation.gestures.detectDragGesturesAfterLongPress
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.DragIndicator
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.compose.ui.zIndex
import kotlinx.coroutines.launch

/** The upstream queue strip with the Mexerica queue actions, shown when the server announces any of them. */
@Composable
internal fun MexericaQueuedMessages(
    queue: ServerQueueStore,
    mexerica: MexericaQueue,
    writable: Boolean,
    canSteer: Boolean,
    onRecall: (AgentChatApi.QueueRecall) -> Boolean,
) {
    val scope = rememberCoroutineScope()
    val drag = remember(queue) { MexericaQueueDrag() }
    val heights = remember(queue) { mutableMapOf<String, Float>() }
    val serverOrder = queue.items.map { it.id }
    LaunchedEffect(serverOrder) {
        if (drag.draggingId == null) drag.order = null
    }
    if (!queue.shown) return
    val capabilities = mexerica.capabilities
    Surface(Modifier.fillMaxWidth().padding(horizontal = 12.dp), shape = MaterialTheme.shapes.medium,
        color = MaterialTheme.colorScheme.surfaceContainerHigh) {
        Column(Modifier.padding(8.dp).heightIn(max = 210.dp).verticalScroll(rememberScrollState())) {
            if (queue.items.isNotEmpty()) Text(stringResource(R.string.composer_queued_messages), style = MaterialTheme.typography.labelLarge)
            if (capabilities.queueFirst && queue.items.isNotEmpty()) {
                Text(stringResource(R.string.mexerica_queue_send_now_hint), style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.testTag("mexerica-queue-send-now-hint"))
            }
            usageHoldNotice(queue.held)?.let { notice ->
                Text(stringResource(notice.text, *notice.args.toTypedArray()), style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.testTag("server-queue-held"))
            }
            mexerica.notice?.let { Text(stringResource(it), color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall) }
            queue.error?.let { problem ->
                Text(problem, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
                TextButton(onClick = { scope.launch { queue.refresh() } }, enabled = queue.busy.isEmpty()) { Text(stringResource(R.string.composer_refresh_queue)) }
            }
            queue.recoveredText?.let { text ->
                Text(stringResource(R.string.composer_taken_back), style = MaterialTheme.typography.bodySmall)
                androidx.compose.foundation.text.selection.SelectionContainer { Text(text.text) }
                if (text.files.isNotEmpty()) {
                    val queuedAttachment = stringResource(R.string.composer_queued_attachment)
                    Text(text.files.joinToString(", ") { it.filename ?: queuedAttachment })
                }
                TextButton(onClick = { queue.restoreRecovered(onRecall) }) { Text(stringResource(R.string.composer_restore_draft)) }
            }
            val canReorder = capabilities.queueReorder && writable && queue.busy.isEmpty() && !mexerica.busy && queue.items.size > 1
            val shown = MexericaQueue.arranged(queue.items, drag.order)
            shown.forEachIndexed { index, item -> key(item.id) {
                val dragging = drag.draggingId == item.id
                Column(Modifier.testTag("server-queued:${item.id}")
                    .onGloballyPositioned { heights[item.id] = it.size.height.toFloat() }
                    .zIndex(if (dragging) 1f else 0f)
                    .graphicsLayer { translationY = if (dragging) drag.offset else 0f }) {
                    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.then(
                        if (canReorder && item.mine) Modifier.pointerInput(item.id) {
                            detectDragGesturesAfterLongPress(
                                onDragStart = { drag.start(item.id, queue.items) },
                                onDrag = { change, amount -> change.consume(); drag.drag(amount.y, heights) },
                                onDragEnd = {
                                    val ids = drag.end(queue.items.map { it.id }) ?: return@detectDragGesturesAfterLongPress
                                    scope.launch {
                                        drag.order = mexerica.reorder(ids)
                                        queue.refresh()
                                    }
                                },
                                onDragCancel = { drag.cancel() },
                            )
                        } else Modifier)) {
                        Text("${index + 1}. ${item.text}", maxLines = 3, style = MaterialTheme.typography.bodySmall, modifier = Modifier.weight(1f))
                        if (canReorder && item.mine) Icon(Icons.Default.DragIndicator, contentDescription = stringResource(R.string.mexerica_queue_drag),
                            tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(4.dp))
                    }
                    Row {
                        val available = writable && queue.busy.isEmpty() && !mexerica.busy && drag.draggingId == null
                        TextButton(enabled = available && queue.recoveredText == null, onClick = { scope.launch { queue.take(item.id, onRecall) } }) { Text(stringResource(R.string.mexerica_queue_edit)) }
                        TextButton(enabled = available, onClick = { scope.launch { queue.take(item.id) } }) { Text(stringResource(R.string.composer_remove)) }
                        if (mexerica.canSendNow(item)) TextButton(enabled = available && canSteer, onClick = { scope.launch { queue.sendIntoTurn(item.id) } },
                            modifier = Modifier.testTag("mexerica-queue-send-now:${item.id}")) {
                            Text(stringResource(if (capabilities.queueFirst) R.string.mexerica_queue_send_now else R.string.composer_send_into_turn))
                        }
                    }
                }
            } }
        }
    }
}
