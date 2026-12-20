package ai.nuphos.android.mexerica.chatui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.outlined.RadioButtonUnchecked
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import ai.nuphos.android.R
import ai.nuphos.android.ui.theme.IosText
import ai.nuphos.android.ui.theme.LocalMuted

data class ParsedTaskItem(
    val checked: Boolean,
    val text: String,
    val depth: Int,
)

private val TASK_ITEM_LINE = Regex("""^([ \t]*)[-*+] \[([ xX])\] (.*)$""")

/** Parses a single GFM task list line (`- [ ] ...` or `- [x] ...`). */
fun parseTaskItemLine(line: String): ParsedTaskItem? {
    val match = TASK_ITEM_LINE.matchEntire(line) ?: return null
    val indent = match.groupValues[1].sumOf { if (it == '\t') 2 else 1 }
    val checked = match.groupValues[2].equals("x", ignoreCase = true)
    val text = match.groupValues[3].trim()
    return ParsedTaskItem(checked = checked, text = text, depth = indent / 2)
}

/**
 * Parses a raw unordered list block into task items when every non-blank line
 * is a GFM task item; returns null for ordinary bullet lists.
 */
fun parseTaskListBlock(rawList: String): List<ParsedTaskItem>? {
    val nonBlank = rawList.lines().filter { it.isNotBlank() }
    if (nonBlank.isEmpty()) return null
    val parsed = nonBlank.map { parseTaskItemLine(it) ?: return null }
    return parsed
}

@Composable
private fun taskDoneColor(): Color {
    val dark = MaterialTheme.colorScheme.surface.luminance() < 0.5f
    return if (dark) Color(0xFF7DBB5B) else Color(0xFF3A7023)
}

/** Read-only Material icon checkbox used when a standalone GFM checkbox node renders. */
@Composable
fun ReadOnlyTaskCheckbox(checked: Boolean, modifier: Modifier = Modifier) {
    val stateLabel = stringResource(if (checked) R.string.mexerica_task_done else R.string.mexerica_task_pending)
    val doneColor = taskDoneColor()
    val muted = LocalMuted.current

    Icon(
        imageVector = if (checked) Icons.Filled.CheckCircle else Icons.Outlined.RadioButtonUnchecked,
        contentDescription = stateLabel,
        tint = if (checked) doneColor else muted,
        modifier = modifier.size(18.dp),
    )
}

/** Read-only checklist card with icons, subtle strikethrough on done items, and 3+ count header. */
@Composable
fun ReadOnlyTaskList(items: List<ParsedTaskItem>, modifier: Modifier = Modifier) {
    val doneCount = items.count { it.checked }
    val doneColor = taskDoneColor()
    val muted = LocalMuted.current
    val doneLabel = stringResource(R.string.mexerica_task_done)
    val pendingLabel = stringResource(R.string.mexerica_task_pending)

    Column(
        modifier = modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(8.dp))
            .background(MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.35f))
            .padding(horizontal = 12.dp, vertical = 10.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        if (items.size >= 3) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Text(
                    text = stringResource(R.string.mexerica_task_progress, doneCount, items.size),
                    style = IosText.caption2.copy(fontFeatureSettings = "tnum"),
                    color = muted,
                )
                LinearProgressIndicator(
                    progress = { doneCount.toFloat() / items.size.toFloat() },
                    color = doneColor,
                    trackColor = muted.copy(alpha = 0.2f),
                    modifier = Modifier
                        .weight(1f)
                        .height(4.dp)
                        .clip(RoundedCornerShape(2.dp)),
                )
            }
        }
        items.forEach { item ->
            val stateText = if (item.checked) doneLabel else pendingLabel
            Row(
                verticalAlignment = Alignment.Top,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(start = (item.depth.coerceAtMost(4) * 20).dp)
                    .semantics(mergeDescendants = true) {
                        contentDescription = "$stateText: ${item.text}"
                    },
            ) {
                Icon(
                    imageVector = if (item.checked) Icons.Filled.CheckCircle else Icons.Outlined.RadioButtonUnchecked,
                    contentDescription = null,
                    tint = if (item.checked) doneColor else muted,
                    modifier = Modifier
                        .padding(top = 2.dp)
                        .size(18.dp),
                )
                Text(
                    text = item.text,
                    style = MaterialTheme.typography.bodyMedium.copy(
                        textDecoration = if (item.checked) TextDecoration.LineThrough else TextDecoration.None,
                    ),
                    color = if (item.checked) muted else MaterialTheme.colorScheme.onSurface,
                    modifier = Modifier.weight(1f),
                )
            }
        }
    }
}
