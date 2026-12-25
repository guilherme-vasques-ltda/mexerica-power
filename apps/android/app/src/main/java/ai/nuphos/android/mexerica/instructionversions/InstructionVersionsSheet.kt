package ai.nuphos.android.mexerica.instructionversions

import ai.nuphos.android.R
import ai.nuphos.android.ui.theme.IosText
import ai.nuphos.android.ui.theme.LocalMuted
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle

/** The way into a Bot's earlier instructions, under their field; nothing on a server that does not keep them (MEP-1792). */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun InstructionVersionsEntry(model: InstructionVersionsModel, unsaved: Boolean, onRestored: (String) -> Unit) {
    var open by remember(model) { mutableStateOf(false) }
    LaunchedEffect(model) { model.askOffer() }
    if (!model.offered) return
    OutlinedButton(onClick = { open = true }, modifier = Modifier.testTag("instruction-versions-open")) {
        Text(stringResource(R.string.mexerica_instruction_versions_open))
    }
    if (open) {
        ModalBottomSheet(onDismissRequest = { if (!model.busy) open = false }, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
            containerColor = MaterialTheme.colorScheme.background) {
            LaunchedEffect(model) { model.load() }
            InstructionVersionsContent(model, unsaved) {
                open = false
                onRestored(it)
            }
        }
    }
}

@Composable
internal fun InstructionVersionsContent(model: InstructionVersionsModel, unsaved: Boolean, onRestored: (String) -> Unit) {
    val scope = rememberCoroutineScope()
    val opened = model.opened
    val versions = model.versions
    Column(Modifier.fillMaxWidth().navigationBarsPadding().padding(horizontal = 20.dp).padding(bottom = 16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(if (opened == null) stringResource(R.string.mexerica_instruction_versions_title) else "v${opened.version.revision}",
            style = IosText.headline, color = MaterialTheme.colorScheme.onSurface, modifier = Modifier.semantics { heading() })
        Text(if (opened == null) stringResource(R.string.mexerica_instruction_versions_intro) else about(opened.version),
            style = IosText.footnote, color = LocalMuted.current)
        model.problem?.let {
            Text(stringResource(it), style = IosText.footnote, color = MaterialTheme.colorScheme.error,
                modifier = Modifier.testTag("instruction-versions-problem").semantics { liveRegion = LiveRegionMode.Polite })
        }
        when {
            opened != null -> OpenedVersion(model, opened, unsaved, { scope.launch { model.delete() } }, onRestored)
            versions == null && model.busy -> CircularProgressIndicator(Modifier.align(Alignment.CenterHorizontally).padding(24.dp))
            versions == null -> OutlinedButton(onClick = { scope.launch { model.load() } }) { Text(stringResource(R.string.try_again)) }
            versions.size < 2 -> {
                Text(stringResource(R.string.mexerica_instruction_versions_empty_title), style = IosText.body, color = MaterialTheme.colorScheme.onSurface)
                Text(stringResource(R.string.mexerica_instruction_versions_empty), style = IosText.footnote, color = LocalMuted.current)
            }
            else -> LazyColumn(Modifier.fillMaxWidth().weight(1f, fill = false)) {
                items(versions, key = { it.revision }) { version ->
                    val current = version == versions.first()
                    Column(Modifier.fillMaxWidth()
                        .clickable(enabled = !current && !model.busy, role = Role.Button) { scope.launch { model.open(version) } }
                        .heightIn(min = 56.dp).padding(vertical = 8.dp).testTag("instruction-version:${version.revision}"),
                        verticalArrangement = Arrangement.Center) {
                        Text(if (current) stringResource(R.string.mexerica_instruction_versions_current, version.revision) else "v${version.revision}",
                            style = IosText.body, color = MaterialTheme.colorScheme.onSurface)
                        about(version).takeIf { it.isNotEmpty() }?.let { Text(it, style = IosText.footnote, color = LocalMuted.current) }
                    }
                }
            }
        }
    }
}

@Composable
private fun OpenedVersion(
    model: InstructionVersionsModel, opened: InstructionVersionsModel.Opened, unsaved: Boolean,
    onDelete: () -> Unit, onRestored: (String) -> Unit,
) {
    var confirming by remember(opened) { mutableStateOf(false) }
    var deleting by remember(opened) { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        SelectionContainer(Modifier.fillMaxWidth().heightIn(max = 420.dp)
            .background(LocalMuted.current.copy(alpha = 0.12f), RoundedCornerShape(12.dp))
            .verticalScroll(rememberScrollState()).padding(14.dp)) {
            Text(opened.instructions, style = IosText.callout, color = MaterialTheme.colorScheme.onSurface,
                modifier = Modifier.testTag("instruction-version-text"))
        }
        val held = when {
            unsaved -> R.string.mexerica_instruction_versions_unsaved
            opened.same -> R.string.mexerica_instruction_versions_same
            else -> null
        }
        if (held != null) Text(stringResource(held), style = IosText.footnote, color = LocalMuted.current)
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End)) {
            OutlinedButton(onClick = model::back, enabled = !model.busy) { Text(stringResource(R.string.chat_back)) }
            Button(onClick = { confirming = true }, enabled = held == null && !model.busy, modifier = Modifier.testTag("instruction-version-restore")) {
                Text(stringResource(R.string.mexerica_instruction_versions_restore))
            }
        }
        if (model.deletes) {
            TextButton(onClick = { deleting = true }, enabled = !model.busy, colors = ButtonDefaults.textButtonColors(contentColor = MaterialTheme.colorScheme.error),
                modifier = Modifier.align(Alignment.End).testTag("instruction-version-delete")) {
                Text(stringResource(R.string.mexerica_instruction_versions_delete))
            }
        }
    }
    if (deleting) {
        AlertDialog(
            onDismissRequest = { deleting = false },
            title = { Text(stringResource(R.string.mexerica_instruction_versions_delete_title, opened.version.revision)) },
            text = { Text(stringResource(R.string.mexerica_instruction_versions_delete_confirm)) },
            dismissButton = { TextButton(onClick = { deleting = false }) { Text(stringResource(R.string.cancel)) } },
            confirmButton = {
                TextButton(modifier = Modifier.testTag("instruction-version-delete-confirm"), onClick = {
                    deleting = false
                    onDelete()
                }) { Text(stringResource(R.string.mexerica_instruction_versions_delete), color = MaterialTheme.colorScheme.error) }
            },
        )
    }
    if (confirming) {
        AlertDialog(
            onDismissRequest = { confirming = false },
            title = { Text(stringResource(R.string.mexerica_instruction_versions_confirm_title, opened.version.revision)) },
            text = { Text(stringResource(R.string.mexerica_instruction_versions_confirm)) },
            dismissButton = { TextButton(onClick = { confirming = false }) { Text(stringResource(R.string.cancel)) } },
            confirmButton = {
                TextButton(modifier = Modifier.testTag("instruction-version-confirm"), onClick = {
                    confirming = false
                    scope.launch { model.restore()?.let(onRestored) }
                }) { Text(stringResource(R.string.mexerica_instruction_versions_confirm_action)) }
            },
        )
    }
}

@Composable
private fun about(version: InstructionVersion): String = listOfNotNull(
    version.source?.let { stringResource(it.label) },
    version.createdAt?.let { DateTimeFormatter.ofLocalizedDateTime(FormatStyle.MEDIUM, FormatStyle.SHORT).withZone(ZoneId.systemDefault()).format(it) },
).joinToString(" · ")
