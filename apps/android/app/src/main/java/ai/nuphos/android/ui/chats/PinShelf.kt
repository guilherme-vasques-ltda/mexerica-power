package ai.nuphos.android.ui.chats

import ai.nuphos.android.R
import ai.nuphos.android.mexerica.home.BotActivity
import ai.nuphos.android.model.AgentConversation
import ai.nuphos.android.ui.components.AgentAvatar
import ai.nuphos.android.ui.theme.IosColor
import ai.nuphos.android.ui.theme.IosText
import ai.nuphos.android.ui.theme.LocalMuted
import ai.nuphos.android.ui.theme.NuphosRadius
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntRect
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Popup
import androidx.compose.ui.window.PopupPositionProvider
import androidx.compose.ui.window.PopupProperties

@Composable
internal fun pinActionLabel(row: AgentConversation, pinned: Boolean): String = stringResource(
    if (row.isBot || row.botId != null) {
        if (pinned) R.string.pins_unpin_bot else R.string.pins_pin_bot
    } else if (pinned) R.string.pins_unpin else R.string.pins_pin)

@Composable
internal fun PinAction(row: AgentConversation, pinned: Boolean, enabled: Boolean, onClick: () -> Unit) {
    DropdownMenuItem(text = { Text(pinActionLabel(row, pinned)) }, enabled = enabled,
        leadingIcon = { Icon(painterResource(if (pinned) R.drawable.bot_pin_off else R.drawable.bot_pin), null) },
        modifier = Modifier.testTag("pin-action:${row.sessionId}"), onClick = onClick)
}

/** Constrain both shelf and list previews to the list's horizontal inset. */
@Composable
internal fun BotPreviewMenu(expanded: Boolean, onDismissRequest: () -> Unit, content: @Composable ColumnScope.() -> Unit) {
    if (!expanded) return
    val inset = with(LocalDensity.current) { 16.dp.roundToPx() }
    val position = remember(inset) { object : PopupPositionProvider {
        override fun calculatePosition(anchorBounds: IntRect, windowSize: IntSize,
            layoutDirection: LayoutDirection, popupContentSize: IntSize): IntOffset {
            val x = (if (layoutDirection == LayoutDirection.Ltr) anchorBounds.left else anchorBounds.right - popupContentSize.width)
                .coerceIn(inset, (windowSize.width - popupContentSize.width - inset).coerceAtLeast(inset))
            val y = (if (anchorBounds.bottom + popupContentSize.height <= windowSize.height - inset)
                anchorBounds.bottom else anchorBounds.top - popupContentSize.height)
                .coerceIn(inset, (windowSize.height - popupContentSize.height - inset).coerceAtLeast(inset))
            return IntOffset(x, y)
        }
    } }
    Popup(popupPositionProvider = position, onDismissRequest = onDismissRequest,
        properties = PopupProperties(focusable = true)) {
        Surface(
            shape = NuphosRadius.card,
            color = MaterialTheme.colorScheme.background,
            border = BorderStroke(0.5.dp, MaterialTheme.colorScheme.onSurface.copy(alpha = 0.12f)),
            tonalElevation = 0.dp,
            shadowElevation = 8.dp,
        ) {
            Column(Modifier.width(minOf(320.dp, (LocalConfiguration.current.screenWidthDp - 32).coerceAtLeast(1).dp))
                .verticalScroll(rememberScrollState()).padding(vertical = 8.dp), content = content)
        }
    }
}

/** A snapshot only: rendering a context preview never opens, polls or marks a chat read. */
@Composable
internal fun BotConversationPreview(row: AgentConversation) {
    val title = if (row.isChannel) row.displayTitleForChat else row.displayTitle
    val heading = MaterialTheme.colorScheme.onSurface
    val muted = LocalMuted.current
    Column(Modifier.fillMaxWidth().testTag("bot-conversation-preview")) {
        Row(Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            if (row.isChannel) ChatIcon(row.faces.orEmpty(), title, 36.dp, row.groupPhoto)
            else AgentAvatar(row.sessionId, row.agentRuntime, 36.dp)
            Text(title, style = IosText.callout.copy(fontWeight = FontWeight.SemiBold), color = heading,
                maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
        HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
        val message = row.previewLine?.takeIf { it.isNotBlank() }
        Box(Modifier.padding(16.dp)) {
            Text(message ?: stringResource(R.string.pins_no_messages),
                if (message == null) Modifier.fillMaxWidth() else Modifier.fillMaxWidth()
                    .clip(RoundedCornerShape(20.dp))
                    .background(muted.copy(alpha = 0.10f)).padding(16.dp),
                style = IosText.callout, color = if (message == null) muted else heading,
                maxLines = 8, overflow = TextOverflow.Ellipsis)
        }
    }
}

/** A pinned Bot's square, and its face inside. */
private val PinSquare = 72.dp
private val PinFace = 56.dp

/**
 * The pinned Bots and chats over the list, in the order of the favorites Desktop shares: each a square with its
 * face, its name under it, and a corner mark while it works or has something new. They stay in the list below too.
 */
@OptIn(androidx.compose.foundation.ExperimentalFoundationApi::class)
@Composable
internal fun PinShelf(
    rows: List<AgentConversation>,
    activity: (AgentConversation) -> BotActivity,
    enabled: Boolean,
    onOpen: (AgentConversation) -> Unit,
    onUnpin: (AgentConversation) -> Unit,
) {
    val heading = MaterialTheme.colorScheme.onSurface
    val shape = RoundedCornerShape(14.dp)
    Column(Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surface).padding(top = 8.dp, bottom = 4.dp).testTag("pinned-bots-shelf"),
        verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(stringResource(R.string.mexerica_look_pinned), Modifier.padding(horizontal = 16.dp).semantics { heading() },
            style = IosText.subheadline, fontWeight = FontWeight.SemiBold, color = LocalMuted.current)
        Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            rows.forEach { row ->
                val title = if (row.isChannel) row.displayTitleForChat else row.displayTitle
                val state = activity(row)
                val said = if (state == BotActivity.Quiet) title else "$title, ${stringResource(state.title)}"
                var menu by remember(row.sessionId) { mutableStateOf(false) }
                Box {
                    Column(
                        Modifier.width(PinSquare).clip(shape)
                            .combinedClickable(onClick = { onOpen(row) }, onLongClick = { menu = true }, onLongClickLabel = stringResource(R.string.chats_more_actions))
                            .testTag("pinned-bot:${row.sessionId}").semantics(mergeDescendants = true) { contentDescription = said },
                        horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        Box(Modifier.size(PinSquare).background(IosColor.raised, shape).border(1.dp, IosColor.outline, shape), contentAlignment = Alignment.Center) {
                            if (row.isChannel) ChatIcon(row.faces.orEmpty(), title, PinFace, row.groupPhoto)
                            else AgentAvatar(row.sessionId, row.agentRuntime, PinFace)
                            Box(Modifier.align(Alignment.TopEnd).padding(6.dp)) {
                                when (state) {
                                    BotActivity.Working -> TypingDots(Modifier.testTag("pin-working:${row.sessionId}"), 4.dp, IosColor.link)
                                    BotActivity.Ready -> Box(Modifier.size(9.dp).background(IosColor.success, CircleShape).testTag("pin-ready:${row.sessionId}"))
                                    BotActivity.Quiet -> Unit
                                }
                            }
                        }
                        Text(title, Modifier.testTag("pinned-bot-label:${row.sessionId}"), style = IosText.caption, color = heading, maxLines = 1,
                            overflow = TextOverflow.Ellipsis, textAlign = TextAlign.Center)
                    }
                    BotPreviewMenu(expanded = menu, onDismissRequest = { menu = false }) {
                        BotConversationPreview(row)
                        PinAction(row, pinned = true, enabled = enabled) { menu = false; onUnpin(row) }
                    }
                }
            }
        }
    }
}

internal enum class PinStatus(val label: Int) {
    Waiting(R.string.pins_needs_input), Running(R.string.pins_running), Unread(R.string.pins_unread);
}

/** A Bot's open questions take priority over turns, including those of its dispatched Tasks. */
internal fun pinStatus(row: AgentConversation, agents: List<AgentConversation>): PinStatus? {
    val botId = if (row.isBot) row.sessionId else row.botId
    val family = if (botId == null) emptySet() else setOf(botId) +
        agents.filter { !it.isBot && it.parentSessionId == botId }.map { it.sessionId }
    val runs = (agents + row).filter { it.sessionId in family }.distinctBy { it.sessionId }
    if (runs.any { it.isWaiting }) return PinStatus.Waiting
    if (runs.any(BotActivity::inTurn)) return PinStatus.Running
    return PinStatus.Unread.takeIf { row.hasUnreadPosts() }
}
