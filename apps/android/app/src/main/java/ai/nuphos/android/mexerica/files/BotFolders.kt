package ai.nuphos.android.mexerica.files

import ai.nuphos.android.R
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CreateNewFolder
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import java.text.Normalizer

/** The one fixed folder of a Bot that takes folders of the person's own (MEP-1805). */
private const val FOLDER_ROOT = "gerados"
private const val MAX_DEPTH = 8
private const val MAX_NAME_BYTES = 255

/** What the person asked to do with a folder or a file, in a dialog. */
internal sealed interface FolderAsk {
    data class Create(val inside: String) : FolderAsk
    data class RenameFolder(val path: String) : FolderAsk
    data class MoveFolder(val path: String) : FolderAsk
    data class DeleteFolder(val path: String) : FolderAsk
    data class RenameFile(val file: StoredFile) : FolderAsk
    data class MoveFile(val file: StoredFile) : FolderAsk
}

/** Where a folder can be made or changed: only on a server that says so, and only under "gerados". */
fun canHoldFolders(place: String?, canWrite: Boolean, capabilities: StorageCapabilities): Boolean =
    capabilities.folders && canWrite && place != null && place.split('/').let { it.first() == FOLDER_ROOT && it.size < MAX_DEPTH }

/** One folder or file name as the server takes it, or null. */
fun validName(typed: String): String? {
    val name = Normalizer.normalize(typed.trim(), Normalizer.Form.NFC)
    if (name.isEmpty() || name.endsWith('.') || name.toByteArray().size > MAX_NAME_BYTES) return null
    return name.takeIf { it.none { c -> c in "/\\:*?\"<>|" || c.isISOControl() } }
}

fun parentOf(path: String): String = path.substringBeforeLast('/', "")
fun nameOf(path: String): String = path.substringAfterLast('/')

/** Where something may be moved to; null as [to] is the list of the Bot's folders, which holds nothing itself. */
internal fun canMoveTo(ask: FolderAsk, to: String?): Boolean = when {
    to == null -> false
    ask is FolderAsk.MoveFile -> to != ask.file.folder && canUpload(to, canWrite = true)
    ask is FolderAsk.MoveFolder -> to.substringBefore('/') == FOLDER_ROOT && to != parentOf(ask.path) && !"$to/".startsWith("${ask.path}/")
    else -> false
}

/** The sentence for a refused change, or null for the generic one. */
internal fun folderRefusal(failure: Throwable): Int? = when ((failure as? BotStorageApi.Failed)?.code) {
    "storage_folder_exists" -> R.string.mexerica_folders_taken
    "drive_forbidden", "storage_read_only" -> R.string.mexerica_folders_forbidden
    else -> null
}

@Composable
internal fun NewFolderButton(enabled: Boolean, onClick: () -> Unit) = OutlinedButton(onClick = onClick, enabled = enabled,
    modifier = Modifier.heightIn(min = 48.dp).testTag("mexerica-folders-new")) {
    Icon(Icons.Outlined.CreateNewFolder, null, Modifier.size(18.dp))
    Text(stringResource(R.string.mexerica_folders_new), Modifier.padding(start = 8.dp))
}

/** An inner folder, with what can be done to it when [onAsk] is there. */
@OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
@Composable
internal fun FolderRow(path: String, enabled: Boolean, onOpen: () -> Unit, onAsk: ((FolderAsk) -> Unit)?) =
    Column(Modifier.fillMaxWidth().testTag("mexerica-folders-row")) {
        Text("📁 ${nameOf(path)}", Modifier.fillMaxWidth().clickable(onClick = onOpen).padding(vertical = 8.dp))
        if (onAsk != null) androidx.compose.foundation.layout.FlowRow(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            TextButton(onClick = { onAsk(FolderAsk.RenameFolder(path)) }, enabled = enabled) { Text(stringResource(R.string.mexerica_home_rename)) }
            TextButton(onClick = { onAsk(FolderAsk.MoveFolder(path)) }, enabled = enabled) { Text(stringResource(R.string.composer_move)) }
            TextButton(onClick = { onAsk(FolderAsk.DeleteFolder(path)) }, enabled = enabled) {
                Text(stringResource(R.string.mexerica_home_delete), color = MaterialTheme.colorScheme.error)
            }
        }
    }

/** The dialog of one [ask]. It stays open with the reason when the server refuses. */
@Composable
internal fun FolderDialog(api: BotStorageApi, ask: FolderAsk, siblings: List<String>, onDone: () -> Unit, onDismiss: () -> Unit) {
    val scope = rememberCoroutineScope()
    var busy by remember(ask) { mutableStateOf(false) }
    var problem by remember(ask) { mutableStateOf<Int?>(null) }

    fun run(change: suspend () -> Unit) {
        if (busy) return
        busy = true
        problem = null
        scope.launch {
            runCatching { change() }.onSuccess { onDone() }
                .onFailure { problem = folderRefusal(it) ?: R.string.mexerica_files_failed_change }
            busy = false
        }
    }
    when (ask) {
        is FolderAsk.Create -> NameDialog(R.string.mexerica_folders_new, R.string.mexerica_home_create, "", siblings, busy, problem, onDismiss) {
            run { api.createFolder("${ask.inside}/$it") }
        }
        is FolderAsk.RenameFolder -> NameDialog(R.string.mexerica_home_rename, R.string.mexerica_home_save, nameOf(ask.path), siblings, busy, problem, onDismiss) {
            run { api.renameFolder(ask.path, "${parentOf(ask.path)}/$it") }
        }
        is FolderAsk.RenameFile -> NameDialog(R.string.mexerica_home_rename, R.string.mexerica_home_save, ask.file.name, emptyList(), busy, problem, onDismiss) {
            run { api.changeFile(ask.file.id, name = it) }
        }
        is FolderAsk.MoveFile -> MoveDialog(api, ask, ask.file.name, busy, problem, onDismiss) { run { api.changeFile(ask.file.id, folder = it) } }
        is FolderAsk.MoveFolder -> MoveDialog(api, ask, nameOf(ask.path), busy, problem, onDismiss) {
            run { api.renameFolder(ask.path, "$it/${nameOf(ask.path)}") }
        }
        is FolderAsk.DeleteFolder -> AlertDialog(
            onDismissRequest = onDismiss,
            title = { Text(stringResource(R.string.mexerica_folders_delete_title, nameOf(ask.path))) },
            text = { Column { Text(stringResource(R.string.mexerica_folders_delete_body)); Problem(problem) } },
            confirmButton = {
                Button(onClick = { run { api.deleteFolder(ask.path) } }, enabled = !busy, modifier = Modifier.testTag("mexerica-folders-confirm"),
                    colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.error)) { Text(stringResource(R.string.mexerica_home_delete)) }
            },
            dismissButton = { Cancel(onDismiss) },
        )
    }
}

@Composable
private fun NameDialog(
    title: Int, confirm: Int, initial: String, siblings: List<String>, busy: Boolean, refused: Int?,
    onDismiss: () -> Unit, onName: (String) -> Unit,
) {
    var typed by remember { mutableStateOf(initial) }
    val name = validName(typed)
    val problem = when {
        name != null && name != initial && name in siblings -> R.string.mexerica_folders_taken
        name == null && typed.isNotBlank() -> R.string.mexerica_folders_invalid
        else -> refused
    }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(title)) },
        text = {
            Column {
                OutlinedTextField(typed, { typed = it }, label = { Text(stringResource(R.string.mexerica_home_section_name)) },
                    singleLine = true, isError = problem != null, modifier = Modifier.fillMaxWidth().testTag("mexerica-folders-name"))
                Problem(problem)
            }
        },
        confirmButton = {
            Button(onClick = { if (name == initial) onDismiss() else name?.let(onName) }, modifier = Modifier.testTag("mexerica-folders-confirm"),
                enabled = !busy && name != null && (name == initial || name !in siblings)) { Text(stringResource(confirm)) }
        },
        dismissButton = { Cancel(onDismiss) },
    )
}

@Composable
private fun MoveDialog(
    api: BotStorageApi, ask: FolderAsk, name: String, busy: Boolean, refused: Int?, onDismiss: () -> Unit, onMove: (String) -> Unit,
) {
    val context = LocalContext.current
    val top = if (ask is FolderAsk.MoveFolder) FOLDER_ROOT else null
    var here by remember { mutableStateOf(top) }
    var folders by remember { mutableStateOf<List<String>?>(null) }
    var failed by remember { mutableStateOf(false) }
    LaunchedEffect(here) {
        folders = null
        failed = false
        val at = here
        folders = if (at == null) BOT_FOLDERS else runCatching { api.list(at).folders.map { "$at/$it" } }.onFailure { failed = true }.getOrDefault(emptyList())
    }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(R.string.mexerica_folders_move_title, name)) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState())) {
                here?.let { at ->
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        if (at != top) TextButton(onClick = { here = parentOf(at).ifEmpty { null } }) { Text(stringResource(R.string.mexerica_files_back)) }
                        Text(folderPath(context, at), style = MaterialTheme.typography.bodySmall)
                    }
                }
                if (folders == null) CircularProgressIndicator(Modifier.size(24.dp))
                folders.orEmpty().filter { ask !is FolderAsk.MoveFolder || it != ask.path }.forEach { path ->
                    Text("📁 " + if ('/' in path) nameOf(path) else folderPath(context, path),
                        Modifier.fillMaxWidth().clickable { here = path }.padding(vertical = 12.dp))
                }
                Problem(if (failed) R.string.mexerica_files_failed_load else refused)
            }
        },
        confirmButton = {
            Button(onClick = { here?.let(onMove) }, enabled = !busy && canMoveTo(ask, here), modifier = Modifier.testTag("mexerica-folders-confirm")) {
                Text(stringResource(R.string.mexerica_folders_move_here))
            }
        },
        dismissButton = { Cancel(onDismiss) },
    )
}

@Composable
private fun Cancel(onDismiss: () -> Unit) = TextButton(onClick = onDismiss) { Text(stringResource(R.string.mexerica_files_cancel)) }

@Composable
private fun Problem(message: Int?) {
    if (message != null) Text(stringResource(message), Modifier.padding(top = 6.dp), color = MaterialTheme.colorScheme.error,
        style = MaterialTheme.typography.bodySmall)
}
