package ai.nuphos.android.mexerica.files

import ai.nuphos.android.R
import ai.nuphos.android.ui.profile.PushedPage
import android.text.format.Formatter
import androidx.compose.foundation.ScrollState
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
import androidx.compose.ui.platform.LocalResources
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

/** Where a link leaves the person in the Drive. */
internal class DriveStart(val scope: DriveScope, val folder: String = "", val document: String? = null, val file: StoredFile? = null)

/** The personal and the team Drive (MEP-1833), with the folders and actions of the computer. */
@Composable
fun MexericaDrivePage(token: String, teamId: String, userId: String, capabilities: StorageCapabilities, onBack: () -> Unit) = key(token, teamId) {
    DrivePage({ scope -> BotStorageApi(token, teamId, "", drive = scope) }, userId, capabilities, onBack = onBack)
}

@Composable
internal fun DrivePage(
    apiFor: (DriveScope) -> BotStorageApi, userId: String, capabilities: StorageCapabilities, start: DriveStart? = null, onBack: () -> Unit,
) {
    var scope by rememberSaveable { mutableStateOf(start?.scope ?: DriveScope.PERSONAL) }
    var view by rememberSaveable { mutableStateOf(DriveView.ACTIVE) }
    var folder by rememberSaveable { mutableStateOf(start?.folder.orEmpty()) }
    var opened by rememberSaveable { mutableStateOf(start?.document) }
    var order by rememberSaveable { mutableStateOf(DriveOrder.NAME) }
    val details = remember { mutableStateOf<DriveRow?>(start?.file?.let { DriveRow.File(it) }) }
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
        DriveFolder(api, DrivePlace(scope, view, folder), loaded, details, order, userId, capabilities, scroll,
            onOrder = { order = it }, onFolder = { folder = it }, onOpen = { opened = it }) {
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
        }
    }
}

@Composable
private fun DriveFolder(
    api: BotStorageApi, place: DrivePlace, held: MutableState<DriveLoaded?>, details: MutableState<DriveRow?>, order: DriveOrder,
    userId: String, capabilities: StorageCapabilities, scroll: ScrollState,
    onOrder: (DriveOrder) -> Unit, onFolder: (String) -> Unit, onOpen: (String) -> Unit, header: @Composable () -> Unit,
) {
    val context = LocalContext.current
    val resources = LocalResources.current
    val work = rememberCoroutineScope()
    var loaded by held
    var version by remember { mutableIntStateOf(0) }
    var busy by remember { mutableStateOf(false) }
    var failed by remember(place) { mutableStateOf<Int?>(null) }
    var asked by remember(place) { mutableStateOf<FolderAsk?>(null) }
    var creating by remember(place) { mutableStateOf(false) }
    var picked by rememberSaveable(place.scope, place.view, place.folder) { mutableStateOf(ArrayList<String>()) }
    var moving by remember(place) { mutableStateOf(false) }
    var notMoved by remember(place) { mutableStateOf<Pair<String, Int>?>(null) }
    var grid by remember { mutableStateOf(drivePreferences(context).getBoolean(DRIVE_GRID_KEY, true)) }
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
    val rows = data?.let { driveRows(it.documents.orEmpty(), it.listing, place.scope, place.folder, archived = place.view == DriveView.ARCHIVED) }
    val canWrite = data?.listing?.canWrite == true
    val holdsFolders = active && canHoldFolders(place.folder, canWrite, capabilities, drive = true)
    val all = rows?.all(place.folder).orEmpty()
    val orders = offeredOrders(all)
    val shownOrder = order.takeIf { it in orders } ?: DriveOrder.NAME
    fun locked(row: DriveRow) =
        active && row is DriveRow.Folder && isLockedFolder(botSpace = false, place.folder, row.name, data?.listing?.lockedFolders)
    val movable = if (!active) emptyMap() else all.mapNotNull { row ->
        selectableMove(row, userId, canWrite, holdsFolders, locked(row))?.let { row.key to it }
    }.toMap()
    val selected = picked.filter { it in movable }
    val selecting = selected.isNotEmpty()
    fun toggle(key: String) {
        if (!busy && key in movable) picked = ArrayList(if (key in picked) picked - key else picked + key)
    }

    fun moveSelected(to: String) {
        if (busy) return
        val entries = all.filter { it.key in selected }.map { it to movable.getValue(it.key) }
        moving = false
        busy = true
        notMoved = null
        work.launch {
            val stayed = moveEach(entries) { api.move(it.second, to) }
            picked = ArrayList(stayed.map { it.first.first.key })
            stayed.firstOrNull()?.let { (_, failure) ->
                notMoved = notMovedNames(stayed.map { it.first.first.name }) { resources.getString(R.string.mexerica_drive_more_names, it) } to
                    (folderRefusal(failure) ?: R.string.mexerica_drive_failed_change)
            }
            busy = false
            version++
        }
    }

    fun actions(row: DriveRow): List<ItemAction> = buildList {
        if (row.key in movable) add(ItemAction(R.string.mexerica_drive_select) { toggle(row.key) })
        add(ItemAction(R.string.mexerica_drive_details) { details.value = row })
        val teamId = api.teamId
        if (teamId != null && !inTrash && (row as? DriveRow.File)?.file?.ready != false) add(ItemAction(R.string.chat_share_copy_link) {
            copyDriveLink(context, DriveLink.of(teamId, row, place.scope, userId, data?.listing?.fileLinks == true))
        })
        when (row) {
            is DriveRow.Folder -> if (holdsFolders && !locked(row)) {
                add(ItemAction(R.string.mexerica_home_rename) { asked = FolderAsk.RenameFolder(row.path) })
                add(ItemAction(R.string.composer_move) { asked = FolderAsk.MoveFolder(row.path) })
                add(ItemAction(R.string.mexerica_home_delete, danger = true) { asked = FolderAsk.DeleteFolder(row.path) })
            }
            is DriveRow.Document -> {
                val document = row.entry
                val shared = document.sharedWith(userId)
                if (document.canEdit && !document.archived) {
                    add(ItemAction(R.string.mexerica_home_rename) { asked = FolderAsk.RenameDocument(document) })
                    if (!shared) add(ItemAction(R.string.composer_move) { asked = FolderAsk.MoveDocument(document) })
                }
                if (document.canManage) add(
                    if (document.archived) ItemAction(R.string.mexerica_files_restore) { change { api.setArchived(document.id, false) } }
                    else ItemAction(R.string.mexerica_drive_archive) { asked = FolderAsk.ArchiveDocument(document) })
            }
            is DriveRow.File -> if (!inTrash) {
                if (row.file.ready) add(ItemAction(R.string.mexerica_files_download) { transfers.download(row.file) })
                if (canWrite) {
                    add(ItemAction(R.string.mexerica_home_rename) { asked = FolderAsk.RenameFile(row.file) })
                    add(ItemAction(R.string.composer_move) { asked = FolderAsk.MoveFile(row.file) })
                    add(ItemAction(R.string.mexerica_files_move_to_trash, danger = true) { asked = FolderAsk.TrashFile(row.file) })
                }
            }
        }
    }

    fun open(row: DriveRow) = when (row) {
        is DriveRow.Folder -> onFolder(row.path)
        is DriveRow.Document -> onOpen(row.entry.id)
        is DriveRow.File -> details.value = row
    }

    val sharedWithMe = stringResource(R.string.mexerica_drive_shared)
    fun summary(row: DriveRow): String? = when (row) {
        is DriveRow.Folder -> null
        is DriveRow.Document -> listOfNotNull(sharedWithMe.takeIf { row.entry.sharedWith(userId) }, shortDate(row.entry.updatedAt))
            .joinToString(" · ")
        is DriveRow.File -> listOfNotNull(
            Formatter.formatShortFileSize(context, row.file.size),
            drivePath(context, row.file.folder).takeIf { inTrash },
            row.file.purgeAfter?.takeIf { inTrash }?.let { resources.getString(R.string.mexerica_files_purge_on, shortDate(it)) },
            resources.getString(R.string.mexerica_files_not_available).takeIf { !row.file.ready },
            row.file.updatedAt?.takeIf { !inTrash }?.let(::shortDate),
        ).joinToString(" · ")
    }

    Column(Modifier.fillMaxSize().testTag("mexerica-drive")) {
        Column(
            Modifier.weight(1f).fillMaxWidth().verticalScroll(scroll).navigationBarsPadding().padding(horizontal = 16.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            header()
            if (data == null) {
                CircularProgressIndicator(Modifier.padding(16.dp))
                return@Column
            }
            if (data.failed) ErrorRow(R.string.mexerica_drive_failed_load) { version++ }
            failed?.let { Problem(it) }
            if (active && canWrite && !selecting) {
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
            DriveToolbar(shownOrder, orders, grid, onOrder) {
                grid = it
                drivePreferences(context).edit().putBoolean(DRIVE_GRID_KEY, it).apply()
            }
            DriveCells(sortRows(all, shownOrder).map { row ->
                DriveCell(
                    row, summary(row), actions(row), locked(row),
                    picked = (row.key in selected).takeIf { selecting }, selectable = row.key in movable,
                    onClick = { if (selecting) toggle(row.key) else open(row) },
                    onLongClick = { toggle(row.key) }.takeIf { row.key in movable },
                    footer = (row as? DriveRow.File)?.takeIf { inTrash && canWrite }?.let { trashed ->
                        @Composable {
                            TextButton(onClick = { change { api.restore(trashed.file.id) } }, enabled = !busy) {
                                Text(stringResource(R.string.mexerica_files_restore))
                            }
                        }
                    },
                )
            }, grid, !busy)
            if (!data.failed && all.isEmpty()) Text(
                stringResource(if (inTrash) R.string.mexerica_files_trash_empty else R.string.mexerica_files_folder_empty),
                style = MaterialTheme.typography.bodySmall, modifier = Modifier.testTag("mexerica-drive-empty"),
            )
        }
        notMoved?.let { (names, reason) ->
            Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp).testTag("mexerica-drive-not-moved")) {
                Text(names, color = MaterialTheme.colorScheme.error)
                Problem(reason)
            }
        }
        if (selecting) DriveSelectionBar(selected.size, busy, onMove = { moving = true }) { picked = ArrayList() }
    }
    if (data == null) return

    val known = data.documents.orEmpty().filter { it.scope == place.scope.id && !it.archived && !it.sharedWith(userId) }.map { it.folder }
    asked?.let { ask ->
        FolderDialog(api, ask, rows?.folders.orEmpty(), onDone = { asked = null; version++ }, onDismiss = { asked = null }, known = known)
    }
    if (moving && selecting) MoveDialog(api, stringResource(R.string.composer_move), selected.map(movable::getValue), known, busy, null,
        onDismiss = { moving = false }, onMove = ::moveSelected)
    if (creating) NewDocumentDialog(api, place.folder, onCreated = { creating = false; onOpen(it) }) { creating = false }
    details.value?.let { row ->
        val button: Pair<Int, () -> Unit>? = when (row) {
            is DriveRow.Folder -> R.string.mexerica_drive_open_folder to { onFolder(row.path) }
            is DriveRow.Document -> R.string.mexerica_drive_open to { onOpen(row.entry.id) }
            is DriveRow.File -> (R.string.mexerica_files_download to { transfers.download(row.file) }).takeIf { row.file.ready && !inTrash }
        }
        val scopeName = stringResource(if (place.scope == DriveScope.PERSONAL) R.string.mexerica_drive_personal else R.string.mexerica_drive_team)
        val about = DriveAbout(userId, scopeName, when (row) {
            is DriveRow.Folder -> parentOf(row.path)
            is DriveRow.Document -> row.entry.folder
            is DriveRow.File -> row.file.folder
        })
        DriveDetails(
            row, about,
            contents = { path ->
                val archived = place.view == DriveView.ARCHIVED
                val listing = if (archived) null else api.list(path)
                sortRows(driveRows(data.documents.orEmpty(), listing, place.scope, path, archived).all(path), DriveOrder.NAME)
            },
            button = button?.let { (label, action) -> label to { details.value = null; action() } },
        ) { details.value = null }
    }
}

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
