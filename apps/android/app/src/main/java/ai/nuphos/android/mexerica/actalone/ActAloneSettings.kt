package ai.nuphos.android.mexerica.actalone

import ai.nuphos.android.R
import ai.nuphos.android.mexerica.clock.ClockPreference
import ai.nuphos.android.ui.LocalAgentStore
import ai.nuphos.android.ui.profile.PushedPage
import ai.nuphos.android.ui.theme.IosColor
import ai.nuphos.android.ui.theme.IosText
import ai.nuphos.android.ui.theme.LocalMuted
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import kotlinx.coroutines.launch

/** The account's choices for this team, read when Account opens; `offered` stays false on an older server. */
@Composable
fun rememberAloneSettings(token: String?, teamId: String?): AloneSettingsModel? {
    val model = remember(token, teamId) {
        if (token == null || teamId.isNullOrBlank()) null else AloneSettingsModel(ActAloneApi(token, teamId))
    }
    LaunchedEffect(model) { model?.load() }
    return model
}

/** Account -> "Act without asking when it can be undone": the one place that turns it off, whole or by kind. */
@Composable
fun AloneSettingsRows(model: AloneSettingsModel) {
    val scope = rememberCoroutineScope()
    val settings = model.settings
    Column(Modifier.fillMaxWidth()) {
        when {
            settings != null -> {
                SwitchRow(stringResource(R.string.mexerica_alone_switch), !settings.off, !model.saving, "alone-on") { on ->
                    scope.launch { model.turnOff(!on) }
                }
                if (!settings.off) {
                    Text(stringResource(R.string.mexerica_alone_always_ask), style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 10.dp).semantics { heading() })
                    AloneKind.entries.forEach { kind ->
                        val name = stringResource(kind.label)
                        SwitchRow(name, kind in settings.ask, !model.saving, "alone-ask-${kind.raw}",
                            stringResource(R.string.mexerica_alone_always_ask_kind, name)) { ask -> scope.launch { model.askFirst(kind, ask) } }
                    }
                }
                if (model.saveFailed) Message(R.string.mexerica_alone_save_failed)
            }
            model.loadFailed -> Row(verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.weight(1f)) { Message(R.string.mexerica_alone_load_failed) }
                TextButton({ scope.launch { model.load() } }, Modifier.padding(end = 8.dp)) { Text(stringResource(R.string.profile_retry)) }
            }
            else -> Spinner()
        }
    }
}

/** What the switch does now, below the group. */
@Composable
fun aloneSettingsHelp(model: AloneSettingsModel): String =
    stringResource(if (model.settings?.off == true) R.string.mexerica_alone_off_help else R.string.mexerica_alone_on_help)

@Composable
private fun SwitchRow(label: String, checked: Boolean, enabled: Boolean, tag: String, spoken: String = label, onChange: (Boolean) -> Unit) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 51.5.dp)
            .toggleable(checked, enabled = enabled, role = Role.Switch, onValueChange = onChange)
            .testTag(tag).padding(horizontal = 16.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(label, Modifier.weight(1f).semantics { contentDescription = spoken }, style = MaterialTheme.typography.bodyLarge)
        Switch(checked, onCheckedChange = null, enabled = enabled)
    }
}

@Composable
private fun Message(text: Int) = Text(stringResource(text), Modifier.padding(horizontal = 16.dp, vertical = 14.dp),
    style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)

@Composable
private fun Spinner() = Box(Modifier.fillMaxWidth().heightIn(min = 52.dp), contentAlignment = Alignment.Center) {
    CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
}

/** Account -> "Changes you can undo": the last 30 days, each with its undo, after its chat line is long gone. */
@Composable
fun AloneChangesPage(token: String, teamId: String, onDismiss: () -> Unit) {
    val model = remember(token, teamId) { AloneChangesModel(ActAloneApi(token, teamId)) }
    LaunchedEffect(model) { model.load() }
    val agents = LocalAgentStore.current
    PushedPage(stringResource(R.string.mexerica_alone_changes), onDismiss) {
        AloneChangesContent(model, agents::refresh) { entry -> UndoModel.shared(token, teamId, requireNotNull(entry.undoId), requireNotNull(entry.kind), known = true) }
    }
}

@Composable
internal fun AloneChangesContent(model: AloneChangesModel, onUndone: () -> Unit, undoOf: (AloneEntry) -> UndoModel) {
    val scope = rememberCoroutineScope()
    val entries = model.entries
    Column(
        Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 20.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        if (entries?.isEmpty() == true) Text(stringResource(R.string.mexerica_alone_changes_empty), Modifier.padding(horizontal = 20.dp),
            style = IosText.body, color = LocalMuted.current)
        entries.orEmpty().groupBy { it.at.atZone(ZoneId.systemDefault()).toLocalDate() }.forEach { (day, rows) ->
            Text(dayLabel(day), Modifier.padding(horizontal = 20.dp).semantics { heading() },
                style = IosText.footnote, color = LocalMuted.current)
            Surface(shape = RoundedCornerShape(26.dp), color = MaterialTheme.colorScheme.surface) {
                Column(Modifier.fillMaxWidth()) {
                    rows.forEachIndexed { index, entry ->
                        if (index > 0) HorizontalDivider(Modifier.padding(horizontal = 20.dp), thickness = 0.5.dp, color = IosColor.separator)
                        ChangeRow(entry, if (entry.undoId != null && entry.kind != null) undoOf(entry) else null, onUndone)
                    }
                }
            }
        }
        when {
            model.loading -> Spinner()
            model.failed -> Row(verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.weight(1f)) { Message(R.string.mexerica_alone_changes_failed) }
                TextButton({ scope.launch { model.load() } }) { Text(stringResource(R.string.profile_retry), color = IosColor.link) }
            }
            model.hasMore -> TextButton({ scope.launch { model.load() } }, Modifier.padding(start = 8.dp)) { Text(stringResource(R.string.mexerica_alone_load_more), color = IosColor.link) }
        }
        if (entries != null) Text(stringResource(R.string.mexerica_alone_changes_kept, DAYS_KEPT), Modifier.padding(horizontal = 20.dp),
            style = IosText.footnote, color = LocalMuted.current)
    }
}

@Composable
private fun ChangeRow(entry: AloneEntry, undo: UndoModel?, onUndone: () -> Unit) {
    val who = when {
        entry.botId == BERGA -> "Berga"
        entry.botName != null -> entry.botName
        else -> stringResource(if (entry.botId == null) R.string.mexerica_alone_task else R.string.mexerica_alone_bot)
    }
    val kind = entry.kind?.let { stringResource(it.label) }
    Column(Modifier.fillMaxWidth().padding(start = 20.dp, end = 20.dp, top = 14.dp, bottom = if (undo == null) 14.dp else 4.dp).testTag("alone-change:${entry.id}"),
        verticalArrangement = Arrangement.spacedBy(3.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Text(entry.title.ifBlank { kind.orEmpty() }, Modifier.weight(1f), style = IosText.body, color = MaterialTheme.colorScheme.onSurface)
            Text(ClockPreference.label(entry.at), style = IosText.footnote, color = LocalMuted.current)
        }
        Text(listOfNotNull(who, kind.takeIf { entry.title.isNotBlank() }).joinToString(" · "), style = IosText.footnote, color = LocalMuted.current)
        entry.changes.forEach { Text(changeText(it), style = IosText.footnote, color = MaterialTheme.colorScheme.onSurfaceVariant) }
        if (undo != null) UndoActions(undo, onUndone)
        else if (entry.undoId == null) Text(stringResource(R.string.mexerica_alone_undone), style = IosText.footnote, color = LocalMuted.current)
    }
}

@Composable
private fun dayLabel(day: LocalDate): String =
    if (day == LocalDate.now()) stringResource(R.string.mexerica_alone_today)
    else DateTimeFormatter.ofLocalizedDate(FormatStyle.LONG).format(day)

private const val BERGA = "berga"
private const val DAYS_KEPT = 30
