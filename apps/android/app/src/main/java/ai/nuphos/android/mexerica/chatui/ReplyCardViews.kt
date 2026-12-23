package ai.nuphos.android.mexerica.chatui

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.unit.dp
import ai.nuphos.android.R
import ai.nuphos.android.ui.theme.IosColor
import ai.nuphos.android.ui.theme.IosText
import java.text.NumberFormat
import kotlinx.coroutines.delay

private const val COPIED_MS = 2_000L

/** `message-draft@1` (MEP-1742): recipient, subject and text, and a button that only copies. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun MessageDraftView(draft: MessageDraft) {
    val context = LocalContext.current
    val view = LocalView.current
    val title = stringResource(R.string.mexerica_draft_title)
    val copiedLabel = stringResource(R.string.failed_turn_copied)
    var copies by remember(draft) { mutableIntStateOf(0) }
    var copied by remember(draft) { mutableStateOf(false) }
    LaunchedEffect(copies) {
        if (copies == 0) return@LaunchedEffect
        copied = true
        delay(COPIED_MS)
        copied = false
    }
    ReplyCard("message-draft") {
        FlowRow(
            Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            itemVerticalAlignment = Alignment.CenterVertically,
        ) {
            CardTitle(title)
            OutlinedButton(
                onClick = {
                    val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                    clipboard.setPrimaryClip(ClipData.newPlainText(title, draft.body))
                    copies++
                    view.announceForAccessibility(copiedLabel)
                },
                modifier = Modifier.testTag("message-draft-copy"),
            ) {
                Icon(
                    painterResource(if (copied) R.drawable.failed_turn_check else R.drawable.failed_turn_copy),
                    contentDescription = null,
                    modifier = Modifier.padding(end = 8.dp).size(16.dp),
                )
                Text(if (copied) copiedLabel else stringResource(R.string.failed_turn_copy))
            }
        }
        SelectionContainer {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                if (draft.to != null || draft.subject != null) {
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        draft.to?.let { Field(stringResource(R.string.mexerica_draft_to), it) }
                        draft.subject?.let { Field(stringResource(R.string.mexerica_draft_subject), it) }
                    }
                }
                Text(draft.body, style = IosText.callout.written(), color = MaterialTheme.colorScheme.onSurface)
            }
        }
        Text(stringResource(R.string.mexerica_draft_hint), style = IosText.caption, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

/** `status-list@1` (MEP-1742): each item with its situation in words, problems first. */
@Composable
fun StatusListView(list: StatusList) {
    val numbers = NumberFormat.getIntegerInstance(LocalConfiguration.current.locales[0])
    val words = StatusList.Status.entries.associateWith { it.word() }
    ReplyCard("status-list") {
        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
            CardTitle(list.title)
            Text(
                list.counts.joinToString(" · ") { (status, count) -> "${words[status]} ${numbers.format(count)}" },
                style = IosText.caption,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        list.items.forEach { item ->
            val color = item.status.color()
            Row(
                Modifier.fillMaxWidth().semantics(mergeDescendants = true) {},
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Icon(painterResource(item.status.icon), contentDescription = null, tint = color, modifier = Modifier.padding(top = 2.dp).size(16.dp))
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(item.label, style = IosText.subheadline.written(), color = MaterialTheme.colorScheme.onSurface)
                    item.detail?.let { Text(it, style = IosText.footnote.written(), color = MaterialTheme.colorScheme.onSurfaceVariant) }
                }
                Text(words.getValue(item.status), style = IosText.caption, fontWeight = FontWeight.Medium, color = color, modifier = Modifier.padding(top = 2.dp))
            }
        }
    }
}

@Composable
private fun CardTitle(text: String) {
    Text(text, style = IosText.subheadline, fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.onSurface,
        modifier = Modifier.semantics { heading() })
}

@Composable
private fun Field(label: String, value: String) {
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(label, style = IosText.footnote, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(value, style = IosText.footnote.written(), color = MaterialTheme.colorScheme.onSurface)
    }
}

/** The Bot's text follows its own direction, not the app's. */
private fun TextStyle.written() = copy(textDirection = TextDirection.Content)

/** The same surface as [InfoCardView]. */
@Composable
private fun ReplyCard(tag: String, content: @Composable ColumnScope.() -> Unit) {
    Surface(
        shape = RoundedCornerShape(12.dp),
        color = IosColor.raised,
        border = BorderStroke(1.dp, IosColor.outline),
        modifier = Modifier.widthIn(max = 520.dp).fillMaxWidth().testTag(tag),
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp), content = content)
    }
}

@Composable
private fun StatusList.Status.word(): String = stringResource(
    when (this) {
        StatusList.Status.Failed -> R.string.mexerica_item_failed
        StatusList.Status.Waiting -> R.string.mexerica_item_waiting
        StatusList.Status.Done -> R.string.mexerica_item_done
    },
)

private val StatusList.Status.icon: Int
    get() = when (this) {
        StatusList.Status.Failed -> R.drawable.mexerica_item_failed
        StatusList.Status.Waiting -> R.drawable.mexerica_home_clock
        StatusList.Status.Done -> R.drawable.mexerica_item_done
    }

@Composable
private fun StatusList.Status.color(): Color = when (this) {
    StatusList.Status.Failed -> IosColor.destructive
    StatusList.Status.Waiting -> IosColor.warning
    StatusList.Status.Done -> IosColor.success
}
