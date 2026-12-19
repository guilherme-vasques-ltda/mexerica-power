package ai.nuphos.android.mexerica.chatui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Feedback
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material.icons.outlined.Lightbulb
import androidx.compose.material.icons.outlined.Report
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import ai.nuphos.android.R

enum class CalloutKind {
    NOTE,
    TIP,
    IMPORTANT,
    WARNING,
    CAUTION,
}

data class ParsedCallout(
    val kind: CalloutKind,
    val title: String?,
    val body: String,
)

private val CALLOUT_MARKER = Regex("""^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?:[ \t]+([^\r\n]*))?$""", RegexOption.IGNORE_CASE)

/** Parses a GitHub callout marker line like `[!TIP]` or `[!WARNING] Careful`. */
fun parseCalloutMarkerLine(line: String): Pair<CalloutKind, String?>? {
    val match = CALLOUT_MARKER.matchEntire(line.trim()) ?: return null
    val kind = when (match.groupValues[1].uppercase()) {
        "NOTE" -> CalloutKind.NOTE
        "TIP" -> CalloutKind.TIP
        "IMPORTANT" -> CalloutKind.IMPORTANT
        "WARNING" -> CalloutKind.WARNING
        "CAUTION" -> CalloutKind.CAUTION
        else -> return null
    }
    val title = match.groupValues[2].trim().ifEmpty { null }
    return kind to title
}

private fun stripQuotePrefix(line: String): String {
    val trimmed = line.dropWhile { it == ' ' }
    if (!trimmed.startsWith('>')) return line
    val rest = trimmed.drop(1)
    return if (rest.startsWith(' ')) rest.drop(1) else rest
}

/**
 * Detects a GitHub-style callout in a raw Markdown blockquote slice (`> [!NOTE]...`).
 * Returns null for ordinary blockquotes, unknown markers (`[!FOO]`), or incomplete streaming markers.
 */
fun parseCalloutBlockQuote(rawBlockQuote: String): ParsedCallout? {
    val lines = rawBlockQuote.lines().map(::stripQuotePrefix)
    if (lines.isEmpty()) return null
    val (kind, title) = parseCalloutMarkerLine(lines.first()) ?: return null
    val body = lines.drop(1).joinToString("\n").trim('\n', '\r')
    return ParsedCallout(kind = kind, title = title, body = body)
}

@Composable
private fun calloutLabel(kind: CalloutKind): String = when (kind) {
    CalloutKind.NOTE -> stringResource(R.string.mexerica_callout_note)
    CalloutKind.TIP -> stringResource(R.string.mexerica_callout_tip)
    CalloutKind.IMPORTANT -> stringResource(R.string.mexerica_callout_important)
    CalloutKind.WARNING -> stringResource(R.string.mexerica_callout_warning)
    CalloutKind.CAUTION -> stringResource(R.string.mexerica_callout_caution)
}

private fun calloutIcon(kind: CalloutKind): ImageVector = when (kind) {
    CalloutKind.NOTE -> Icons.Outlined.Info
    CalloutKind.TIP -> Icons.Outlined.Lightbulb
    CalloutKind.IMPORTANT -> Icons.Outlined.Feedback
    CalloutKind.WARNING -> Icons.Outlined.WarningAmber
    CalloutKind.CAUTION -> Icons.Outlined.Report
}

@Composable
private fun calloutAccent(kind: CalloutKind): Color {
    val dark = MaterialTheme.colorScheme.surface.luminance() < 0.5f
    return when (kind) {
        CalloutKind.NOTE -> if (dark) Color(0xFF7C9CCB) else Color(0xFF2F4F7F)
        CalloutKind.TIP -> if (dark) Color(0xFF7DBB5B) else Color(0xFF3A7023)
        CalloutKind.IMPORTANT -> if (dark) Color(0xFFF58A1F) else Color(0xFFB4530A)
        CalloutKind.WARNING -> if (dark) Color(0xFFF5A623) else Color(0xFFA04606)
        CalloutKind.CAUTION -> if (dark) Color(0xFFF06757) else Color(0xFFB91C1C)
    }
}

@Composable
fun CalloutCard(
    callout: ParsedCallout,
    renderBody: @Composable (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    val accent = calloutAccent(callout.kind)
    val heading = callout.title ?: calloutLabel(callout.kind)
    val shape = RoundedCornerShape(8.dp)

    Row(
        modifier = modifier
            .fillMaxWidth()
            .height(IntrinsicSize.Min)
            .clip(shape)
            .background(accent.copy(alpha = 0.10f))
            .semantics { contentDescription = heading },
    ) {
        Box(
            modifier = Modifier
                .width(3.dp)
                .fillMaxHeight()
                .background(accent),
        )
        Column(
            modifier = Modifier
                .weight(1f)
                .padding(horizontal = 12.dp, vertical = 10.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Icon(
                    imageVector = calloutIcon(callout.kind),
                    contentDescription = null,
                    tint = accent,
                    modifier = Modifier.size(16.dp),
                )
                Text(
                    text = heading,
                    style = MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight.SemiBold),
                    color = accent,
                )
            }
            if (callout.body.isNotEmpty()) {
                renderBody(callout.body)
            }
        }
    }
}
