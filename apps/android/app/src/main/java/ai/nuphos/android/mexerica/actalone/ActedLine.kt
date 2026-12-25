package ai.nuphos.android.mexerica.actalone

import ai.nuphos.android.R
import ai.nuphos.android.ui.LocalAgentStore
import ai.nuphos.android.ui.LocalAuthSession
import ai.nuphos.android.ui.theme.IosColor
import ai.nuphos.android.ui.theme.IosText
import ai.nuphos.android.ui.theme.LocalMuted
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch

/** An undo already sent finishes even when its line scrolls away. */
private val work = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

/** One line in the chat for what a Bot or Berga changed without asking, with its undo (MEP-1707). */
@Composable
fun ActedLine(item: ActedItem) {
    val token = LocalAuthSession.current.token ?: return
    val undo = UndoModel.shared(token, item.teamId, item.id, item.kind)
    val agents = LocalAgentStore.current
    LaunchedEffect(undo) { undo.load() }
    ActedLineContent(item, undo, agents::refresh)
}

@Composable
internal fun ActedLineContent(item: ActedItem, undo: UndoModel, onUndone: () -> Unit = {}) {
    Row(Modifier.testTag("acted-line:${item.id}"), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Icon(Icons.Outlined.CheckCircle, null, Modifier.padding(top = 1.dp).size(16.dp), tint = IosColor.success)
        Column(Modifier.weight(1f)) {
            Text(sentence(item), style = IosText.footnote, color = MaterialTheme.colorScheme.onSurfaceVariant,
                textDecoration = if (undo.phase == UndoModel.Phase.Undone) TextDecoration.LineThrough else null)
            UndoActions(undo, onUndone)
        }
    }
}

@Composable
private fun sentence(item: ActedItem): String {
    val first = item.changes.firstOrNull()
    val said = when (item.kind) {
        AloneKind.Rename -> return replaced(R.string.mexerica_alone_renamed, first?.from.orEmpty(), first?.to.orEmpty())
        AloneKind.BotFace -> return replaced(R.string.mexerica_alone_new_face, item.title, first?.from.orEmpty(), first?.to.orEmpty())
        AloneKind.Person -> stringResource(if (item.created) R.string.mexerica_alone_contact_added else R.string.mexerica_alone_contact_updated, isolated(item.title))
        AloneKind.Task -> stringResource(R.string.mexerica_alone_task_updated, isolated(item.title))
        AloneKind.Note -> stringResource(if (item.created) R.string.mexerica_alone_note_saved else R.string.mexerica_alone_note_updated, isolated(item.title))
    }
    return (listOf(said) + item.changes.map { changeText(it) }).joinToString(" · ")
}

@Composable
internal fun changeText(change: AloneChange): String {
    val field = when (change.field) {
        "name" -> stringResource(R.string.mexerica_alone_field_name)
        "relation", "category" -> stringResource(R.string.mexerica_alone_field_category)
        "contact" -> stringResource(R.string.mexerica_alone_field_contact)
        "notes" -> stringResource(R.string.mexerica_alone_notes)
        "title" -> stringResource(R.string.mexerica_alone_field_title)
        "body" -> stringResource(R.string.mexerica_alone_field_text)
        "face" -> stringResource(R.string.mexerica_alone_field_face)
        "priority" -> stringResource(R.string.mexerica_alone_field_priority)
        "due" -> stringResource(R.string.mexerica_alone_field_date)
        else -> null
    }
    val values = "${isolated(clip(valueText(change.field, change.from)))} ${if (rightToLeft()) "←" else "→"} ${isolated(clip(valueText(change.field, change.to)))}"
    return if (field == null) values else "$field: $values"
}

/** A task's priority and date travel as the server keeps them, and are said in the person's words. */
@Composable
private fun valueText(field: String, value: String): String = when (field) {
    "priority" -> when (value) {
        "none" -> stringResource(R.string.mexerica_alone_priority_none)
        "low" -> stringResource(R.string.mexerica_alone_priority_low)
        "normal" -> stringResource(R.string.mexerica_alone_priority_normal)
        "high" -> stringResource(R.string.mexerica_alone_priority_high)
        else -> value
    }
    "due" -> dueText(value)
    else -> value
}

internal fun dueText(value: String): String {
    val day = runCatching { LocalDate.parse(value.substringBefore(' ')) }.getOrNull() ?: return value
    val time = value.substringAfter(' ', "")
    return listOf(DateTimeFormatter.ofLocalizedDate(FormatStyle.MEDIUM).format(day), time).filter { it.isNotEmpty() }.joinToString(", ")
}

@Composable
private fun rightToLeft() = LocalLayoutDirection.current == LayoutDirection.Rtl

/** Keeps a phone number or a name in its own order inside a right-to-left sentence. */
@Composable
private fun isolated(text: String) = if (rightToLeft()) "\u2068$text\u2069" else text

/** The texts write "old → new"; read from the right, the arrow turns with them. */
@Composable
private fun replaced(text: Int, vararg values: String): String =
    stringResource(text).let { if (rightToLeft()) it.replace('→', '←') else it }.format(*values.map { isolated(it) }.toTypedArray())

private fun clip(text: String) = (if (text.length > 60) text.take(59) + "…" else text).ifEmpty { "—" }

/** The undo of one action and how it ended, in words. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun UndoActions(undo: UndoModel, onUndone: () -> Unit) {
    if (undo.phase == UndoModel.Phase.Loading || undo.phase == UndoModel.Phase.Gone) return
    FlowRow(
        Modifier.semantics { liveRegion = LiveRegionMode.Polite },
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        itemVerticalAlignment = Alignment.CenterVertically,
    ) {
        when (undo.phase) {
            UndoModel.Phase.Undone -> {
                Notice(R.string.mexerica_alone_undone)
                when (undo.asking) {
                    null -> Unit
                    UndoModel.Asking.Saved -> Notice(R.string.mexerica_alone_will_ask)
                    else -> {
                        LineAction(R.string.mexerica_alone_always_ask, "acted-ask-first", undo.asking != UndoModel.Asking.Busy) {
                            work.launch { undo.askFirst() }
                        }
                        if (undo.asking == UndoModel.Asking.Failed) Notice(R.string.mexerica_alone_save_failed)
                    }
                }
            }
            UndoModel.Phase.Changed -> Notice(R.string.mexerica_alone_changed_after)
            else -> {
                LineAction(R.string.mexerica_alone_undo, "acted-undo", undo.phase != UndoModel.Phase.Busy, R.drawable.entity_lucide_undo_2) {
                    work.launch { if (undo.undo()) onUndone() }
                }
                if (undo.phase == UndoModel.Phase.Failed) Notice(R.string.mexerica_alone_undo_failed)
            }
        }
    }
}

@Composable
private fun Notice(text: Int) =
    Text(stringResource(text), Modifier.padding(vertical = 4.dp), style = IosText.footnote, color = LocalMuted.current)

@Composable
private fun LineAction(text: Int, tag: String, enabled: Boolean, icon: Int? = null, onClick: () -> Unit) {
    TextButton(onClick, Modifier.heightIn(min = 48.dp).testTag(tag), enabled = enabled, contentPadding = PaddingValues(horizontal = 4.dp)) {
        if (icon != null) Icon(painterResource(icon), null, Modifier.padding(end = 6.dp).size(14.dp))
        Text(stringResource(text), style = IosText.footnote)
    }
}
