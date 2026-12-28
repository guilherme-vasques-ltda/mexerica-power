package ai.nuphos.android.mexerica.files

import ai.nuphos.android.R
import ai.nuphos.android.ui.components.MarkdownText
import ai.nuphos.android.ui.profile.PushedPage
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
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
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch

/** What is being written over [base], which stays the version it started from even when the page reads a newer one. */
private data class DriveDraft(val base: DriveDocument, val title: String = base.entry.title, val content: String = base.content) {
    val changed get() = title != base.entry.title || content != base.content
}

/** One document: read by whoever sees it, written by whoever may edit it. A save never covers someone else's. */
@Composable
internal fun DriveDocumentPage(api: BotStorageApi, id: String, onBack: () -> Unit) {
    val work = rememberCoroutineScope()
    var document by remember { mutableStateOf<DriveDocument?>(null) }
    var draft by remember { mutableStateOf<DriveDraft?>(null) }
    /** The newer version a save ran into, while the person decides between it and the draft. */
    var newer by remember { mutableStateOf<DriveDocument?>(null) }
    var problem by remember { mutableStateOf<Int?>(null) }
    var busy by remember { mutableStateOf(false) }
    var leaving by remember { mutableStateOf(false) }
    var version by remember { mutableIntStateOf(0) }

    LaunchedEffect(version) {
        problem = null
        runCatching { api.document(id) }.onSuccess { document = it }
            .onFailure { problem = folderRefusal(it) ?: R.string.mexerica_drive_failed_open }
    }
    val head = document
    val writing = draft
    val dirty = writing?.changed == true

    fun save(over: DriveDocument, text: DriveDraft) {
        val title = validTitle(text.title)
        if (busy || title == null || !validContent(text.content)) return
        busy = true
        problem = null
        work.launch {
            runCatching {
                api.editDocument(over, title = title, content = text.content)
            }.onSuccess {
                newer = null
                draft = null
                document = over.copy(entry = over.entry.copy(title = title), content = text.content)
                version++
            }.onFailure { failure ->
                val conflict = (failure as? BotStorageApi.Failed)?.code == "drive_version_conflict"
                newer = if (conflict) runCatching { api.document(id) }.getOrNull() else newer
                problem = if (conflict) R.string.mexerica_drive_changed else folderRefusal(failure) ?: R.string.mexerica_drive_failed_change
            }
            busy = false
        }
    }
    fun discard() {
        document = newer ?: document
        draft = null
        newer = null
        problem = null
    }
    fun leave() {
        when {
            busy -> Unit
            dirty -> leaving = true
            writing != null -> discard()
            else -> onBack()
        }
    }

    PushedPage(
        title = head?.entry?.title ?: stringResource(R.string.mexerica_drive_title),
        onBack = ::leave,
        titleTag = "mexerica-drive-document-title",
        actions = if (head == null || !head.entry.canEdit || head.entry.archived) null else ({
            if (writing == null) TextButton(onClick = { problem = null; draft = DriveDraft(head) }, modifier = Modifier.testTag("mexerica-drive-edit")) {
                Text(stringResource(R.string.mexerica_drive_edit))
            }
            else TextButton(onClick = { save(writing.base, writing) }, modifier = Modifier.testTag("mexerica-drive-save"),
                enabled = !busy && dirty && newer == null && validTitle(writing.title) != null && validContent(writing.content)) {
                Text(stringResource(R.string.mexerica_home_save))
            }
        }),
    ) {
        if (head != null && problem != null) Column(
            Modifier.fillMaxWidth().padding(horizontal = 16.dp).padding(bottom = 8.dp).testTag("mexerica-drive-notice"),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Problem(problem)
            if (writing != null) newer?.let { latest ->
                Button(onClick = { save(latest, writing) }, enabled = !busy,
                    modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag("mexerica-drive-save-mine")) {
                    Text(stringResource(R.string.mexerica_drive_save_mine))
                }
                OutlinedButton(onClick = { leaving = true }, enabled = !busy,
                    modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag("mexerica-drive-discard-mine")) {
                    Text(stringResource(R.string.mexerica_drive_discard))
                }
            }
        }
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).imePadding().navigationBarsPadding().padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            if (head == null) {
                problem?.let { ErrorRow(it) { version++ } } ?: CircularProgressIndicator()
                return@Column
            }
            if (writing != null) newer?.let { latest ->
                Text(stringResource(R.string.mexerica_drive_current_version), style = MaterialTheme.typography.titleSmall)
                Text(latest.entry.title, style = MaterialTheme.typography.bodyMedium)
                MarkdownText(latest.content, Modifier.testTag("mexerica-drive-newer"))
            }
            if (writing == null) MarkdownText(head.content, Modifier.fillMaxWidth().testTag("mexerica-drive-content"))
            else {
                OutlinedTextField(writing.title, { draft = writing.copy(title = it) }, label = { Text(stringResource(R.string.mexerica_drive_document_title)) },
                    enabled = !busy, singleLine = true, isError = validTitle(writing.title) == null,
                    modifier = Modifier.fillMaxWidth().testTag("mexerica-drive-write-title"))
                OutlinedTextField(writing.content, { draft = writing.copy(content = it) }, label = { Text(stringResource(R.string.mexerica_drive_document_content)) },
                    placeholder = { Text(stringResource(R.string.mexerica_drive_write)) }, enabled = !busy, isError = !validContent(writing.content), minLines = 12,
                    modifier = Modifier.fillMaxWidth().testTag("mexerica-drive-write-content"))
            }
        }
    }
    if (leaving) DiscardChangesDialog(onKeep = { leaving = false }, onDiscard = { leaving = false; discard() })
}

/** Asked before leaving any editor with changes. */
@Composable
internal fun DiscardChangesDialog(onKeep: () -> Unit, onDiscard: () -> Unit) = AlertDialog(
    onDismissRequest = onKeep,
    title = { Text(stringResource(R.string.mexerica_drive_discard_title)) },
    confirmButton = {
        TextButton(onClick = onDiscard, modifier = Modifier.testTag("mexerica-drive-discard")) {
            Text(stringResource(R.string.mexerica_drive_discard), color = MaterialTheme.colorScheme.error)
        }
    },
    dismissButton = { TextButton(onClick = onKeep) { Text(stringResource(R.string.mexerica_drive_keep_editing)) } },
)
