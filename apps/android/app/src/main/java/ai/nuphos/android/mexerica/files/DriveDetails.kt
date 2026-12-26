package ai.nuphos.android.mexerica.files

import ai.nuphos.android.R
import android.text.format.Formatter
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.SheetValue
import androidx.compose.material3.Text
import androidx.compose.material3.rememberBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp

/** What [DriveDetails] says about where and whose the row is. */
internal class DriveAbout(val userId: String, val place: String, val folder: String)

/** The details of a row in a bottom sheet: nothing is opened or downloaded to show them. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun DriveDetails(
    row: DriveRow, about: DriveAbout, contents: suspend (String) -> List<DriveRow>, button: Pair<Int, () -> Unit>?, onDismiss: () -> Unit,
) = ModalBottomSheet(onDismissRequest = onDismiss,
    sheetState = rememberBottomSheetState(SheetValue.Hidden, setOf(SheetValue.Hidden, SheetValue.Expanded))) {
    Column(
        Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).navigationBarsPadding().padding(horizontal = 20.dp, vertical = 12.dp)
            .testTag("mexerica-drive-details"),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Text(stringResource(R.string.mexerica_drive_details), style = MaterialTheme.typography.titleLarge)
        Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
            DriveRowIcon(row, 56.dp)
            Text(row.name, Modifier.padding(top = 8.dp), style = MaterialTheme.typography.titleMedium, textAlign = TextAlign.Center)
        }
        detailFields(row, about).forEach { (label, value) ->
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Text(stringResource(label), color = MaterialTheme.colorScheme.onSurfaceVariant)
                Text(value, Modifier.weight(1f), textAlign = TextAlign.End, fontWeight = FontWeight.Medium)
            }
        }
        if (row is DriveRow.Folder) FolderContents(row.path, contents)
        button?.let { (label, onClick) ->
            Button(onClick = onClick, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag("mexerica-drive-details-open")) {
                Text(stringResource(label))
            }
        }
    }
}

@Composable
private fun detailFields(row: DriveRow, about: DriveAbout): List<Pair<Int, String>> {
    val context = LocalContext.current
    val document = (row as? DriveRow.Document)?.entry
    val file = (row as? DriveRow.File)?.file
    val shared = document?.sharedWith(about.userId) == true
    val type = when {
        document != null -> stringResource(R.string.mexerica_drive_type_document)
        file != null -> extensionOf(file.name).takeIf { it.matches(Regex("[a-z0-9]{1,10}")) }?.uppercase()
            ?: stringResource(R.string.mexerica_drive_type_file)
        else -> stringResource(R.string.mexerica_drive_type_folder)
    }
    val place = if (shared) stringResource(R.string.mexerica_drive_shared) else about.place
    return listOfNotNull(
        R.string.mexerica_drive_type to type,
        R.string.mexerica_drive_location to listOf(place, about.folder.replace("/", " / ")).filter { it.isNotEmpty() }.joinToString(" / "),
        document?.takeIf { it.ownerId == about.userId }?.let { R.string.mexerica_drive_owner to stringResource(R.string.mexerica_drive_you) },
        file?.let { R.string.mexerica_drive_size to Formatter.formatShortFileSize(context, it.size) },
        document?.let { R.string.mexerica_drive_version to it.version.toString() },
        document?.let {
            R.string.mexerica_drive_access to
                stringResource(if (it.canEdit) R.string.mexerica_drive_editor else R.string.mexerica_drive_read_only)
        },
        file?.let { R.string.mexerica_drive_created to shortDate(it.createdAt) },
        row.modified?.let { R.string.mexerica_drive_last_modified to shortDate(it) },
        file?.takeIf { !it.ready }?.let { R.string.mexerica_drive_status to stringResource(R.string.mexerica_files_not_available) },
    ).filter { it.second.isNotEmpty() }
}

/** The first names inside a folder, read only now that its details are open. */
@Composable
private fun FolderContents(path: String, contents: suspend (String) -> List<DriveRow>) {
    var rows by remember(path) { mutableStateOf<Result<List<DriveRow>>?>(null) }
    var attempt by remember(path) { mutableIntStateOf(0) }
    LaunchedEffect(path, attempt) {
        rows = null
        rows = runCatching { contents(path) }
    }
    val read = rows ?: return CircularProgressIndicator(Modifier.size(24.dp))
    val inside = read.getOrNull() ?: return ErrorRow(R.string.mexerica_drive_failed_load) { attempt++ }
    if (inside.isEmpty()) {
        Text(stringResource(R.string.mexerica_files_folder_empty), color = MaterialTheme.colorScheme.onSurfaceVariant)
        return
    }
    Text(stringResource(R.string.mexerica_drive_document_content), fontWeight = FontWeight.SemiBold)
    inside.take(4).forEach {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            DriveRowIcon(it, 24.dp)
            Text(it.name, Modifier.weight(1f), maxLines = 1)
        }
    }
    if (inside.size > 4) Text(stringResource(R.string.mexerica_files_and_more, inside.size - 4), style = MaterialTheme.typography.bodySmall)
}
