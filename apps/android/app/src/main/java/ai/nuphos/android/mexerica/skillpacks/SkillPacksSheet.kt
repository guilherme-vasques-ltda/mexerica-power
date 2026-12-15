package ai.nuphos.android.mexerica.skillpacks

import ai.nuphos.android.R
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp

/** One row the person can tick, with what it brings or why it cannot be picked. */
private data class Choice(val name: String, val enabled: Boolean, val lines: List<String>, val masked: Boolean = false)

/** Choosing the skills to install, or the updates to apply, at the version shown. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun SkillPacksSheet(model: SkillPacksModel, onConfirm: () -> Unit) {
    val step = model.step
    ModalBottomSheet(onDismissRequest = model::back, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)) {
        Column(Modifier.fillMaxWidth().heightIn(max = 720.dp).padding(horizontal = 20.dp).testTag("mexerica-skill-packs-sheet"),
            verticalArrangement = Arrangement.spacedBy(8.dp)) {
            val notes = mutableListOf<String>()
            val choices: List<Choice>
            when (step) {
                is SkillPacksModel.Step.Install -> {
                    val preview = step.preview
                    Text(stringResource(R.string.mexerica_skill_packs_choose), style = MaterialTheme.typography.titleMedium)
                    notes += stringResource(R.string.mexerica_skill_packs_at_version, step.pack.repo, preview.commitSha.take(7))
                    if (preview.license.isNotBlank()) notes += stringResource(R.string.mexerica_skill_packs_license, preview.license)
                    if (!preview.licenseMatches) notes += stringResource(R.string.mexerica_skill_packs_license_changed, preview.license)
                    notes += stringResource(R.string.mexerica_skill_packs_download_note)
                    if (preview.skills.any { it.name in model.selected && it.executables.isNotEmpty() })
                        notes += stringResource(R.string.mexerica_skill_packs_scripts_warning)
                    val full = model.selected.size >= SkillPacksContract.MAX_NAMES
                    choices = preview.skills.map { skill ->
                        Choice(skill.name, skill.problem == null && (!full || skill.name in model.selected), listOfNotNull(
                            if (skill.problem == null) listOfNotNull(SkillPacksContract.category(skill.path), skill.description).joinToString(" · ").ifBlank { null } else null,
                            skill.executables.takeIf { skill.problem == null && it.isNotEmpty() }?.let { stringResource(R.string.mexerica_skill_packs_executables, it.joinToString(", ")) },
                            SkillPacksModel.reason(skill.problem)?.let { stringResource(it) },
                        ), masked = skill.problem != null && skill.name.startsWith("#"))
                    }
                }
                is SkillPacksModel.Step.Updates -> {
                    Text(stringResource(R.string.mexerica_skill_packs_check_updates), style = MaterialTheme.typography.titleMedium)
                    if (step.updates.updates.all { it.status == "up_to_date" }) notes += stringResource(R.string.mexerica_skill_packs_up_to_date)
                    choices = step.updates.updates.map { update ->
                        Choice(update.name, update.updatable && (model.selected.size < SkillPacksContract.MAX_NAMES || update.name in model.selected), listOfNotNull(
                            if (update.problem != null) null else when (update.status) {
                                "up_to_date" -> stringResource(R.string.mexerica_skill_packs_skill_up_to_date)
                                "source_missing" -> stringResource(R.string.mexerica_skill_packs_source_missing)
                                else -> stringResource(R.string.mexerica_skill_packs_changes, update.added.size, update.changed.size, update.removed.size)
                            },
                            update.executables.takeIf { update.problem == null && it.isNotEmpty() }?.let { stringResource(R.string.mexerica_skill_packs_new_scripts, it.joinToString(", ")) },
                            SkillPacksModel.reason(update.problem, updating = true)?.let { stringResource(it) },
                            if (update.edited) stringResource(R.string.mexerica_skill_packs_edited) else null,
                        ))
                    }
                }
                SkillPacksModel.Step.List -> return@Column
            }
            notes.forEach { Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
            LazyColumn(Modifier.weight(1f, fill = false)) {
                items(choices, key = { it.name }) { choice ->
                    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.testTag("mexerica-skill-packs-choice-${choice.name}")) {
                        Checkbox(choice.enabled && choice.name in model.selected, { model.toggle(choice.name) }, enabled = choice.enabled && !model.busy)
                        Column(Modifier.weight(1f)) {
                            Text(if (choice.masked) "${stringResource(R.string.mexerica_skill_packs_unavailable)} ${choice.name}" else choice.name)
                            choice.lines.forEach { Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                        }
                    }
                }
            }
            model.problem?.let { (title, reason) ->
                Text(listOfNotNull(stringResource(title), reason?.let { stringResource(it) }).joinToString(". "),
                    Modifier.testTag("mexerica-skill-packs-sheet-problem"), color = MaterialTheme.colorScheme.error)
            }
            Row(Modifier.fillMaxWidth().padding(vertical = 12.dp), horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End)) {
                OutlinedButton(model::back, enabled = !model.busy) { Text(stringResource(R.string.mexerica_skill_packs_back)) }
                Button(onConfirm, enabled = !model.busy && model.selected.isNotEmpty(), modifier = Modifier.testTag("mexerica-skill-packs-confirm")) {
                    Text(stringResource(if (step is SkillPacksModel.Step.Install) R.string.mexerica_skill_packs_install else R.string.mexerica_skill_packs_update))
                }
            }
        }
    }
}
