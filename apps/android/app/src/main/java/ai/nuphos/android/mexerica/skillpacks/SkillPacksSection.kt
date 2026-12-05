package ai.nuphos.android.mexerica.skillpacks

import ai.nuphos.android.R
import ai.nuphos.android.model.Team
import ai.nuphos.android.ui.LocalAuthSession
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch

/**
 * Skill packs on the Connectors screen (MEP-172): official sources, downloaded at the version the person reviews. It
 * draws nothing until the server announces `skillPacks`. Team packs show actions only to an administrator or editor.
 */
@Composable
fun MexericaSkillPacksSection(team: Team?) {
    team ?: return
    val token = LocalAuthSession.current.token ?: return
    val model = remember(token, team.id) { SkillPacksModel(SkillPacksApi(token), team.id) }
    val scope = rememberCoroutineScope()
    LaunchedEffect(model) { model.load() }
    if (!model.offered) return
    val canChange = model.personal || team.isAdministrator || team.role == "EDITOR"
    var removing by remember { mutableStateOf<SkillPack?>(null) }

    Column(Modifier.fillMaxWidth().padding(top = 20.dp).testTag("mexerica-skill-packs"), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(stringResource(R.string.mexerica_skill_packs_title), Modifier.padding(start = 12.dp).semantics { heading() },
            style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(stringResource(R.string.mexerica_skill_packs_download_note), Modifier.padding(horizontal = 12.dp),
            style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Row(Modifier.padding(horizontal = 12.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            FilterChip(!model.personal, { scope.launch { model.showPersonal(false) } }, { Text(stringResource(R.string.mexerica_skill_packs_team)) },
                enabled = !model.busy, modifier = Modifier.testTag("mexerica-skill-packs-team"))
            FilterChip(model.personal, { scope.launch { model.showPersonal(true) } }, { Text(stringResource(R.string.mexerica_skill_packs_personal)) },
                enabled = !model.busy, modifier = Modifier.testTag("mexerica-skill-packs-personal"))
        }
        model.problem?.let { (title, reason) ->
            Text(listOfNotNull(stringResource(title), reason?.let { stringResource(it) }).joinToString(". "),
                Modifier.padding(horizontal = 12.dp).testTag("mexerica-skill-packs-problem"), color = MaterialTheme.colorScheme.error)
        }
        model.done?.let {
            Text(stringResource(it.message, it.count), Modifier.padding(horizontal = 12.dp).testTag("mexerica-skill-packs-done"))
        }
        val packs = model.packs
        when {
            model.loadFailed -> {
                Text(stringResource(R.string.mexerica_skill_packs_read_failed), Modifier.padding(horizontal = 12.dp), color = MaterialTheme.colorScheme.error)
                TextButton({ scope.launch { model.load() } }) { Text(stringResource(R.string.connectors_retry)) }
            }
            packs == null -> CircularProgressIndicator(Modifier.padding(12.dp))
            else -> packs.forEach { pack ->
                PackRow(pack, canChange, model.busy, onChoose = { scope.launch { model.choose(pack) } },
                    onUpdates = { scope.launch { model.checkUpdates(pack) } }, onRemove = { removing = pack })
            }
        }
    }
    removing?.let { pack ->
        AlertDialog(onDismissRequest = { removing = null },
            title = { Text(stringResource(R.string.mexerica_skill_packs_remove)) },
            text = { Text(pack.title) },
            confirmButton = {
                TextButton({ removing = null; scope.launch { model.remove(pack) } }, Modifier.testTag("mexerica-skill-packs-confirm-remove")) {
                    Text(stringResource(R.string.mexerica_skill_packs_confirm_removal), color = MaterialTheme.colorScheme.error)
                }
            },
            dismissButton = { TextButton({ removing = null }) { Text(stringResource(R.string.mexerica_skill_packs_cancel)) } })
    }
    if (model.step != SkillPacksModel.Step.List) SkillPacksSheet(model, onConfirm = { scope.launch { model.confirm() } })
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun PackRow(pack: SkillPack, canChange: Boolean, busy: Boolean, onChoose: () -> Unit, onUpdates: () -> Unit, onRemove: () -> Unit) {
    val language = LocalConfiguration.current.locales[0].toLanguageTag()
    Surface(color = MaterialTheme.colorScheme.surface, shape = MaterialTheme.shapes.large,
        modifier = Modifier.fillMaxWidth().testTag("mexerica-skill-pack-${pack.id}")) {
        Column(Modifier.padding(horizontal = 16.dp, vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(pack.title, style = MaterialTheme.typography.titleSmall)
            Text(stringResource(R.string.mexerica_skill_packs_source, pack.repo, pack.publisher, pack.license),
                style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            if (pack.describe(language).isNotBlank()) Text(pack.describe(language), style = MaterialTheme.typography.bodySmall)
            val installed = pack.installed.isNotEmpty()
            Text(if (installed) stringResource(R.string.mexerica_skill_packs_installed, pack.installed.size, pack.version.orEmpty())
                else stringResource(R.string.mexerica_skill_packs_not_installed),
                style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            if (pack.pending > 0) Text(stringResource(R.string.mexerica_skill_packs_update_available, pack.pending),
                Modifier.testTag("mexerica-skill-pack-pending-${pack.id}"), style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.primary)
            if (!canChange) return@Column
            Spacer(Modifier.height(2.dp))
            FlowRow(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                TextButton(onChoose, enabled = !busy, modifier = Modifier.testTag("mexerica-skill-pack-choose-${pack.id}")) {
                    Text(stringResource(R.string.mexerica_skill_packs_choose))
                }
                if (installed) TextButton(onUpdates, enabled = !busy, modifier = Modifier.testTag("mexerica-skill-pack-updates-${pack.id}")) {
                    Text(stringResource(R.string.mexerica_skill_packs_check_updates))
                }
                if (installed && pack.canRemove) TextButton(onRemove, enabled = !busy, modifier = Modifier.testTag("mexerica-skill-pack-remove-${pack.id}")) {
                    Text(stringResource(R.string.mexerica_skill_packs_remove), color = MaterialTheme.colorScheme.error)
                }
            }
        }
    }
}
