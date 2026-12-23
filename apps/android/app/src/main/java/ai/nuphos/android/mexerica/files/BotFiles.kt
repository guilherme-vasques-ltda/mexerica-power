package ai.nuphos.android.mexerica.files

import ai.nuphos.android.R
import ai.nuphos.android.ui.chat.SummaryCard
import android.content.Context
import android.text.format.Formatter
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.UploadFile
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.SheetValue
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.async
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** Where the person is in a Bot's space: a folder, or null for the trash. */
private typealias Place = String?

/**
 * The "Files" entry of a Bot's details (MEP-180). Shown only when the server announces bot files and
 * the Bot's own space answers: an old server, or a Bot that is not the person's, shows nothing.
 */
@Composable
fun BotFilesEntry(token: String, teamId: String, bot: String) {
    var shown by remember(token, bot) { mutableStateOf<Pair<StorageCapabilities, SpaceUsage>?>(null) }
    var pending by remember(token, bot) { mutableIntStateOf(0) }
    var open by rememberSaveable { mutableStateOf(false) }
    var version by remember { mutableIntStateOf(0) }
    LaunchedEffect(token, bot, version) {
        val capabilities = BotStorageApi.capabilities(token)
        if (!capabilities.botStorage) { shown = null; return@LaunchedEffect }
        val api = BotStorageApi(token, teamId, bot)
        shown = runCatching { capabilities to api.usage() }.getOrNull()
        pending = runCatching { api.deletions().size }.getOrDefault(0)
    }
    val (capabilities, usage) = shown ?: return
    val context = LocalContext.current
    SummaryCard {
        Text(stringResource(R.string.mexerica_files_title), style = MaterialTheme.typography.titleMedium)
        Row(Modifier.fillMaxWidth().clickable { open = true }.padding(vertical = 6.dp).testTag("mexerica-files-entry"),
            verticalAlignment = Alignment.CenterVertically) {
            Text(stringResource(R.string.mexerica_files_open), Modifier.weight(1f))
            Text(size(context, usage.bytes), style = MaterialTheme.typography.bodySmall)
        }
        if (pending > 0) Text(stringResource(R.string.mexerica_files_deletion_title),
            Modifier.fillMaxWidth().clickable { open = true }.padding(vertical = 6.dp),
            color = MaterialTheme.colorScheme.error)
    }
    if (open) BotFilesSheet(BotStorageApi(token, teamId, bot), token, capabilities) { open = false; version++ }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun BotFilesSheet(api: BotStorageApi, token: String, capabilities: StorageCapabilities, onDismiss: () -> Unit) {
    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = rememberBottomSheetState(SheetValue.Hidden, setOf(SheetValue.Hidden, SheetValue.Expanded))) {
        var storagePage by rememberSaveable { mutableStateOf(false) }
        if (storagePage) MyStoragePage(api, Modifier.fillMaxHeight().padding(horizontal = 20.dp)) { storagePage = false }
        else Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 20.dp, vertical = 12.dp)
            .testTag("mexerica-files")) {
            BotFilesView(api, token, capabilities) { storagePage = true }
        }
    }
}

private class Loaded(
    val usage: SpaceUsage,
    val quota: StorageQuota?,
    val deletions: List<DeletionRequest>,
    val known: List<StoredFile>,
    val listing: FileListing,
)

internal sealed interface Confirm {
    data class File(val file: StoredFile) : Confirm
    data class Deletion(val request: DeletionRequest) : Confirm
    data class Trash(val snapshot: TrashSnapshot) : Confirm
}

@Composable
private fun BotFilesView(api: BotStorageApi, token: String, capabilities: StorageCapabilities, onConnectStorage: () -> Unit) {
    val context = LocalContext.current
    val resources = LocalResources.current
    val scope = rememberCoroutineScope()
    var place by remember { mutableStateOf<Place>(BOT_FOLDERS.first()) }
    var loaded by remember { mutableStateOf<Loaded?>(null) }
    var failed by remember { mutableStateOf<Int?>(null) }
    var busy by remember { mutableStateOf(false) }
    var version by remember { mutableIntStateOf(0) }
    var confirm by remember { mutableStateOf<Confirm?>(null) }
    var downloading by rememberSaveable(stateSaver = StoredFileSaver) { mutableStateOf<StoredFile?>(null) }
    var computerOff by remember { mutableStateOf(false) }
    var uploading by remember { mutableStateOf<String?>(null) }
    var asked by remember { mutableStateOf<FolderAsk?>(null) }
    var uploadRefused by remember { mutableStateOf<Refusal?>(null) }

    /** A computer that is off (S11) is told as such; anything else is [otherwise]. */
    fun fail(failure: Throwable, otherwise: Int) {
        if (capabilities.device && StorageProblem.of(failure) == StorageProblem.COMPUTER_OFF) computerOff = true else failed = otherwise
    }

    LaunchedEffect(place, version) {
        failed = null
        loaded = runCatching {
            coroutineScope {
                val usage = async { api.usage() }
                val quota = async { BotStorageApi.quota(token, capabilities) }
                val deletions = async { api.deletions() }
                val folders = BOT_FOLDERS.map { async { runCatching { api.list(it).files }.getOrDefault(emptyList()) } }
                val trash = async { runCatching { api.trashList().files }.getOrDefault(emptyList()) }
                val here = place
                val listing = async { if (here == null) api.trashList() else api.list(here) }
                Loaded(usage.await(), quota.await(), deletions.await(), folders.awaitAll().flatten() + trash.await(), listing.await())
            }
        }.onFailure { failed = R.string.mexerica_files_failed_load }.getOrNull() ?: loaded
    }

    fun change(action: suspend () -> Unit) {
        if (busy) return
        busy = true
        computerOff = false
        scope.launch {
            runCatching { action() }.onFailure { fail(it, R.string.mexerica_files_failed_change) }
            busy = false
            version++
        }
    }

    val saver = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/octet-stream")) { uri ->
        val pending = downloading
        downloading = null
        onPicked(pending, uri,
            discard = { android.provider.DocumentsContract.deleteDocument(context.contentResolver, it) },
            save = { file, picked ->
                computerOff = false
                scope.launch {
                    val saved = runCatching {
                        api.saveTo(file, context.cacheDir,
                            openDestination = { context.contentResolver.openOutputStream(picked, "wt") },
                            discardDestination = { android.provider.DocumentsContract.deleteDocument(context.contentResolver, picked) })
                    }
                    if (saved.isFailure) {
                        fail(saved.exceptionOrNull()!!, R.string.mexerica_files_failed_download)
                    } else {
                        android.widget.Toast.makeText(context, R.string.mexerica_files_saved, android.widget.Toast.LENGTH_SHORT).show()
                    }
                }
            })
    }

    val picker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        val folder = place
        if (uri == null || folder == null || uploading != null) return@rememberLauncherForActivityResult
        uploadRefused = null
        scope.launch {
            val picked = withContext(Dispatchers.IO) { runCatching { pickedFile(context.contentResolver, uri) }.getOrNull() }
            if (picked == null) { uploadRefused = Refusal(null); return@launch }
            uploading = picked.name
            runCatching { api.upload(folder, picked.name, picked.size, picked.type) { context.contentResolver.openInputStream(uri) } }
                .onSuccess {
                    android.widget.Toast.makeText(context, resources.getString(R.string.mexerica_files_uploaded, picked.name),
                        android.widget.Toast.LENGTH_SHORT).show()
                }
                .onFailure { uploadRefused = Refusal(refusalText(it)) }
            uploading = null
            version++
        }
    }

    Text(stringResource(R.string.mexerica_files_title), style = MaterialTheme.typography.titleLarge)
    val data = loaded
    if (data == null) {
        if (failed != null) ErrorRow(failed!!) { version++ } else CircularProgressIndicator(Modifier.padding(16.dp))
        return
    }
    Column(verticalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.padding(top = 8.dp)) {
        failed?.let { ErrorRow(it) { version++ } }
        UsageBar(context, if (capabilities.quota) data.quota else null, data.usage)
        if (computerOff) ComputerOffNote()
        if (capabilities.backup) BackupSection(api, onSaved = { version++ }, onOpen = { place = it; version++ })
        if (capabilities.move) MoveSection(api, onConnect = if (capabilities.s3) onConnectStorage else null)
        data.deletions.forEach { request ->
            DeletionCard(context, request, data.known, busy,
                onConfirm = { confirm = Confirm.Deletion(request) },
                onDecline = { change { api.dismissDeletion(request.id) } })
        }
        Biggest(context, data.usage, data.known)
        FolderTabs(context, place, data.usage) { place = it }
        val holdsFolders = canHoldFolders(place, data.listing.canWrite, capabilities)
        if (canUpload(place, data.listing.canWrite)) UploadRow(uploading, busy) { picker.launch(arrayOf("*/*")) }
        if (holdsFolders) NewFolderButton(!busy) { place?.let { asked = FolderAsk.Create(it) } }
        uploadRefused?.let { RefusalNote(R.string.mexerica_files_upload_failed, it) }
        val inTrash = place == null
        if (inTrash) {
            Text(stringResource(R.string.mexerica_files_trash_note), style = MaterialTheme.typography.bodySmall)
            if (data.listing.files.isNotEmpty()) OutlinedButton(
                onClick = { confirm = Confirm.Trash(data.listing.trashSnapshot()) },
                enabled = !busy, modifier = Modifier.testTag("mexerica-files-empty-trash"),
            ) { Text(stringResource(R.string.mexerica_files_empty_trash)) }
        }
        val here = place
        if (here != null && here.contains('/')) TextButton(onClick = { place = here.substringBeforeLast('/') }) {
            Text(stringResource(R.string.mexerica_files_back) + " · " + folderPath(context, here))
        }
        if (here != null) data.listing.folders.forEach { name ->
            FolderRow("$here/$name", !busy, onOpen = { place = "$here/$name" }, onAsk = if (holdsFolders) ({ asked = it }) else null)
        }
        data.listing.files.forEach { file ->
            FileRow(context, file, inTrash, data.listing.canWrite, busy,
                onDownload = { downloading = file; saver.launch(safeName(file.name)) },
                onTrash = { change { api.trash(file.id) } },
                onAsk = { asked = it },
                onRestore = { change { api.restore(file.id) } },
                onDelete = { confirm = Confirm.File(file) })
        }
        if (data.listing.files.isEmpty() && data.listing.folders.isEmpty()) Text(
            stringResource(if (inTrash) R.string.mexerica_files_trash_empty else R.string.mexerica_files_folder_empty),
            style = MaterialTheme.typography.bodySmall,
        )
    }

    asked?.let { ask ->
        FolderDialog(api, ask, data.listing.folders, onDone = { asked = null; version++ }, onDismiss = { asked = null })
    }
    confirm?.let { asked ->
        val (title, body) = confirmWords(asked, wording(context))
        AlertDialog(
            onDismissRequest = { confirm = null },
            title = { Text(title) },
            text = { Text(body) },
            confirmButton = {
                Button(
                    onClick = {
                        confirm = null
                        change {
                            when (asked) {
                                is Confirm.File -> api.delete(asked.file.id)
                                is Confirm.Deletion -> api.confirmDeletion(asked.request.id)
                                is Confirm.Trash -> api.emptyTrash(asked.snapshot)
                            }
                        }
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.error),
                    modifier = Modifier.testTag("mexerica-files-confirm"),
                ) { Text(stringResource(R.string.mexerica_files_delete_for_good)) }
            },
            dismissButton = { TextButton(onClick = { confirm = null }) { Text(stringResource(R.string.mexerica_files_cancel)) } },
        )
    }
}

/** "Upload file" in an open folder, busy with the file's name while it goes. */
@Composable
internal fun UploadRow(uploading: String?, busy: Boolean, onUpload: () -> Unit) = Row(
    verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp),
) {
    OutlinedButton(onClick = onUpload, enabled = uploading == null && !busy,
        modifier = Modifier.heightIn(min = 48.dp).testTag("mexerica-files-upload")) {
        Icon(Icons.Outlined.UploadFile, null, Modifier.size(18.dp))
        Text(stringResource(R.string.mexerica_files_upload), Modifier.padding(start = 8.dp))
    }
    if (uploading != null) {
        CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 2.dp)
        Text(stringResource(R.string.mexerica_files_uploading, uploading), style = MaterialTheme.typography.bodySmall,
            maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
    }
}

@Composable
private fun ErrorRow(message: Int, retry: () -> Unit) = Row(verticalAlignment = Alignment.CenterVertically) {
    Text(stringResource(message), Modifier.weight(1f), color = MaterialTheme.colorScheme.error)
    TextButton(onClick = retry) { Text(stringResource(R.string.mexerica_files_retry)) }
}

/** How full the person's space is, only with a quota; without one, only what the Bot takes. */
@Composable
private fun UsageBar(context: Context, quota: StorageQuota?, usage: SpaceUsage) {
    val meter = quota?.meter()
    Column(Modifier.testTag("mexerica-files-usage"), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        when {
            quota?.limitBytes == 0L -> Text(stringResource(R.string.mexerica_files_usage_zero), color = MaterialTheme.colorScheme.error)
            meter == null -> Text(stringResource(R.string.mexerica_files_takes_up, size(context, usage.bytes)))
            else -> {
                Text(stringResource(R.string.mexerica_files_usage, meter.first, size(context, quota.bytes),
                    size(context, quota.limitBytes ?: 0), size(context, quota.freeBytes ?: 0)))
                LinearProgressIndicator(
                    progress = { meter.first / 100f },
                    modifier = Modifier.fillMaxWidth(),
                    color = when (meter.second) {
                        StorageQuota.Level.OK -> MaterialTheme.colorScheme.primary
                        StorageQuota.Level.NEAR -> MaterialTheme.colorScheme.tertiary
                        StorageQuota.Level.FULL -> MaterialTheme.colorScheme.error
                    },
                )
                if (meter.second != StorageQuota.Level.OK) Text(
                    stringResource(if (meter.second == StorageQuota.Level.NEAR) R.string.mexerica_files_usage_near else R.string.mexerica_files_usage_full),
                    style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error,
                )
            }
        }
    }
}

/** What takes up the most: the biggest folders and the biggest files. */
@Composable
private fun Biggest(context: Context, usage: SpaceUsage, known: List<StoredFile>) {
    val folders = usage.biggest().take(3)
    val files = known.sortedByDescending { it.size }.take(3).filter { it.size > 0 }
    if (folders.isEmpty() && files.isEmpty()) return
    SummaryCard {
        Text(stringResource(R.string.mexerica_files_biggest), style = MaterialTheme.typography.titleSmall)
        folders.forEach { (folder, bytes) -> Row { Text(folderLabel(context, folder), Modifier.weight(1f)); Text(size(context, bytes)) } }
        files.forEach { file ->
            Row { Text(file.name, Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis); Text(size(context, file.size)) }
        }
    }
}

@OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
@Composable
private fun FolderTabs(context: Context, place: Place, usage: SpaceUsage, onPick: (Place) -> Unit) {
    val root = place?.substringBefore('/')
    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        (BOT_FOLDERS + listOf<String?>(null)).forEach { folder ->
            val bytes = if (folder == null) usage.trash.bytes else usage.folders[folder]?.bytes ?: 0
            FilterChip(selected = root == folder, onClick = { onPick(folder) },
                label = { Text(folderLabel(context, folder) + " · " + size(context, bytes)) },
                modifier = Modifier.testTag("mexerica-files-folder-${folder ?: "trash"}"))
        }
    }
}

@OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
@Composable
private fun FileRow(
    context: Context, file: StoredFile, inTrash: Boolean, canWrite: Boolean, busy: Boolean,
    onDownload: () -> Unit, onTrash: () -> Unit, onAsk: (FolderAsk) -> Unit, onRestore: () -> Unit, onDelete: () -> Unit,
) = Column(Modifier.fillMaxWidth().padding(vertical = 4.dp).testTag("mexerica-files-row")) {
    Text(file.name, maxLines = 1, overflow = TextOverflow.Ellipsis)
    val details = buildList {
        add(size(context, file.size))
        if (inTrash) add(folderPath(context, file.folder))
        if (inTrash && file.purgeAfter != null) add(context.getString(R.string.mexerica_files_purge_on, shortDate(file.purgeAfter)))
        if (!file.ready) add(context.getString(R.string.mexerica_files_not_available))
    }
    Text(details.joinToString(" · "), style = MaterialTheme.typography.bodySmall)
    FlowRow(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        if (!inTrash) TextButton(onClick = onDownload, enabled = file.ready) { Text(stringResource(R.string.mexerica_files_download)) }
        if (canWrite && !inTrash) TextButton(onClick = { onAsk(FolderAsk.RenameFile(file)) }, enabled = !busy) { Text(stringResource(R.string.mexerica_home_rename)) }
        if (canWrite && !inTrash) TextButton(onClick = { onAsk(FolderAsk.MoveFile(file)) }, enabled = !busy) { Text(stringResource(R.string.composer_move)) }
        if (canWrite && !inTrash) TextButton(onClick = onTrash, enabled = !busy) { Text(stringResource(R.string.mexerica_files_move_to_trash)) }
        if (canWrite && inTrash) TextButton(onClick = onRestore, enabled = !busy) { Text(stringResource(R.string.mexerica_files_restore)) }
        if (inTrash) TextButton(onClick = onDelete, enabled = !busy) {
            Text(stringResource(R.string.mexerica_files_delete_for_good), color = MaterialTheme.colorScheme.error)
        }
    }
}

/** A Bot's request to delete files for good. A request already confirmed can only be finished. */
@Composable
private fun DeletionCard(
    context: Context, request: DeletionRequest, known: List<StoredFile>, busy: Boolean,
    onConfirm: () -> Unit, onDecline: () -> Unit,
) = SummaryCard {
    val (found, unknown) = request.filesIn(known)
    Text(stringResource(R.string.mexerica_files_deletion_title), style = MaterialTheme.typography.titleSmall,
        color = MaterialTheme.colorScheme.error, modifier = Modifier.testTag("mexerica-files-deletion"))
    if (request.reason.isNotEmpty()) Text("“${request.reason}”", style = MaterialTheme.typography.bodySmall)
    val (lost, note) = deletionWords(request, wording(context))
    Text(lost)
    Text(note, style = MaterialTheme.typography.bodySmall)
    found.take(10).forEach { Text("• ${it.name} · ${size(context, it.size)}", style = MaterialTheme.typography.bodySmall, maxLines = 1, overflow = TextOverflow.Ellipsis) }
    val more = maxOf(0, found.size - 10) + unknown
    if (more > 0) Text(stringResource(R.string.mexerica_files_and_more, more), style = MaterialTheme.typography.bodySmall)
    if (request.confirmed) Text(stringResource(R.string.mexerica_files_already_confirmed), style = MaterialTheme.typography.bodySmall)
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End)) {
        if (!request.confirmed) OutlinedButton(onClick = onDecline, enabled = !busy) { Text(stringResource(R.string.mexerica_files_decline)) }
        Button(onClick = onConfirm, enabled = !busy, colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.error)) {
            Text(stringResource(if (request.confirmed) R.string.mexerica_files_finish_deleting else R.string.mexerica_files_confirm))
        }
    }
}

internal class Wording(val text: (Int, List<Any>) -> String, val count: (Int) -> String, val size: (Long) -> String)

private fun wording(context: Context) = Wording(
    { id, args -> context.getString(id, *args.toTypedArray()) }, { fileCount(context, it) }, { size(context, it) },
)

/** Every confirmation that deletes for good ends with what stays in a bucket of the person's own. */
internal fun confirmWords(asked: Confirm, words: Wording): Pair<String, String> {
    val (title, body) = when (asked) {
        is Confirm.File -> words.text(R.string.mexerica_files_delete_one_title, listOf(asked.file.name)) to
            words.text(R.string.mexerica_files_delete_one_body, emptyList())
        is Confirm.Deletion -> words.text(R.string.mexerica_files_delete_many_title, emptyList()) to
            words.text(R.string.mexerica_files_delete_many_body, listOf(words.count(asked.request.fileIds.size), words.size(asked.request.bytes)))
        is Confirm.Trash -> words.text(R.string.mexerica_files_empty_trash_title, emptyList()) to
            words.text(R.string.mexerica_files_delete_many_body, listOf(words.count(asked.snapshot.fileIds.size), words.size(asked.snapshot.bytes)))
    }
    return title to body + "\n\n" + words.text(R.string.mexerica_files_bucket_note, emptyList())
}

/** What a Bot's deletion request loses, and what stays in a bucket of the person's own. */
internal fun deletionWords(request: DeletionRequest, words: Wording): Pair<String, String> =
    words.text(R.string.mexerica_files_deletion_lost, listOf(words.count(request.fileIds.size), words.size(request.bytes))) to
        words.text(R.string.mexerica_files_bucket_note, emptyList())

private fun size(context: Context, bytes: Long): String = Formatter.formatShortFileSize(context, bytes)

private fun fileCount(context: Context, count: Int): String =
    context.resources.getQuantityString(R.plurals.mexerica_files_count, count, count)

private fun folderLabel(context: Context, folder: String?): String = context.getString(when (folder) {
    null -> R.string.mexerica_files_trash
    "recebidos" -> R.string.mexerica_files_folder_received
    "gerados" -> R.string.mexerica_files_folder_generated
    "whatsapp" -> R.string.mexerica_files_folder_whatsapp
    "conversas" -> R.string.mexerica_files_folder_conversations
    "backups" -> R.string.mexerica_files_folder_backups
    "exportacoes" -> R.string.mexerica_files_folder_exports
    else -> return folder
})

internal fun folderPath(context: Context, folder: String): String {
    val parts = folder.split('/')
    return (listOf(folderLabel(context, parts.first())) + parts.drop(1)).joinToString(" / ")
}

private fun shortDate(iso: String): String = runCatching {
    java.time.format.DateTimeFormatter.ofLocalizedDate(java.time.format.FormatStyle.SHORT)
        .format(java.time.OffsetDateTime.parse(iso).atZoneSameInstant(java.time.ZoneId.systemDefault()))
}.getOrDefault("")

/** A name the save picker can offer: one segment, without separators or control characters. */
internal fun safeName(name: String): String =
    name.map { if (it in "/\\:*?\"<>|" || it.code < 0x20) '_' else it }.joinToString("").trim().trimStart('.').take(200).ifEmpty { "file" }
