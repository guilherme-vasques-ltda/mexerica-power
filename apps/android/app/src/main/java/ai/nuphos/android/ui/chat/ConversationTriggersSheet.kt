// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.ui.chat

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import ai.nuphos.android.data.ConversationTrigger
import ai.nuphos.android.data.ConversationTriggersApi
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.util.UUID
import ai.nuphos.android.R
import ai.nuphos.android.mexerica.home.GeneratedBadge
import androidx.compose.ui.res.stringResource

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ConversationTriggersSheet(
    token: String, team: String, session: String,
    /** Starts a message asking the agent to change a Trigger; without one, the details say to ask in the conversation. */
    onEdit: ((String) -> Unit)? = null,
    /** The Trigger whose details open as soon as it is read, as a post's card does (#6602). */
    opening: String? = null,
    onDismiss: () -> Unit,
) {
    var opened by remember(token, team, session) { mutableStateOf(opening) }
    var triggers by remember(token, team, session) { mutableStateOf<List<ConversationTrigger>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var failure by remember { mutableStateOf<String?>(null) }
    var pending by remember { mutableStateOf<Set<String>>(emptySet()) }
    var revision by remember { mutableIntStateOf(0) }
    val scope = rememberCoroutineScope()
    val loadFailed = stringResource(R.string.chat_triggers_load_failed)
    val updateFailed = stringResource(R.string.chat_triggers_update_failed)
    val runFailed = stringResource(R.string.chat_trigger_run_failed)
    val runStarted = stringResource(R.string.chat_trigger_run_started)
    var running by remember { mutableStateOf<Set<String>>(emptySet()) }
    /** What the last press of each Trigger came to: its text, and whether it was refused. */
    var ran by remember { mutableStateOf<Map<String, Pair<String, Boolean>>>(emptyMap()) }
    /** A press keeps its id until the server answers, so trying again after a lost answer never runs it twice. */
    val presses = remember { mutableMapOf<String, String>() }
    suspend fun reload() {
        try {
            val requested = revision
            val rows = ConversationTriggersApi.list(token, team, session)
            if (requested != revision) return
            triggers = rows
            failure = null
        } catch (e: CancellationException) { throw e }
        catch (e: Exception) { failure = e.message ?: loadFailed }
        finally { loading = false }
    }
    fun run(id: String) {
        if (id in running) return
        running = running + id
        ran = ran - id
        scope.launch {
            try {
                ConversationTriggersApi.run(token, team, id, presses.getOrPut(id) { UUID.randomUUID().toString() })
                presses.remove(id)
                ran = ran + (id to (runStarted to false))
                revision++
                reload()
            } catch (e: CancellationException) { throw e }
            catch (_: Exception) { ran = ran + (id to (runFailed to true)) }
            finally { running = running - id }
        }
    }
    LaunchedEffect(token, team, session) { while (true) { reload(); delay(30_000) } }
    // iOS presents it at the large detent.
    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
        modifier = Modifier.fillMaxHeight()) {
        val openedTrigger = triggers.firstOrNull { it.id == opened }
        BackHandler(enabled = openedTrigger != null) { opened = null }
        if (openedTrigger != null) TriggerDetails(openedTrigger, onBack = { opened = null }, onEdit = onEdit?.let { edit -> { draft: String -> edit(draft); onDismiss() } },
            running = openedTrigger.id in running, ran = ran[openedTrigger.id], onRun = { run(openedTrigger.id) })
        else Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(24.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
            Text(stringResource(R.string.chat_triggers_title), style = MaterialTheme.typography.titleLarge)
            if (loading) CircularProgressIndicator()
            failure?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            if (!loading && triggers.isEmpty() && failure == null) Text(stringResource(R.string.chat_triggers_empty))
            triggers.forEach { trigger ->
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    // The row opens what the Trigger sends; the switch beside it stays a separate control.
                    Column(Modifier.weight(1f).clickable(role = Role.Button) { opened = trigger.id }.testTag("trigger-row-${trigger.id}"),
                        verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text(trigger.name, style = MaterialTheme.typography.titleSmall)
                        GeneratedBadge(trigger.source)
                        Text(trigger.schedule, style = MaterialTheme.typography.bodySmall)
                        if (trigger.eventOnlyMessage) Text(stringResource(R.string.chat_trigger_event_only_short), style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.error, modifier = Modifier.testTag("trigger-event-only-sign"))
                        nextRunLabel(trigger)?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                    }
                    val enableLabel = stringResource(R.string.chat_trigger_enable, trigger.name)
                    Switch(checked = trigger.enabled, enabled = trigger.canManage && trigger.id !in pending,
                        modifier = Modifier.semantics { contentDescription = enableLabel },
                        onCheckedChange = { enabled ->
                            if (trigger.id !in pending) {
                                pending = pending + trigger.id
                                scope.launch {
                                    try {
                                        ConversationTriggersApi.toggle(token, team, trigger.id, enabled)
                                        revision++
                                        reload()
                                    } catch (e: CancellationException) { throw e }
                                    catch (e: Exception) { failure = e.message ?: updateFailed }
                                    finally { pending = pending - trigger.id }
                                }
                            }
                        })
                }
            }
            TextButton(onClick = { scope.launch { reload() } }) { Text(stringResource(R.string.chat_triggers_refresh)) }
        }
    }
}

/** When the Trigger runs next; none for an email, calendar or place Trigger, whose schedule line already names the event it waits for. */
@Composable
private fun nextRunLabel(trigger: ConversationTrigger): String? {
    val next = trigger.nextRunAt?.let { runCatching {
        DateTimeFormatter.ofLocalizedDateTime(FormatStyle.SHORT).withZone(ZoneId.systemDefault()).format(Instant.parse(it))
    }.getOrNull() }
    return when {
        !trigger.enabled -> stringResource(R.string.chat_trigger_paused)
        next != null -> stringResource(R.string.chat_trigger_next_run, next)
        trigger.triggerType == "webhook" -> stringResource(R.string.chat_trigger_waiting_webhook)
        trigger.triggerType == "composio" || trigger.triggerType == "place" -> null
        else -> stringResource(R.string.chat_trigger_no_upcoming_runs)
    }
}

/** What a Trigger sends and when; Edit hands a message for the agent to the composer, since the agent changes Triggers. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun TriggerDetails(
    trigger: ConversationTrigger, onBack: () -> Unit, onEdit: ((String) -> Unit)?,
    running: Boolean, ran: Pair<String, Boolean>?, onRun: () -> Unit,
) {
    var asking by remember(trigger.id) { mutableStateOf(false) }
    if (asking) AlertDialog(
        onDismissRequest = { asking = false },
        title = { Text(stringResource(R.string.chat_trigger_run_title, trigger.name)) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(stringResource(when (trigger.triggerType) {
                    "cron" -> R.string.chat_trigger_run_body
                    "place" -> R.string.fixed_place_run_body
                    else -> R.string.chat_trigger_run_body_event
                }))
                if (!trigger.enabled) Text(stringResource(R.string.chat_trigger_run_paused))
            }
        },
        confirmButton = { TextButton(onClick = { asking = false; onRun() }, Modifier.testTag("trigger-run-confirm")) { Text(stringResource(R.string.chat_trigger_run)) } },
        dismissButton = { TextButton(onClick = { asking = false }) { Text(stringResource(R.string.cancel)) } },
    )
    Column(Modifier.fillMaxWidth()) {
        TopAppBar(
            title = { Text(trigger.name, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.testTag("trigger-title")) },
            navigationIcon = {
                IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Outlined.ArrowBack, contentDescription = stringResource(R.string.chat_back)) }
            },
            windowInsets = WindowInsets(0, 0, 0, 0),
            colors = TopAppBarDefaults.topAppBarColors(containerColor = Color.Transparent),
        )
        // Instruction, schedule and action as separate groups, like the iOS sections and Desktop cards.
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(start = 16.dp, end = 16.dp, bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)) {
            GeneratedBadge(trigger.source)
            // A webhook Trigger sends what arrives, so it has no instruction to show.
            trigger.messageTemplate?.takeIf { it.isNotBlank() }?.let { instruction ->
                TriggerGroup {
                    SelectionContainer {
                        Text(instruction, Modifier.testTag("trigger-instruction"), style = MaterialTheme.typography.bodyMedium)
                    }
                    if (trigger.eventOnlyMessage) Text(stringResource(R.string.chat_trigger_event_only_hint), Modifier.testTag("trigger-event-only"),
                        style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error)
                }
            }
            TriggerGroup {
                Text(trigger.schedule, style = MaterialTheme.typography.bodyMedium)
                nextRunLabel(trigger)?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant) }
            }
            if (trigger.canManage && trigger.canRunNow) {
                OutlinedButton(onClick = { asking = true }, Modifier.fillMaxWidth().testTag("trigger-run"), enabled = !running) { Text(stringResource(R.string.chat_trigger_run)) }
                ran?.let { (text, refused) ->
                    Text(text, Modifier.testTag("trigger-run-result").semantics { liveRegion = LiveRegionMode.Polite }, style = MaterialTheme.typography.bodySmall,
                        color = if (refused) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
            if (onEdit != null) {
                val draft = stringResource(R.string.chat_trigger_edit_draft, trigger.name)
                OutlinedButton(onClick = { onEdit(draft) }, Modifier.fillMaxWidth().testTag("trigger-edit")) { Text(stringResource(R.string.chat_trigger_edit)) }
            } else {
                TriggerGroup {
                    Text(stringResource(R.string.chat_trigger_ask_to_change), style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
    }
}

@Composable
private fun TriggerGroup(content: @Composable ColumnScope.() -> Unit) {
    // Body text by default, so only the next-run line reads as secondary.
    Surface(Modifier.fillMaxWidth(), shape = MaterialTheme.shapes.medium, color = MaterialTheme.colorScheme.surfaceContainerHigh,
        contentColor = MaterialTheme.colorScheme.onSurface) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp), content = content)
    }
}
