package ai.nuphos.android.mexerica.chatui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowForward
import androidx.compose.material.icons.outlined.ArrowDownward
import androidx.compose.material.icons.outlined.ArrowUpward
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import ai.nuphos.android.R
import ai.nuphos.android.ui.components.MarkdownText
import ai.nuphos.android.ui.theme.IosColor
import ai.nuphos.android.ui.theme.IosText

/** Set around a Bot's reply: only there does a `mexerica-ui` fence draw its block. */
val LocalVisualizeUiBlocks = staticCompositionLocalOf { false }

/** A block in a Bot's reply (MEP-1107): the card this app draws, or its Markdown fallback. */
@Composable
fun UiBlockView(block: UiBlock, onLink: ((String) -> Unit)? = null) {
    when (block) {
        is UiBlock.Card -> InfoCardView(block.card)
        is UiBlock.Draft -> MessageDraftView(block.draft)
        is UiBlock.Statuses -> StatusListView(block.list)
        is UiBlock.Fallback -> CompositionLocalProvider(LocalVisualizeUiBlocks provides false) {
            MarkdownText(block.markdown, onLink = onLink)
        }
    }
}

/** A `mexerica-ui` fence: its block in a Bot's reply, else the code as written. */
@Composable
fun UiFence(code: String, otherwise: @Composable () -> Unit) {
    val block = if (LocalVisualizeUiBlocks.current) remember(code) { UiBlock.fromFence(code) } else null
    if (block != null) UiBlockView(block) else otherwise()
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun InfoCardView(card: InfoCard) {
    val locale = LocalConfiguration.current.locales[0]
    Surface(
        shape = RoundedCornerShape(12.dp),
        color = IosColor.raised,
        border = BorderStroke(1.dp, IosColor.outline),
        modifier = Modifier
            .widthIn(max = 520.dp)
            .fillMaxWidth()
            .testTag("info-card"),
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(card.title, style = IosText.subheadline, fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.onSurface)
                card.subtitle?.let { Text(it, style = IosText.footnote, color = MaterialTheme.colorScheme.onSurfaceVariant) }
            }
            FlowRow(horizontalArrangement = Arrangement.spacedBy(24.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                card.stats.forEach { stat ->
                    Column(Modifier.widthIn(min = 120.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(stat.label, style = IosText.footnote, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text(formatStatValue(stat.value, locale), style = IosText.title2Bold, color = MaterialTheme.colorScheme.onSurface)
                            stat.unit?.let { Text(it, style = IosText.footnote, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                        }
                        stat.delta?.let { DeltaBadge(it) }
                    }
                }
            }
            val footer = listOfNotNull(card.source, card.asOf?.let { formatAsOf(it, locale) })
            if (footer.isNotEmpty()) {
                Text(footer.joinToString(" · "), style = IosText.caption, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    }
}

@Composable
private fun DeltaBadge(delta: InfoCard.Delta) {
    val color = when (delta.tone) {
        InfoCard.Tone.Good -> IosColor.success
        InfoCard.Tone.Bad -> IosColor.destructive
        InfoCard.Tone.Neutral -> MaterialTheme.colorScheme.onSurfaceVariant
    }
    val (icon, said) = when (delta.direction) {
        InfoCard.Direction.Up -> Icons.Outlined.ArrowUpward to stringResource(R.string.chat_ui_trend_up)
        InfoCard.Direction.Down -> Icons.Outlined.ArrowDownward to stringResource(R.string.chat_ui_trend_down)
        InfoCard.Direction.Flat -> Icons.AutoMirrored.Outlined.ArrowForward to stringResource(R.string.chat_ui_trend_flat)
    }
    Row(
        Modifier.semantics(mergeDescendants = true) { contentDescription = "$said ${delta.value}" },
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        Icon(icon, contentDescription = null, tint = color, modifier = Modifier.size(12.dp))
        Text(delta.value, style = IosText.caption, fontWeight = FontWeight.Medium, color = color)
    }
}
