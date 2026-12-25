package ai.nuphos.android.mexerica.files

import ai.nuphos.android.R
import ai.nuphos.android.ui.profile.PushedPage
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.Description
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch

internal enum class DriveView(val label: Int) {
    ACTIVE(R.string.mexerica_drive_active), ARCHIVED(R.string.mexerica_drive_archived), TRASH(R.string.mexerica_files_trash)
}

private data class DrivePlace(val scope: DriveScope, val view: DriveView, val folder: String)

/** What was read of one place; a part that failed is null and the rest still shows. */
private class DriveLoaded(val place: DrivePlace, val documents: List<DriveEntry>?, val listing: FileListing?, val failed: Boolean)

/** The personal and the team Drive (MEP-1833), with the folders and actions of the computer. */
@Composable
fun MexericaDrivePage(token: String, teamId: String, userId: String, capabilities: StorageCapabilities, onBack: () -> Unit) = key(token, teamId) {
    DrivePage({ scope -> BotStorageApi(token, teamId, "", drive = scope) }, userId, capabilities, onBack)
}

@Composable
internal fun DrivePage(apiFor: (DriveScope) -> BotStorageApi, userId: String, capabilities: StorageCapabilities, onBack: () -> Unit) {
    var scope by rememberSaveable { mutableStateOf(DriveScope.PERSONAL) }
    var view by rememberSaveable { mutableStateOf(DriveView.ACTIVE) }
    var folder by rememberSaveable { mutableStateOf("") }
    var opened by rememberSaveable { mutableStateOf<String?>(null) }
    val api = remember(scope) { apiFor(scope) }
    val scroll = rememberScrollState()
    val loaded = remember { mutableStateOf<DriveLoaded?>(null) }

    opened?.let { id ->
        DriveDocumentPage(api, id) { opened = null }
        return
    }
    PushedPage(
        title = stringResource(R.string.mexerica_drive_title),
        onBack = { if (folder.isEmpty()) onBack() else folder = parentOf(folder) },
        titleTag = "mexerica-drive-title",
    ) {
        Column(
            Modifier.fillMaxSize().verticalScroll(scroll).navigationBarsPadding().padding(horizontal = 16.dp, vertical = 8.dp)
                .testTag("mexerica-drive"),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                DriveScope.entries.forEach { choice ->
                    FilterChip(selected = scope == choice, onClick = { scope = choice; folder = "" }, modifier = Modifier.testTag("mexerica-drive-${choice.id}"),
                        label = { Text(stringResource(if (choice == DriveScope.PERSONAL) R.string.mexerica_drive_personal else R.string.mexerica_drive_team)) })
                }
            }
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                DriveView.entries.forEach { choice ->
                    FilterChip(selected = view == choice, onClick = { view = choice; folder = "" }, label = { Text(stringResource(choice.label)) },
                        modifier = Modifier.testTag("mexerica-drive-view-${choice.name.lowercase()}"))
                }
            }
            DriveFolder(api, DrivePlace(scope, view, folder), loaded, userId, capabilities, onFolder = { folder = it }, onOpen = { opened = it })
        }
    }
}

@Composable
private fun DriveFolder(
    api: BotStorageApi, place: DrivePlace, held: MutableState<DriveLoaded?>, userId: String, capabilities: StorageCapabilities,
    onFolder: (String) -> Unit, onOpen: (String) -> Unit,
) {
    val context = LocalContext.current
    val work = rememberCoroutineScope()
    var loaded by held
    var version by remember { mutableIntStateOf(0) }
    var busy by remember { mutableStateOf(false) }
    var failed by remember(place) { mutableStateOf<Int?>(null) }
    var asked by remember(place) { mutableStateOf<FolderAsk?>(null) }
    var creating by remember(place) { mutableStateOf(false) }
    val active = place.view == DriveView.ACTIVE
    val inTrash = place.view == DriveView.TRASH

    LaunchedEffect(place, version) {
        loaded = coroutineScope {
            val documents = async { if (inTrash) Result.success(emptyList()) else runCatching { api.documents() } }
            val listing = async {
                when (place.view) {
                    DriveView.ACTIVE -> runCatching { api.list(place.folder) }
                    DriveView.TRASH -> runCatching { api.trashList() }
                    DriveView.ARCHIVED -> Result.success(null)
                }
            }
            val (read, files) = documents.await() to listing.await()
            DriveLoaded(place, read.getOrNull(), files.getOrNull(), read.isFailure || files.isFailure)
        }
    }

    fun change(action: suspend () -> Unit) {
        if (busy) return
        busy = true
        failed = null
        work.launch {
            runCatching { action() }.onFailure { failed = folderRefusal(it) ?: R.string.mexerica_drive_failed_change }
            busy = false
            version++
        }
    }

    val transfers = rememberFileTransfers(api, place.folder.takeIf { active }, onStart = { failed = null }, onFail = {
        failed = if (StorageProblem.of(it) == StorageProblem.COMPUTER_OFF) R.string.mexerica_drive_host_offline else R.string.mexerica_files_failed_download
    }, onUploaded = { version++ })
    val data = loaded?.takeIf { it.place == place }
    if (data == null) {
        CircularProgressIndicator(Modifier.padding(16.dp))
        return
    }
    val rows = driveRows(data.documents.orEmpty(), data.listing, place.scope, place.folder, archived = place.view == DriveView.ARCHIVED)
    val canWrite = data.listing?.canWrite == true
    val holdsFolders = active && canHoldFolders(place.folder, canWrite, capabilities, drive = true)

    if (data.failed) ErrorRow(R.string.mexerica_drive_failed_load) { version++ }
    failed?.let { Problem(it) }
    if (active && canWrite) {
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Button(onClick = { creating = true }, enabled = !busy, modifier = Modifier.heightIn(min = 48.dp).testTag("mexerica-drive-new-document")) {
                Icon(Icons.Outlined.Add, null, Modifier.size(18.dp))
                Text(stringResource(R.string.mexerica_drive_new_document), Modifier.padding(start = 8.dp))
            }
            if (holdsFolders) NewFolderButton(!busy) { asked = FolderAsk.Create(place.folder) }
            UploadRow(transfers.uploading, busy, transfers.upload)
        }
        transfers.refused?.let { RefusalNote(R.string.mexerica_files_upload_failed, it) }
    }
    if (place.folder.isNotEmpty()) TextButton(onClick = { onFolder(parentOf(place.folder)) }, modifier = Modifier.testTag("mexerica-drive-up")) {
        Text(stringResource(R.string.mexerica_files_back) + " · " + drivePath(context, place.folder))
    }
    rows.folders.forEach { name ->
        val path = pathIn(place.folder, name)
        FolderRow(path, !busy, onOpen = { onFolder(path) }, onAsk = if (holdsFolders) ({ asked = it }) else null,
            locked = active && isLockedFolder(botSpace = false, place.folder, name, data.listing?.lockedFolders))
    }
    rows.documents.forEach { document ->
        DocumentRow(document, document.sharedWith(userId), !busy, onOpen = { onOpen(document.id) }, onAsk = { asked = it },
            onRestore = { change { api.setArchived(document.id, false) } })
    }
    rows.files.forEach { file ->
        FileRow(context, file, inTrash, canWrite, busy,
            onDownload = { transfers.download(file) },
            onTrash = { asked = FolderAsk.TrashFile(file) },
            onAsk = { asked = it },
            onRestore = { change { api.restore(file.id) } },
            onDelete = null,
            path = { drivePath(context, it) })
    }
    if (!data.failed && rows.folders.isEmpty() && rows.documents.isEmpty() && rows.files.isEmpty()) Text(
        stringResource(if (inTrash) R.string.mexerica_files_trash_empty else R.string.mexerica_files_folder_empty),
        style = MaterialTheme.typography.bodySmall, modifier = Modifier.testTag("mexerica-drive-empty"),
    )

    asked?.let { ask ->
        FolderDialog(api, ask, rows.folders, onDone = { asked = null; version++ }, onDismiss = { asked = null },
            known = data.documents.orEmpty().filter { it.scope == place.scope.id && !it.archived && !it.sharedWith(userId) }.map { it.folder })
    }
    if (creating) NewDocumentDialog(api, place.folder, onCreated = { creating = false; onOpen(it) }) { creating = false }
}

/** A document in its folder, with only what this person may do to it. */
@Composable
private fun DocumentRow(
    document: DriveEntry, shared: Boolean, enabled: Boolean, onOpen: () -> Unit, onAsk: (FolderAsk) -> Unit, onRestore: () -> Unit,
) = ItemRow(
    Icons.Outlined.Description, document.title,
    listOfNotNull(if (shared) stringResource(R.string.mexerica_drive_shared) else null, shortDate(document.updatedAt)).joinToString(" · "),
    enabled, modifier = Modifier.testTag("mexerica-drive-document"), onOpen = onOpen, actions = buildList {
        if (document.canEdit && !document.archived) {
            add(ItemAction(R.string.mexerica_home_rename) { onAsk(FolderAsk.RenameDocument(document)) })
            if (!shared) add(ItemAction(R.string.composer_move) { onAsk(FolderAsk.MoveDocument(document)) })
        }
        if (document.canManage) add(
            if (document.archived) ItemAction(R.string.mexerica_files_restore, onClick = onRestore)
            else ItemAction(R.string.mexerica_drive_archive) { onAsk(FolderAsk.ArchiveDocument(document)) })
    })

/** The title of a new document. When the server asks which computer keeps it, the choice shows and the title stays. */
@Composable
private fun NewDocumentDialog(api: BotStorageApi, folder: String, onCreated: (String) -> Unit, onDismiss: () -> Unit) {
    val work = rememberCoroutineScope()
    var typed by remember { mutableStateOf("") }
    var hosts by remember { mutableStateOf<List<DriveHost>?>(null) }
    var host by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    var problem by remember { mutableStateOf<Int?>(null) }
    val title = validTitle(typed)

    fun create() {
        if (busy || title == null) return
        busy = true
        problem = null
        work.launch {
            runCatching { api.createDocument(folder, title, host) }.onSuccess { onCreated(it.entry.id) }.onFailure { failure ->
                problem = folderRefusal(failure) ?: R.string.mexerica_drive_failed_create
                if ((failure as? BotStorageApi.Failed)?.code == "drive_choose_host") {
                    host = null
                    hosts = runCatching { api.documentHosts() }.getOrNull()
                }
            }
            busy = false
        }
    }
    AlertDialog(
        onDismissRequest = { if (!busy) onDismiss() },
        title = { Text(stringResource(R.string.mexerica_drive_new_document)) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState())) {
                OutlinedTextField(typed, { typed = it }, label = { Text(stringResource(R.string.mexerica_drive_document_title)) }, singleLine = true,
                    enabled = !busy, modifier = Modifier.fillMaxWidth().testTag("mexerica-drive-name"))
                Problem(problem)
                hosts?.forEach { choice ->
                    val ready = choice.state == "ready"
                    Row(
                        Modifier.fillMaxWidth().heightIn(min = 48.dp)
                            .selectable(selected = host == choice.id, enabled = ready && !busy, role = Role.RadioButton) { host = choice.id },
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        RadioButton(selected = host == choice.id, onClick = null, enabled = ready)
                        Text(when (choice.state) {
                            "ready" -> choice.label
                            "outdated" -> stringResource(R.string.mexerica_drive_host_needs_update, choice.label)
                            else -> stringResource(R.string.mexerica_drive_host_off, choice.label)
                        }, Modifier.padding(start = 8.dp))
                    }
                }
            }
        },
        confirmButton = {
            Button(onClick = ::create, enabled = !busy && title != null && (hosts == null || host != null), modifier = Modifier.testTag("mexerica-drive-create")) {
                Text(stringResource(R.string.mexerica_home_create))
            }
        },
        dismissButton = { Cancel(onDismiss) },
    )
}
