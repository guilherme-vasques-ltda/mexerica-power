// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.ui.chats

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.AnchoredDraggableState
import androidx.compose.foundation.gestures.DraggableAnchors
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.anchoredDraggable
import androidx.compose.foundation.gestures.animateTo
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsDraggedAsState
import androidx.compose.foundation.layout.*
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.painter.Painter
import androidx.compose.ui.layout.boundsInRoot
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import ai.nuphos.android.ui.agent.ConversationRowInteractions
import ai.nuphos.android.ui.theme.IosColor
import ai.nuphos.android.ui.theme.IosText
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlin.math.roundToInt

/** One button a swipe reveals: a neutral grey with an icon, or [color] (a destructive red) with its word only. */
internal class BotSwipeAction(val id: String, val label: String, val icon: Painter?, val enabled: Boolean = true,
    val color: Color? = null, val invoke: () -> Unit)

private enum class Swipe { FullLeading, Leading, Closed, Trailing, FullTrailing }

/** iOS's swipe button: 74pt wide. */
private val SwipeButtonWidth = 74.dp

/**
 * iOS's Bots row swipes (AgentPage.swift `swipeActions`): Pin on the leading edge, Archive on the
 * trailing one, neither with a full swipe by default. A swipe reveals its button; a tap on it acts.
 * With [fullSwipe], dragging past half the row and releasing acts for that edge.
 * One row is open at a time, in [interactions].
 */
@Composable
internal fun BotRowSwipe(
    id: String,
    leading: BotSwipeAction?,
    trailing: BotSwipeAction?,
    interactions: ConversationRowInteractions,
    accessibilityActions: List<Pair<String, () -> Unit>>,
    fullSwipe: Boolean = false,
    content: @Composable () -> Unit,
) {
    val drag = remember(id) { AnchoredDraggableState(Swipe.Closed) }
    val source = remember(id) { MutableInteractionSource() }
    val dragging by source.collectIsDraggedAsState()
    val density = LocalDensity.current
    val rtl = LocalLayoutDirection.current == LayoutDirection.Rtl
    var rowWidth by remember(id) { mutableStateOf(0f) }
    val active = interactions.revealedId == id
    val latestActive by rememberUpdatedState(active)
    val latestDragging by rememberUpdatedState(dragging)
    val latestLeading by rememberUpdatedState(leading)
    val latestTrailing by rememberUpdatedState(trailing)
    val latestFullSwipe by rememberUpdatedState(fullSwipe)
    DisposableEffect(id, interactions) {
        onDispose { if (interactions.revealedId == id) interactions.dismiss() }
    }
    LaunchedEffect(dragging) { if (dragging) interactions.reveal(id) }
    LaunchedEffect(active, dragging) { if (!active && !dragging) drag.animateTo(Swipe.Closed) }
    LaunchedEffect(drag) {
        snapshotFlow { drag.settledValue }.distinctUntilChanged().collect { settled ->
            when (settled) {
                Swipe.FullLeading, Swipe.FullTrailing -> {
                    val action = if (settled == Swipe.FullLeading) latestLeading else latestTrailing
                    if (latestFullSwipe && action?.enabled == true) action.invoke()
                    drag.animateTo(Swipe.Closed)
                }
                Swipe.Closed -> if (latestActive && !latestDragging) interactions.dismiss()
                else -> {}
            }
        }
    }
    val width = with(density) { SwipeButtonWidth.toPx() }
    // The full anchor sits at the opposite edge, so settling picks it past half the row.
    val fullWidth = maxOf(width, rowWidth - width)
    // Absolute offsets: the leading edge is on the right in a right-to-left layout.
    val sign = if (rtl) -1f else 1f
    SideEffect {
        drag.updateAnchors(DraggableAnchors {
            Swipe.Closed at 0f
            if (leading != null) {
                Swipe.Leading at width * sign
                if (fullSwipe && leading.enabled && rowWidth > 0f) Swipe.FullLeading at fullWidth * sign
            }
            if (trailing != null) {
                Swipe.Trailing at -width * sign
                if (fullSwipe && trailing.enabled && rowWidth > 0f) Swipe.FullTrailing at -fullWidth * sign
            }
        })
    }
    val offset = drag.offset.takeUnless { it.isNaN() } ?: 0f
    Box(Modifier.fillMaxWidth().height(IntrinsicSize.Min)
        .onGloballyPositioned {
            val measured = it.size.width.toFloat()
            if (rowWidth != measured) rowWidth = measured
            if (active) interactions.bounds = it.boundsInRoot()
        }
        .semantics {
            customActions = accessibilityActions.map { (label, invoke) ->
                CustomAccessibilityAction(label) { interactions.dismiss(); invoke(); true }
            }
        }) {
        val neutral = IosColor.swipeAction
        fun Modifier.button(action: BotSwipeAction) = this.fillMaxHeight().width(SwipeButtonWidth)
            .background(action.color ?: neutral)
            .clickable(enabled = action.enabled) { interactions.dismiss(); action.invoke() }
            .testTag("swipe-${action.id}:$id")
        val showLeading = offset * sign > 0.5f
        val showTrailing = offset * sign < -0.5f
        if (leading != null && showLeading) SwipeButton(leading, Modifier.align(Alignment.CenterStart).button(leading))
        if (trailing != null && showTrailing) SwipeButton(trailing, Modifier.align(Alignment.CenterEnd).button(trailing))
        Box(Modifier.fillMaxWidth()
            .absoluteOffset { IntOffset(offset.roundToInt(), 0) }
            .anchoredDraggable(drag, Orientation.Horizontal, interactionSource = source,
                enabled = leading != null || trailing != null)
            .testTag("bot-swipe:$id")) { content() }
    }
}

@Composable
private fun SwipeButton(action: BotSwipeAction, modifier: Modifier) {
    val contentColor = if (action.color != null) androidx.compose.material3.MaterialTheme.colorScheme.onError else Color.White
    Column(modifier.padding(horizontal = 4.dp), verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
        action.icon?.let {
            Icon(it, null, tint = contentColor, modifier = Modifier.size(20.dp))
            Spacer(Modifier.height(4.dp))
        }
        Text(action.label, color = contentColor, style = if (action.icon == null) IosText.body else IosText.footnote, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

