package ai.nuphos.android.mexerica.files

import ai.nuphos.android.R
import ai.nuphos.android.ui.chat.SummaryCard
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** The words of a failure: a computer that is off is told as such, never as a generic error. */
internal fun problemText(problem: StorageProblem): Int = when (problem) {
    StorageProblem.COMPUTER_OFF -> R.string.mexerica_storage_device_off
    StorageProblem.BUSY -> R.string.mexerica_storage_busy
    StorageProblem.MOVE_RUNNING -> R.string.mexerica_storage_move_running
    StorageProblem.OTHER -> R.string.mexerica_storage_failed
}

/** What is on the person's computer (S11) is out of reach while it is off; nothing is lost. */
@Composable
internal fun ComputerOffNote() = SummaryCard {
    Text(stringResource(R.string.mexerica_storage_device_off), Modifier.testTag("mexerica-storage-computer-off"))
}

@Composable
private fun ProblemText(problem: StorageProblem) =
    if (problem == StorageProblem.COMPUTER_OFF) ComputerOffNote()
    else Text(stringResource(problemText(problem)), color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)

/**
 * Where the person's new files go in the team and moving the old ones there (S6), shown only with botStorageMove.
 * Typing a bucket's keys is not here. The old copies go only after the person's explicit yes.
 */
@Composable
internal fun MoveSection(api: BotStorageApi, onConnect: (() -> Unit)? = null) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var connection by remember { mutableStateOf<StorageConnection?>(null) }
    var latest by remember { mutableStateOf<StorageMove?>(null) }
    var loaded by remember { mutableStateOf(false) }
    var problem by remember { mutableStateOf<StorageProblem?>(null) }
    var busy by remember { mutableStateOf(false) }
    var asking by remember { mutableStateOf(false) }
    var version by remember { mutableIntStateOf(0) }

    LaunchedEffect(version) {
        runCatching { connection = api.connection(); latest = api.moves().firstOrNull(); loaded = true }
            .onFailure { problem = StorageProblem.of(it) }
        while (latest?.running == true) {
            delay(3_000)
            latest = runCatching { latest?.let { api.move(it.id) } }.getOrNull() ?: latest
        }
    }

    fun act(action: suspend () -> StorageMove?) {
        if (busy) return
        busy = true
        problem = null
        scope.launch {
            runCatching { action() }
                .onSuccess { moved -> if (moved != null) latest = moved }
                .onFailure { problem = StorageProblem.of(it) }
            busy = false
            version++
        }
    }

    if (!loaded && problem == null) return
    SummaryCard {
        Text(stringResource(R.string.mexerica_storage_place_title), style = MaterialTheme.typography.titleSmall,
            modifier = Modifier.testTag("mexerica-storage-move"))
        val bucket = connection?.bucket
        Text(if (bucket != null) stringResource(R.string.mexerica_storage_place_bucket, bucket) else stringResource(R.string.mexerica_storage_place_none),
            style = MaterialTheme.typography.bodySmall)
        if (onConnect != null) OutlinedButton(onClick = onConnect, modifier = Modifier.testTag("mexerica-storage-connect")) {
            Text(stringResource(if (bucket != null) R.string.mexerica_my_storage_change else R.string.mexerica_my_storage_title))
        }
        latest?.let { move -> MoveState(context, move) }
        problem?.let { ProblemText(it) }
        val move = latest
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            when {
                move?.canCancel == true -> OutlinedButton(onClick = { act { api.cancelMove(move.id) } }, enabled = !busy) {
                    Text(stringResource(R.string.mexerica_storage_move_cancel))
                }
                move?.canConfirm == true -> Button(onClick = { asking = true }, enabled = !busy,
                    colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.error),
                    modifier = Modifier.testTag("mexerica-storage-move-remove-old")) {
                    Text(stringResource(R.string.mexerica_storage_move_remove_old))
                }
            }
            if (move == null || !move.running) OutlinedButton(onClick = { act { api.startMove() } }, enabled = !busy,
                modifier = Modifier.testTag("mexerica-storage-move-start")) {
                Text(stringResource(R.string.mexerica_storage_move_start))
            }
        }
        if (move == null || !move.running) Text(stringResource(R.string.mexerica_storage_move_start_note), style = MaterialTheme.typography.bodySmall)
    }

    val move = latest
    if (asking && move != null) AlertDialog(
        onDismissRequest = { asking = false },
        title = { Text(stringResource(R.string.mexerica_storage_move_confirm_title)) },
        text = { Text(stringResource(R.string.mexerica_storage_move_confirm_body, filesCount(context, move.oldCopies))) },
        confirmButton = {
            Button(onClick = { asking = false; act { api.confirmMove(move.id) } },
                colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.error),
                modifier = Modifier.testTag("mexerica-storage-move-confirm")) { Text(stringResource(R.string.mexerica_storage_move_confirm_yes)) }
        },
        dismissButton = { TextButton(onClick = { asking = false }) { Text(stringResource(R.string.mexerica_storage_cancel)) } },
    )
}

@Composable
private fun MoveState(context: android.content.Context, move: StorageMove) {
    Text(when (move.to.kind) {
        MovePlace.Kind.BUCKET -> stringResource(R.string.mexerica_storage_move_to_bucket, move.to.bucket.orEmpty())
        MovePlace.Kind.DEVICE -> stringResource(R.string.mexerica_storage_move_to_device)
        MovePlace.Kind.SERVER, MovePlace.Kind.OTHER -> stringResource(R.string.mexerica_storage_move_to_server)
    }, style = MaterialTheme.typography.bodySmall)
    val old = filesCount(context, move.oldCopies)
    when (move.state) {
        StorageMove.State.COPYING -> {
            Text(stringResource(R.string.mexerica_storage_move_progress, move.settled.toInt(), move.total.toInt()))
            LinearProgressIndicator(progress = { if (move.total == 0L) 0f else move.settled.toFloat() / move.total },
                modifier = Modifier.fillMaxWidth())
        }
        StorageMove.State.COPIED -> Text(stringResource(R.string.mexerica_storage_move_copied, old))
        StorageMove.State.CANCELLED -> Text(stringResource(
            if (move.destinationChanged) R.string.mexerica_storage_move_destination_changed else R.string.mexerica_storage_move_cancelled, old))
        StorageMove.State.CLEANING -> Text(stringResource(R.string.mexerica_storage_move_cleaning))
        StorageMove.State.DONE -> Text(stringResource(R.string.mexerica_storage_move_done))
        StorageMove.State.UNKNOWN -> Unit
    }
    if (move.failures.isNotEmpty()) {
        Text(stringResource(R.string.mexerica_storage_move_failed), style = MaterialTheme.typography.bodySmall)
        val retrying = stringResource(R.string.mexerica_storage_move_retrying)
        val unnamed = stringResource(R.string.mexerica_storage_move_unnamed)
        move.failures.take(5).forEach { failure ->
            Text("• " + (failure.name ?: unnamed) + if (failure.retrying) " · $retrying" else "", style = MaterialTheme.typography.bodySmall)
        }
    }
}

/** A copy of the Bot and an export of its conversations, into its own folders (S10); shown only with botStorageBackup. */
@Composable
internal fun BackupSection(api: BotStorageApi, onSaved: () -> Unit, onOpen: (String) -> Unit) {
    val scope = rememberCoroutineScope()
    var busy by remember { mutableStateOf(false) }
    var problem by remember { mutableStateOf<StorageProblem?>(null) }
    var backup by remember { mutableStateOf<BackupResult?>(null) }
    var export by remember { mutableStateOf<ExportResult?>(null) }

    fun run(action: suspend () -> Unit) {
        if (busy) return
        busy = true
        problem = null
        scope.launch {
            runCatching { action() }.onSuccess { onSaved() }.onFailure { problem = StorageProblem.of(it) }
            busy = false
        }
    }

    SummaryCard {
        Text(stringResource(R.string.mexerica_storage_backup_title), style = MaterialTheme.typography.titleSmall,
            modifier = Modifier.testTag("mexerica-storage-backup"))
        Text(stringResource(R.string.mexerica_storage_backup_note), style = MaterialTheme.typography.bodySmall)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedButton(onClick = { run { backup = api.backup(); export = null } }, enabled = !busy) {
                Text(stringResource(R.string.mexerica_storage_backup_make))
            }
            OutlinedButton(onClick = { run { export = api.exportConversations(); backup = null } }, enabled = !busy) {
                Text(stringResource(R.string.mexerica_storage_export_make))
            }
        }
        backup?.let { done ->
            Text(stringResource(R.string.mexerica_storage_backup_done), modifier = Modifier.testTag("mexerica-storage-backup-done"))
            if (done.leftOut > 0) Text(stringResource(R.string.mexerica_storage_backup_left, done.leftOut.toInt()), style = MaterialTheme.typography.bodySmall)
            TextButton(onClick = { onOpen(done.file.folder) }) { Text(stringResource(R.string.mexerica_storage_open_folder)) }
        }
        export?.let { done ->
            Text(pluralStringResource(R.plurals.mexerica_storage_exported, done.conversations.toInt(), done.conversations.toInt()))
            if (done.conversationsLeft > 0) Text(pluralStringResource(R.plurals.mexerica_storage_export_left, done.conversationsLeft.toInt(), done.conversationsLeft.toInt()), style = MaterialTheme.typography.bodySmall)
            TextButton(onClick = { onOpen(done.file.folder) }) { Text(stringResource(R.string.mexerica_storage_open_folder)) }
        }
        problem?.let { ProblemText(it) }
    }
}

private fun filesCount(context: android.content.Context, count: Long): String =
    context.resources.getQuantityString(R.plurals.mexerica_files_count, count.toInt(), count.toInt())
