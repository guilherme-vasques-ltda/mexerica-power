package ai.nuphos.android.mexerica.home

import ai.nuphos.android.R
import ai.nuphos.android.model.HomePage
import ai.nuphos.android.ui.theme.IosColor
import ai.nuphos.android.ui.theme.IosText
import ai.nuphos.android.ui.theme.LocalAttention
import ai.nuphos.android.ui.theme.LocalMuted
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.sizeIn
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.wrapContentWidth
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.paneTitle
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp

/**
 * The phone's bottom bar, edge to edge: Bots, Inbox (with its count), Jobs, Search and Areas. Search opens over
 * the tab it was called from, and tapping it again leaves.
 */
@Composable
fun MexericaHomeBar(home: MexericaHome, current: HomePage, inboxCount: Int, onSelect: (HomePage) -> Unit) {
    val colors = MaterialTheme.colorScheme
    val tabsLabel = stringResource(R.string.mexerica_home_tabs)
    // Five names share the width: past this size they would cut.
    val density = LocalDensity.current
    CompositionLocalProvider(LocalDensity provides Density(density.density, density.fontScale.coerceAtMost(1.3f))) {
        Column(Modifier.fillMaxWidth().background(IosColor.raised)) {
            HorizontalDivider(color = colors.outlineVariant)
            Row(
                Modifier.fillMaxWidth().navigationBarsPadding().wrapContentWidth().widthIn(max = 560.dp).height(56.dp).padding(horizontal = 4.dp)
                    .selectableGroup().semantics { paneTitle = tabsLabel },
                verticalAlignment = Alignment.CenterVertically,
            ) {
                @Composable
                fun RowScope.tab(target: HomePage, icon: Int, label: String, name: String = label, badge: Int? = null) =
                    BarTab(icon, label, !home.searchOpen && current == target, "home-tab-${target.route}", name, badge) { onSelect(target) }
                tab(HomePage.Chats, R.drawable.mexerica_home_bots, stringResource(R.string.shell_page_bots))
                tab(HomePage.Inbox, R.drawable.mexerica_home_inbox, stringResource(R.string.mexerica_look_inbox),
                    stringResource(R.string.shell_page_inbox), inboxCount.takeIf { it > 0 })
                tab(HomePage.Agent, R.drawable.mexerica_home_tasks, stringResource(R.string.page_agent))
                val search = stringResource(R.string.mexerica_home_tab_search)
                BarTab(R.drawable.mexerica_home_search, search, home.searchOpen, "home-tab-search", search) { home.searchOpen = !home.searchOpen }
                tab(HomePage.Areas, R.drawable.mexerica_home_plugins, stringResource(R.string.mexerica_look_areas))
            }
        }
    }
}

/** One of the five: [label] under its icon, read aloud as [name]. */
@Composable
private fun RowScope.BarTab(icon: Int, label: String, selected: Boolean, tag: String, name: String, badge: Int? = null, onClick: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    val badgeLabel = badge?.let { stringResource(R.string.shell_inbox_badge, it) }
    val tint = if (selected) colors.primary else LocalMuted.current
    Column(
        Modifier.weight(1f).height(56.dp)
            .selectable(selected = selected, role = Role.Tab, onClick = onClick)
            .semantics { contentDescription = listOfNotNull(name, badgeLabel).joinToString(", ") }
            .testTag(tag).padding(horizontal = 2.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(3.dp, Alignment.CenterVertically),
    ) {
        Box(contentAlignment = Alignment.Center) {
            Icon(painterResource(icon), null, Modifier.size(23.dp), tint = tint)
            if (badge != null) Box(
                Modifier.align(Alignment.TopEnd).offset(x = 11.dp, y = (-5).dp).sizeIn(minWidth = 17.dp, minHeight = 17.dp)
                    .clip(CircleShape).background(LocalAttention.current).padding(horizontal = 4.dp).testTag("inbox-badge"),
                contentAlignment = Alignment.Center,
            ) {
                Text(if (badge > 99) "99+" else "$badge", color = colors.onPrimary, style = IosText.caption2, fontWeight = FontWeight.SemiBold, maxLines = 1)
            }
        }
        Text(label, style = IosText.caption2, fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Medium, color = tint,
            maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

/** What the Areas page and the Atalhos drawer open; Home owns each destination. */
class AccountActions(
    val onAgenda: (() -> Unit)?,
    val onRuntimes: () -> Unit,
    val onPlugins: (() -> Unit)?,
    val onSwitchSpace: (() -> Unit)?,
    val onSettings: () -> Unit,
    val onSignOut: () -> Unit,
    val onNotes: (() -> Unit)? = null,
    val onPeople: (() -> Unit)? = null,
    val onTower: (() -> Unit)? = null,
    val onVault: (() -> Unit)? = null,
    val onMcp: (() -> Unit)? = null,
    /** Null on a server without E-mail: nothing about it is shown. */
    val onMail: (() -> Unit)? = null,
    /** Null on a server without the Drive. */
    val onDrive: (() -> Unit)? = null,
)

@Composable
internal fun SheetAction(icon: Int, label: String, tag: String, onClick: () -> Unit) = SheetAction(icon, label, tag, true, onClick)

@Composable
internal fun SheetAction(icon: Int, label: String, tag: String, chevron: Boolean, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 52.dp).clickable(onClick = onClick).padding(horizontal = 24.dp).testTag(tag),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Icon(painterResource(icon), null, Modifier.size(22.dp), tint = MaterialTheme.colorScheme.onSurface)
        Text(label, Modifier.weight(1f), style = MaterialTheme.typography.bodyLarge)
        if (chevron) Icon(painterResource(R.drawable.mexerica_home_chev_r), null, Modifier.size(18.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}
