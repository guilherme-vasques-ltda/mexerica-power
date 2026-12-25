package ai.nuphos.android.mexerica.files

import ai.nuphos.android.R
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
import androidx.compose.material.icons.outlined.Folder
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
    data class RenameDocument(val document: DriveEntry) : FolderAsk
    data class MoveDocument(val document: DriveEntry) : FolderAsk
    data class ArchiveDocument(val document: DriveEntry) : FolderAsk
    data class TrashFile(val file: StoredFile) : FolderAsk
}

/** Where a folder can be made or changed: only on a server that says so, and in a Bot's files only under "gerados". */
fun canHoldFolders(place: String?, canWrite: Boolean, capabilities: StorageCapabilities, drive: Boolean = false): Boolean =
    capabilities.folders && canWrite && place != null && place.split('/').let { (drive || it.first() == FOLDER_ROOT) && it.size < MAX_DEPTH }

/** One folder or file name as the server takes it, or null. */
fun validName(typed: String): String? {
    val name = Normalizer.normalize(typed.trim(), Normalizer.Form.NFC)
    if (name.isEmpty() || name.endsWith('.') || name.toByteArray().size > MAX_NAME_BYTES) return null
    return name.takeIf { it.none { c -> c in "/\\:*?\"<>|" || c.isISOControl() } }
}

fun parentOf(path: String): String = path.substringBeforeLast('/', "")
fun nameOf(path: String): String = path.substringAfterLast('/')
/** [name] inside [folder], where "" is the top of the Drive. */
fun pathIn(folder: String, name: String): String = if (folder.isEmpty()) name else "$folder/$name"

/** Where something may be moved to; null as [to] is the list of the Bot's folders, which holds nothing itself. */
internal fun canMoveTo(ask: FolderAsk, to: String?, drive: Boolean = false): Boolean = when {
    to == null -> false
    ask is FolderAsk.MoveFile -> to != ask.file.folder && canUpload(to, canWrite = true, drive)
    ask is FolderAsk.MoveDocument -> to != ask.document.folder
    ask is FolderAsk.MoveFolder -> (drive || to.substringBefore('/') == FOLDER_ROOT) && to != parentOf(ask.path) && !"$to/".startsWith("${ask.path}/")
    else -> false
}

/** Moves what [ask] names into [to]; only the three move asks do anything. */
internal suspend fun BotStorageApi.move(ask: FolderAsk, to: String) = when (ask) {
    is FolderAsk.MoveFile -> changeFile(ask.file.id, folder = to)
    is FolderAsk.MoveFolder -> renameFolder(ask.path, pathIn(to, nameOf(ask.path)))
    is FolderAsk.MoveDocument -> changeDocument(ask.document.id, folder = to)
    else -> error("not a move")
}

/** The sentence for a refused change, or null for the generic one. */
internal fun folderRefusal(failure: Throwable): Int? = when ((failure as? BotStorageApi.Failed)?.code) {
    "storage_folder_exists" -> R.string.mexerica_folders_taken
    "drive_forbidden", "storage_read_only" -> R.string.mexerica_folders_forbidden
    "drive_version_conflict" -> R.string.mexerica_drive_conflict
    "drive_no_place" -> R.string.mexerica_drive_no_place
    "drive_host_offline" -> R.string.mexerica_drive_host_offline
    "drive_host_outdated" -> R.string.mexerica_drive_host_outdated
    "drive_choose_host" -> R.string.mexerica_drive_choose_host
    else -> null
}

@Composable
internal fun NewFolderButton(enabled: Boolean, onClick: () -> Unit) = OutlinedButton(onClick = onClick, enabled = enabled,
    modifier = Modifier.heightIn(min = 48.dp).testTag("mexerica-folders-new")) {
    Icon(Icons.Outlined.CreateNewFolder, null, Modifier.size(18.dp))
    Text(stringResource(R.string.mexerica_folders_new), Modifier.padding(start = 8.dp))
}

/** An inner folder, with what can be done to it when [onAsk] is there; a [locked] one is only opened. */
@Composable
internal fun FolderRow(path: String, enabled: Boolean, onOpen: () -> Unit, onAsk: ((FolderAsk) -> Unit)?, locked: Boolean = false) =
    ItemRow(Icons.Outlined.Folder, nameOf(path), null, enabled, modifier = Modifier.testTag("mexerica-folders-row"), onOpen = onOpen, locked = locked,
        actions = if (onAsk == null || locked) emptyList() else listOf(
            ItemAction(R.string.mexerica_home_rename) { onAsk(FolderAsk.RenameFolder(path)) },
            ItemAction(R.string.composer_move) { onAsk(FolderAsk.MoveFolder(path)) },
            ItemAction(R.string.mexerica_home_delete, danger = true) { onAsk(FolderAsk.DeleteFolder(path)) },
        ))

/** The dialog of one [ask]. It stays open with the reason when the server refuses. [known] are folders only documents are in. */
@Composable
internal fun FolderDialog(
    api: BotStorageApi, ask: FolderAsk, siblings: List<String>, onDone: () -> Unit, onDismiss: () -> Unit, known: List<String> = emptyList(),
) {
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
            run { api.createFolder(pathIn(ask.inside, it)) }
        }
        is FolderAsk.RenameFolder -> NameDialog(R.string.mexerica_home_rename, R.string.mexerica_home_save, nameOf(ask.path), siblings, busy, problem, onDismiss) {
            run { api.renameFolder(ask.path, pathIn(parentOf(ask.path), it)) }
        }
        is FolderAsk.RenameFile -> NameDialog(R.string.mexerica_home_rename, R.string.mexerica_home_save, ask.file.name, emptyList(), busy, problem, onDismiss) {
            run { api.changeFile(ask.file.id, name = it) }
        }
        is FolderAsk.RenameDocument -> NameDialog(R.string.mexerica_home_rename, R.string.mexerica_home_save, ask.document.title, emptyList(), busy,
            problem, onDismiss, valid = ::validTitle) { run { api.changeDocument(ask.document.id, title = it) } }
        is FolderAsk.MoveFile, is FolderAsk.MoveFolder, is FolderAsk.MoveDocument -> {
            val name = when (ask) {
                is FolderAsk.MoveFile -> ask.file.name
                is FolderAsk.MoveFolder -> nameOf(ask.path)
                else -> (ask as FolderAsk.MoveDocument).document.title
            }
            MoveDialog(api, stringResource(R.string.mexerica_folders_move_title, name), listOf(ask), known, busy, problem, onDismiss) {
                run { api.move(ask, it) }
            }
        }
        is FolderAsk.TrashFile -> AlertDialog(
            onDismissRequest = onDismiss,
            title = { Text(stringResource(R.string.mexerica_drive_trash_title, ask.file.name)) },
            text = { Column { Text(stringResource(R.string.mexerica_drive_trash_body)); Problem(problem) } },
            confirmButton = {
                Button(onClick = { run { api.trash(ask.file.id) } }, enabled = !busy, modifier = Modifier.testTag("mexerica-folders-confirm"),
                    colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.error)) {
                    Text(stringResource(R.string.mexerica_files_move_to_trash))
                }
            },
            dismissButton = { Cancel(onDismiss) },
        )
        is FolderAsk.ArchiveDocument -> AlertDialog(
            onDismissRequest = onDismiss,
            title = { Text(stringResource(R.string.mexerica_drive_archive_title)) },
            text = { Column { Text(ask.document.title); Text(stringResource(R.string.mexerica_drive_archive_body)); Problem(problem) } },
            confirmButton = {
                Button(onClick = { run { api.setArchived(ask.document.id, true) } }, enabled = !busy,
                    modifier = Modifier.testTag("mexerica-folders-confirm")) { Text(stringResource(R.string.mexerica_drive_archive)) }
            },
            dismissButton = { Cancel(onDismiss) },
        )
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
    onDismiss: () -> Unit, valid: (String) -> String? = ::validName, onName: (String) -> Unit,
) {
    var typed by remember { mutableStateOf(initial) }
    val name = valid(typed)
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

/** Picks the folder for everything in [asks]; "Move here" waits for one that takes them all. */
@Composable
internal fun MoveDialog(
    api: BotStorageApi, title: String, asks: List<FolderAsk>, known: List<String>, busy: Boolean, refused: Int?, onDismiss: () -> Unit,
    onMove: (String) -> Unit,
) {
    val context = LocalContext.current
    val drive = api.drive != null
    val top = if (drive) "" else if (asks.any { it is FolderAsk.MoveFolder }) FOLDER_ROOT else null
    val moved = asks.mapNotNull { (it as? FolderAsk.MoveFolder)?.path }
    val path = { at: String -> if (drive) drivePath(context, at) else folderPath(context, at) }
    var here by remember { mutableStateOf(top) }
    var folders by remember { mutableStateOf<List<String>?>(null) }
    var failed by remember { mutableStateOf(false) }
    LaunchedEffect(here) {
        folders = null
        failed = false
        val at = here
        folders = if (at == null) BOT_FOLDERS else runCatching { (api.list(at).folders + foldersIn(known, at)).distinct().map { pathIn(at, it) } }
            .onFailure { failed = true }.getOrDefault(emptyList())
    }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(title) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState())) {
                here?.let { at ->
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        if (at != top) TextButton(onClick = { here = parentOf(at).ifEmpty { top } }) { Text(stringResource(R.string.mexerica_files_back)) }
                        Text(path(at), style = MaterialTheme.typography.bodySmall)
                    }
                }
                if (folders == null) CircularProgressIndicator(Modifier.size(24.dp))
                folders.orEmpty().filter { it !in moved }.forEach { path ->
                    ItemRow(Icons.Outlined.Folder, if (drive || '/' in path) nameOf(path) else folderPath(context, path), null, !busy, emptyList()) {
                        here = path
                    }
                }
                Problem(if (failed) R.string.mexerica_files_failed_load else refused)
            }
        },
        confirmButton = {
            Button(onClick = { here?.let(onMove) }, enabled = !busy && asks.all { canMoveTo(it, here, drive) }, modifier = Modifier.testTag("mexerica-folders-confirm")) {
                Text(stringResource(R.string.mexerica_folders_move_here))
            }
        },
        dismissButton = { Cancel(onDismiss) },
    )
}

@Composable
internal fun Cancel(onDismiss: () -> Unit) = TextButton(onClick = onDismiss) { Text(stringResource(R.string.mexerica_files_cancel)) }

@Composable
internal fun Problem(message: Int?) {
    if (message != null) Text(stringResource(message), Modifier.padding(top = 6.dp), color = MaterialTheme.colorScheme.error,
        style = MaterialTheme.typography.bodySmall)
}
