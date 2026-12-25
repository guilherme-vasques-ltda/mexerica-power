package ai.nuphos.android.mexerica.home

import ai.nuphos.android.R
import ai.nuphos.android.model.AgentConversation
import android.content.ClipData
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Point
import android.graphics.RectF
import android.view.View
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.draganddrop.dragAndDropTarget
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draganddrop.DragAndDropEvent
import androidx.compose.ui.draganddrop.DragAndDropTarget
import androidx.compose.ui.draganddrop.mimeTypes
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp

private const val DRAG_LABEL = "mexerica-bot"

/** The Bots page's Sessions when the server announces them and they are read; null keeps the plain list. */
@Composable
fun rememberBotSections(): MexericaHome? = LocalMexericaHome.current?.takeIf { it.sectionsReady }

/**
 * Hold-and-drag for one Bots row, handed to the row by [botSectionItems]: holding and letting go opens the row's
 * menu (which carries "Move to…"); holding and moving starts the platform's drag and drop.
 */
class BotRowDrag internal constructor(
    val row: AgentConversation,
    private val home: MexericaHome,
    private val view: View,
    private val haptics: androidx.compose.ui.hapticfeedback.HapticFeedback,
    private val shadowColors: Pair<Int, Int>,
) {
    fun modifier(openMenu: () -> Unit): Modifier = Modifier.pointerInput(row.sessionId, shadowColors) {
        awaitEachGesture {
            val down = awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
            val slop = viewConfiguration.touchSlop
            val early = withTimeoutOrNull(viewConfiguration.longPressTimeoutMillis) {
                while (true) {
                    val change = awaitPointerEvent(PointerEventPass.Initial).changes.firstOrNull { it.id == down.id } ?: break
                    if (!change.pressed || (change.position - down.position).getDistance() > slop) break
                }
                true
            }
            if (early != null) return@awaitEachGesture
            haptics.performHapticFeedback(HapticFeedbackType.LongPress)
            while (true) {
                val change = awaitPointerEvent(PointerEventPass.Initial).changes.firstOrNull { it.id == down.id } ?: break
                if (!change.pressed) { change.consume(); openMenu(); break }
                change.consume()
                if ((change.position - down.position).getDistance() > slop) { startDrag(); break }
            }
        }
    }

    private fun startDrag() {
        home.dragging = row
        val title = MexericaHome.rowTitle(row)
        val started = view.startDragAndDrop(ClipData.newPlainText(DRAG_LABEL, row.sessionId),
            CardShadow(view, title, shadowColors.first, shadowColors.second), row.sessionId, 0)
        if (!started) home.dragging = null
    }

    /** "Move to…" in the row's menu. */
    @Composable
    fun MenuItem(close: () -> Unit) {
        DropdownMenuItem(
            text = { Text(stringResource(R.string.mexerica_home_move_to)) },
            leadingIcon = { Icon(painterResource(R.drawable.mexerica_home_move), null, Modifier.size(22.dp)) },
            onClick = { close(); home.moving = row },
            modifier = Modifier.testTag("bot-menu-move:${row.sessionId}"),
        )
    }
}

val LocalBotRowDrag = compositionLocalOf<BotRowDrag?> { null }

/** The dragged card: the Bot's name on a rounded card, drawn by the platform while the finger moves. */
private class CardShadow(view: View, private val title: String, private val fill: Int, private val ink: Int) : View.DragShadowBuilder(view) {
    private val density = view.resources.displayMetrics.density
    private val text = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = ink; textSize = 17 * density }
    private val card = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = fill; setShadowLayer(8 * density, 0f, 3 * density, 0x33000000) }
    private val border = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = ink; alpha = 30; style = Paint.Style.STROKE; strokeWidth = density }
    private val width = (text.measureText(title) + 48 * density).coerceAtMost(view.width * 0.85f).coerceAtLeast(120 * density).toInt()
    private val height = (64 * density).toInt()

    override fun onProvideShadowMetrics(size: Point, touch: Point) {
        size.set(width, height)
        touch.set(width / 2, height / 2)
    }

    override fun onDrawShadow(canvas: Canvas) {
        val inset = 6 * density
        val rect = RectF(inset, inset, width - inset, height - inset)
        canvas.drawRoundRect(rect, 16 * density, 16 * density, card)
        canvas.drawRoundRect(rect, 16 * density, 16 * density, border)
        val shown = android.text.TextUtils.ellipsize(title, android.text.TextPaint(text), rect.width() - 32 * density,
            android.text.TextUtils.TruncateAt.END).toString()
        canvas.drawText(shown, rect.left + 16 * density, rect.centerY() - (text.descent() + text.ascent()) / 2, text)
    }
}

/** Takes a dragged Bots row into [to] (null = "My Bots"), at [index] when dropped on a row. */
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun Modifier.dropTarget(home: MexericaHome, to: String?, index: Int? = null): Modifier {
    val key = to ?: ""
    val target = remember(home, key, index) {
        object : DragAndDropTarget {
            override fun onEntered(event: DragAndDropEvent) { home.dropTarget = key }
            override fun onExited(event: DragAndDropEvent) { if (home.dropTarget == key) home.dropTarget = null }
            override fun onEnded(event: DragAndDropEvent) { home.dropTarget = null; home.dragging = null }
            override fun onDrop(event: DragAndDropEvent): Boolean {
                val row = home.dragging ?: return false
                home.dropTarget = null
                home.dragging = null
                home.move(row, to, index)
                return true
            }
        }
    }
    return dragAndDropTarget(shouldStartDragAndDrop = { event ->
        home.dragging != null && event.mimeTypes().contains(android.content.ClipDescription.MIMETYPE_TEXT_PLAIN)
    }, target = target)
}

/**
 * The Bots page's rows under "Your Bots", whose menu groups them by status or, when [home] has Sessions, by Session.
 * With no [home] (no Sessions, or only what is unread) they list plainly.
 */
fun botItems(scope: LazyListScope, home: MexericaHome?, rows: List<AgentConversation>, activity: (AgentConversation) -> BotActivity,
    row: @Composable (AgentConversation) -> Unit) {
    if (home == null) return scope.items(rows, key = { it.sessionId }) { row(it) }
    scope.item(key = "bots-header") {
        val context = LocalContext.current
        GroupHeader(stringResource(R.string.mexerica_look_your_bots), stringResource(R.string.mexerica_look_group_bots), "bots-grouping",
            BotGrouping.entries.map { it to stringResource(it.title) }, home.botGrouping) { home.groupBots(it, context) }
    }
    if (home.botGrouping == BotGrouping.Section) return botSectionItems(scope, home, rows, row)
    // Nobody arranges states by hand, so these rows do not drag.
    val states = rows.groupBy(activity)
    BotActivity.entries.forEach { state ->
        val members = states[state] ?: return@forEach
        scope.item(key = "bots-state:$state") { StateHeader(stringResource(state.title)) }
        scope.items(members, key = { it.sessionId }) { row(it) }
    }
}

/**
 * The Bots rows grouped in Sessions, then "My Bots", then "New session" (MEP-413). Each row is drawn by
 * [row], the Bots page's own row, so pins, swipes and menus stay as they are.
 */
fun botSectionItems(scope: LazyListScope, home: MexericaHome, rows: List<AgentConversation>, row: @Composable (AgentConversation) -> Unit) {
    val store = home.sections ?: return
    val sections = store.sections
    val groups = BotSections.group(rows, sections)
    if (sections.isNotEmpty() && !home.hintDismissed) scope.item(key = "mexerica-sections-hint") { SectionsHint(home) }
    groups.forEach { group ->
        val section = group.section
        if (section == null && sections.isEmpty()) {
            scope.items(group.rows, key = { it.sessionId }) { item -> SectionRow(home, null, group.rows.indexOf(item), item, row) }
            return@forEach
        }
        scope.item(key = "mexerica-section:${section?.id ?: "none"}") { SectionHeader(home, section, group.rows.size) }
        val collapsed = section?.collapsed ?: home.looseCollapsed
        if (!collapsed) scope.items(group.rows, key = { it.sessionId }) { item ->
            SectionRow(home, section, group.rows.indexOf(item), item, row)
        }
        if (!collapsed && group.rows.isEmpty()) scope.item(key = "mexerica-section-empty:${section?.id ?: "none"}") { EmptySection(home, section) }
    }
    scope.item(key = "mexerica-section-new") { NewSectionRow(home) }
}

@Composable
private fun SectionRow(home: MexericaHome, section: BotSection?, index: Int, item: AgentConversation, row: @Composable (AgentConversation) -> Unit) {
    val view = LocalView.current
    val haptics = LocalHapticFeedback.current
    val colors = MaterialTheme.colorScheme
    val shadowColors = colors.surface.toArgb() to colors.onSurface.toArgb()
    val drag = remember(item, home, view, shadowColors) { BotRowDrag(item, home, view, haptics, shadowColors) }
    val moveLabel = stringResource(R.string.mexerica_home_move_to)
    Box(
        Modifier.fillMaxWidth()
            .then(if (section != null) Modifier.dropTarget(home, section.id, index) else Modifier.dropTarget(home, null))
            .semantics { customActions = listOf(CustomAccessibilityAction(moveLabel) { home.moving = item; true }) }
            .then(if (home.dragging?.sessionId == item.sessionId) Modifier.background(colors.onSurface.copy(alpha = 0.04f)) else Modifier),
    ) {
        CompositionLocalProvider(LocalBotRowDrag provides drag) { row(item) }
    }
}

@Composable
private fun SectionHeader(home: MexericaHome, section: BotSection?, count: Int) {
    val colors = MaterialTheme.colorScheme
    val hovered = home.dragging != null && home.dropTarget == (section?.id ?: "")
    val collapsed = section?.collapsed ?: home.looseCollapsed
    val name = section?.name ?: stringResource(R.string.mexerica_home_no_section)
    val toggleLabel = stringResource(if (collapsed) R.string.mexerica_home_section_open else R.string.mexerica_home_section_close)
    var menu by remember { mutableStateOf(false) }
    Row(
        Modifier.fillMaxWidth()
            .padding(horizontal = 8.dp, vertical = 2.dp)
            .clip(RoundedCornerShape(12.dp))
            .background(if (hovered) colors.onSurface.copy(alpha = 0.08f) else colors.surface)
            .dropTarget(home, section?.id)
            .heightIn(min = 48.dp)
            .testTag("mexerica-section-header:${section?.id ?: "none"}"),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Row(
            Modifier.weight(1f).heightIn(min = 48.dp)
                .clickable(onClickLabel = toggleLabel) {
                    if (section != null) home.sections?.change(SectionOp.Collapse(section.id, !section.collapsed))
                    else home.looseCollapsed = !home.looseCollapsed
                }
                .semantics(mergeDescendants = true) { heading() }
                .padding(horizontal = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(painterResource(if (collapsed) R.drawable.mexerica_home_chev_r else R.drawable.mexerica_home_chev_d), null,
                Modifier.size(18.dp), tint = colors.onSurfaceVariant)
            Spacer(Modifier.width(10.dp))
            Text(name, style = MaterialTheme.typography.titleMedium, color = colors.onSurface, maxLines = 2, overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f, fill = false))
            Spacer(Modifier.width(8.dp))
            Text("$count", style = MaterialTheme.typography.bodyMedium, color = colors.onSurfaceVariant)
        }
        if (section != null) Box {
            IconButton(onClick = { menu = true }, modifier = Modifier.testTag("mexerica-section-menu:${section.id}")) {
                Icon(painterResource(R.drawable.mexerica_home_more), stringResource(R.string.mexerica_home_section_menu, section.name),
                    Modifier.size(22.dp), tint = colors.onSurfaceVariant)
            }
            DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                DropdownMenuItem(text = { Text(stringResource(R.string.mexerica_home_rename)) },
                    leadingIcon = { Icon(painterResource(R.drawable.mexerica_home_pencil), null, Modifier.size(22.dp)) },
                    onClick = { menu = false; home.renaming = section })
                DropdownMenuItem(text = { Text(toggleLabel) },
                    leadingIcon = { Icon(painterResource(if (collapsed) R.drawable.mexerica_home_chev_d else R.drawable.mexerica_home_chev_r), null, Modifier.size(22.dp)) },
                    onClick = { menu = false; home.sections?.change(SectionOp.Collapse(section.id, !section.collapsed)) })
                DropdownMenuItem(text = { Text(stringResource(R.string.mexerica_home_delete)) },
                    leadingIcon = { Icon(painterResource(R.drawable.mexerica_home_trash), null, Modifier.size(22.dp)) },
                    onClick = { menu = false; home.deleting = section })
            }
        }
    }
}

@Composable
private fun SectionsHint(home: MexericaHome) {
    val colors = MaterialTheme.colorScheme
    Row(
        Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp)
            .clip(RoundedCornerShape(16.dp))
            .border(1.dp, colors.onSurface.copy(alpha = 0.10f), RoundedCornerShape(16.dp))
            .background(colors.surfaceContainerLow)
            .padding(start = 14.dp, top = 6.dp, bottom = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(painterResource(R.drawable.mexerica_home_hand), null, Modifier.size(22.dp), tint = colors.onSurface)
        Spacer(Modifier.width(12.dp))
        Text(stringResource(R.string.mexerica_home_hint), Modifier.weight(1f).padding(vertical = 6.dp),
            style = MaterialTheme.typography.bodyMedium, color = colors.onSurfaceVariant)
        val context = LocalContext.current
        IconButton(onClick = { home.dismissHint(context) }) {
            Icon(painterResource(R.drawable.mexerica_home_x), stringResource(R.string.mexerica_home_hint_dismiss), Modifier.size(20.dp),
                tint = colors.onSurfaceVariant)
        }
    }
}

@Composable
private fun NewSectionRow(home: MexericaHome) {
    val colors = MaterialTheme.colorScheme
    Row(
        Modifier.fillMaxWidth().heightIn(min = 52.dp).clickable { home.newSection() }
            .padding(horizontal = 16.dp).testTag("mexerica-section-new"),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Icon(painterResource(R.drawable.mexerica_home_session_add), null, Modifier.size(22.dp), tint = colors.onSurfaceVariant)
        Text(stringResource(R.string.mexerica_home_new_section), style = MaterialTheme.typography.bodyLarge, color = colors.onSurfaceVariant)
    }
    Spacer(Modifier.heightIn(min = 24.dp))
}

@Composable
private fun EmptySection(home: MexericaHome, section: BotSection?) {
    val colors = MaterialTheme.colorScheme
    Box(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp).clip(RoundedCornerShape(14.dp))
        .border(1.dp, colors.onSurface.copy(alpha = 0.12f), RoundedCornerShape(14.dp))
        .dropTarget(home, section?.id).heightIn(min = 52.dp).padding(horizontal = 16.dp, vertical = 14.dp)) {
        Text(stringResource(if (section == null) R.string.mexerica_home_all_in_sections else R.string.mexerica_home_drop_here),
            style = MaterialTheme.typography.bodyMedium, color = colors.onSurfaceVariant)
    }
}
