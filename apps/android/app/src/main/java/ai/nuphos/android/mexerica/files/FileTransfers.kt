package ai.nuphos.android.mexerica.files

import ai.nuphos.android.R
import android.provider.DocumentsContract
import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalResources
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** Sending and saving files, the same for a Bot's files and the Drive. */
internal class FileTransfers(
    /** The name of the file being sent, or null. */
    val uploading: String?,
    val refused: Refusal?,
    val upload: () -> Unit,
    val download: (StoredFile) -> Unit,
)

/** Uploads go to [folder] as it is when the file is picked; null is the trash, where nothing is sent. */
@Composable
internal fun rememberFileTransfers(
    api: BotStorageApi, folder: String?, onStart: () -> Unit, onFail: (Throwable) -> Unit, onUploaded: () -> Unit,
): FileTransfers {
    val context = LocalContext.current
    val resources = LocalResources.current
    val scope = rememberCoroutineScope()
    var downloading by rememberSaveable(stateSaver = StoredFileSaver) { mutableStateOf<StoredFile?>(null) }
    var uploading by remember { mutableStateOf<String?>(null) }
    var refused by remember { mutableStateOf<Refusal?>(null) }

    val saver = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/octet-stream")) { uri ->
        val pending = downloading
        downloading = null
        onPicked(pending, uri,
            discard = { DocumentsContract.deleteDocument(context.contentResolver, it) },
            save = { file, picked ->
                onStart()
                scope.launch {
                    runCatching {
                        api.saveTo(file, context.cacheDir,
                            openDestination = { context.contentResolver.openOutputStream(picked, "wt") },
                            discardDestination = { DocumentsContract.deleteDocument(context.contentResolver, picked) })
                    }.onFailure(onFail).onSuccess { Toast.makeText(context, R.string.mexerica_files_saved, Toast.LENGTH_SHORT).show() }
                }
            })
    }
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri == null || folder == null || uploading != null) return@rememberLauncherForActivityResult
        refused = null
        scope.launch {
            val picked = withContext(Dispatchers.IO) { runCatching { pickedFile(context.contentResolver, uri) }.getOrNull() }
            if (picked == null) { refused = Refusal(null); return@launch }
            uploading = picked.name
            runCatching { api.upload(folder, picked.name, picked.size, picked.type) { context.contentResolver.openInputStream(uri) } }
                .onSuccess { Toast.makeText(context, resources.getString(R.string.mexerica_files_uploaded, picked.name), Toast.LENGTH_SHORT).show() }
                .onFailure { refused = Refusal(refusalText(it)) }
            uploading = null
            onUploaded()
        }
    }
    return FileTransfers(uploading, refused, upload = { picker.launch(arrayOf("*/*")) },
        download = { downloading = it; saver.launch(safeName(it.name)) })
}
