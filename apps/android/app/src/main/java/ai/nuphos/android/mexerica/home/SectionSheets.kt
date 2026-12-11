package ai.nuphos.android.mexerica.home

import ai.nuphos.android.R
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.SnackbarDuration
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.SnackbarResult
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp

/** The Sessions' sheets and dialogs: New session, Rename, Delete and Move to. Home shows them once. */
@Composable
fun BotSectionsOverlays(home: MexericaHome) {
    val store = home.sections ?: return
    if (!home.capabilities.botSections) return
    if (home.creatingSection) SectionNameSheet(home, null) { home.creatingSection = false; home.creatingWith = null }
    home.renaming?.let { section -> SectionNameSheet(home, section) { home.renaming = null } }
    home.deleting?.let { section ->
        AlertDialog(
            onDismissRequest = { home.deleting = null },
            title = { Text(stringResource(R.string.mexerica_home_delete_title, section.name)) },
            text = { Text(stringResource(R.string.mexerica_home_delete_body)) },
            confirmButton = { TextButton(onClick = { home.deleting = null; home.delete(section) }, modifier = Modifier.testTag("mexerica-section-delete-confirm")) {
                Text(stringResource(R.string.mexerica_home_delete))
            } },
            dismissButton = { TextButton(onClick = { home.deleting = null }) { Text(stringResource(R.string.cancel)) } },
        )
    }
    home.moving?.let { row -> MoveSheet(home, store, row) { home.moving = null } }
}

/** Notices after a change, with Undo, and the "Drop in …" label while dragging; in Home's snackbar slot. */
@Composable
fun BotSectionsSnackbar(home: MexericaHome?) {
    val store = home?.sections
    val notices = remember { SnackbarHostState() }
    val words = LocalResources.current
    val noSection = stringResource(R.string.mexerica_home_no_section)
    LaunchedEffect(store?.feedback) {
        val feedback = store?.feedback ?: return@LaunchedEffect
        val (text, undo) = when (feedback) {
            is SectionsFeedback.Moved -> words.getString(R.string.mexerica_home_moved, feedback.title, feedback.sectionName ?: noSection) to feedback.undo
            is SectionsFeedback.Deleted -> words.getString(R.string.mexerica_home_deleted, feedback.sectionName) to feedback.undo
            SectionsFeedback.Failed -> words.getString(R.string.mexerica_home_save_failed) to null
            SectionsFeedback.Reloaded -> words.getString(R.string.mexerica_home_reloaded) to null
        }
        val result = notices.showSnackbar(text, actionLabel = undo?.let { words.getString(R.string.mexerica_home_undo) },
            duration = if (undo != null) SnackbarDuration.Long else SnackbarDuration.Short)
        if (store.feedback == feedback) store.feedback = null
        if (result == SnackbarResult.ActionPerformed && undo != null) store.change(undo)
    }
    val target = home?.dropTarget
    if (home?.dragging != null && target != null) {
        val name = if (target.isEmpty()) noSection else store?.sections?.firstOrNull { it.id == target }?.name ?: noSection
        androidx.compose.material3.Surface(shape = RoundedCornerShape(14.dp), color = MaterialTheme.colorScheme.inverseSurface,
            modifier = Modifier.padding(bottom = 12.dp).semantics { liveRegion = LiveRegionMode.Polite }) {
            Text(stringResource(R.string.mexerica_home_drop_into, name), Modifier.padding(horizontal = 18.dp, vertical = 10.dp),
                color = MaterialTheme.colorScheme.inverseOnSurface, style = MaterialTheme.typography.bodyLarge)
        }
    } else SnackbarHost(notices)
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun SectionNameSheet(home: MexericaHome, editing: BotSection?, onDismiss: () -> Unit) {
    val store = home.sections ?: return
    var name by rememberSaveable { mutableStateOf(editing?.name.orEmpty()) }
    var tried by rememberSaveable { mutableStateOf(false) }
    val problem = BotSections.validateName(name, store.sections, editing?.id)
    val focus = remember { FocusRequester() }
    fun submit() {
        tried = true
        if (problem != null) return
        if (editing != null) store.change(SectionOp.Rename(editing.id, name)) else home.create(name, home.creatingWith)
        onDismiss()
    }
    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)) {
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 24.dp).imePadding()
            .navigationBarsPadding().testTag("mexerica-section-name-sheet")) {
            Text(stringResource(if (editing == null) R.string.mexerica_home_new_section else R.string.mexerica_home_rename_title),
                style = MaterialTheme.typography.titleLarge)
            Spacer(Modifier.height(12.dp))
            Text(stringResource(R.string.mexerica_home_section_name), style = MaterialTheme.typography.labelLarge,
                color = MaterialTheme.colorScheme.onSurfaceVariant)
            Spacer(Modifier.height(6.dp))
            val shown = problem.takeIf { tried }
            OutlinedTextField(
                value = name,
                onValueChange = { name = it },
                singleLine = true,
                isError = shown != null,
                placeholder = { Text(stringResource(R.string.mexerica_home_section_placeholder)) },
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, imeAction = ImeAction.Done),
                keyboardActions = KeyboardActions(onDone = { submit() }),
                shape = RoundedCornerShape(14.dp),
                colors = OutlinedTextFieldDefaults.colors(
                    focusedBorderColor = MaterialTheme.colorScheme.onSurface,
                    errorBorderColor = MaterialTheme.colorScheme.onSurface,
                    cursorColor = MaterialTheme.colorScheme.onSurface,
                ),
                modifier = Modifier.fillMaxWidth().focusRequester(focus).testTag("mexerica-section-name"),
            )
            if (shown != null) Row(Modifier.padding(top = 8.dp).semantics { liveRegion = LiveRegionMode.Polite },
                verticalAlignment = Alignment.CenterVertically) {
                Icon(painterResource(R.drawable.mexerica_home_alert), null, Modifier.size(18.dp), tint = MaterialTheme.colorScheme.onSurface)
                Text(stringResource(when (shown) {
                    SectionNameProblem.Empty -> R.string.mexerica_home_name_empty
                    SectionNameProblem.Taken -> R.string.mexerica_home_name_taken
                    SectionNameProblem.TooLong -> R.string.mexerica_home_name_long
                    SectionNameProblem.TooMany -> R.string.mexerica_home_name_many
                }), Modifier.padding(start = 8.dp).testTag("mexerica-section-name-error"), style = MaterialTheme.typography.bodyMedium)
            }
            Spacer(Modifier.height(20.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                OutlinedButton(onClick = onDismiss, modifier = Modifier.weight(1f).heightIn(min = 52.dp), shape = RoundedCornerShape(16.dp)) {
                    Text(stringResource(R.string.cancel), color = MaterialTheme.colorScheme.onSurface, textAlign = TextAlign.Center)
                }
                Button(onClick = ::submit, modifier = Modifier.weight(1f).heightIn(min = 52.dp).testTag("mexerica-section-save"), shape = RoundedCornerShape(16.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.onSurface, contentColor = MaterialTheme.colorScheme.surface)) {
                    Text(stringResource(if (editing == null) R.string.mexerica_home_create else R.string.mexerica_home_save), textAlign = TextAlign.Center)
                }
            }
            Spacer(Modifier.height(16.dp))
        }
    }
    LaunchedEffect(Unit) { runCatching { focus.requestFocus() } }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun MoveSheet(home: MexericaHome, store: BotSectionsStore, row: ai.nuphos.android.model.AgentConversation, onDismiss: () -> Unit) {
    val (current, _) = BotSections.locate(row, store.sections)
    ModalBottomSheet(onDismissRequest = onDismiss) {
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).navigationBarsPadding().testTag("mexerica-move-sheet")) {
            Text(stringResource(R.string.mexerica_home_move_title, MexericaHome.rowTitle(row)), style = MaterialTheme.typography.titleLarge,
                modifier = Modifier.padding(horizontal = 24.dp, vertical = 8.dp))
            store.sections.forEach { section ->
                MoveOption(R.drawable.mexerica_home_session, section.name, selected = current == section.id) { onDismiss(); home.move(row, section.id) }
            }
            MoveOption(R.drawable.mexerica_home_loose, stringResource(R.string.mexerica_home_no_section), selected = current == null) {
                onDismiss(); home.move(row, null)
            }
            MoveOption(R.drawable.mexerica_home_session_add, stringResource(R.string.mexerica_home_move_new), selected = false) {
                onDismiss(); home.newSection(row)
            }
            Spacer(Modifier.height(16.dp))
        }
    }
}

@Composable
private fun MoveOption(icon: Int, label: String, selected: Boolean, onClick: () -> Unit) {
    Row(Modifier.fillMaxWidth().heightIn(min = 56.dp).clickable(onClick = onClick).padding(horizontal = 24.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
        Icon(painterResource(icon), null, Modifier.size(24.dp))
        Text(label, Modifier.weight(1f), style = MaterialTheme.typography.bodyLarge)
        if (selected) Icon(painterResource(R.drawable.mexerica_home_check), stringResource(R.string.mexerica_home_current), Modifier.size(22.dp))
    }
}
