package ai.nuphos.android.mexerica.home

import ai.nuphos.android.R
import ai.nuphos.android.model.HomePage
import ai.nuphos.android.model.NuphosUser
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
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
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.paneTitle
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/**
 * Home's floating bar (MEP-413): Bots, Tasks, Inbox with its count, the account and Search, icons only and
 * without colour. Each tab is named for screen readers; the current one is marked.
 */
@Composable
fun MexericaHomeBar(
    home: MexericaHome,
    current: HomePage,
    user: NuphosUser,
    inboxCount: Int,
    onSelect: (HomePage) -> Unit,
    onAccount: () -> Unit,
) {
    val colors = MaterialTheme.colorScheme
    val tabsLabel = stringResource(R.string.mexerica_home_tabs)
    Box(Modifier.fillMaxWidth().navigationBarsPadding().padding(horizontal = 20.dp, vertical = 10.dp), contentAlignment = Alignment.Center) {
        Surface(
            shape = RoundedCornerShape(34.dp),
            color = colors.surface,
            modifier = Modifier.widthIn(max = 480.dp).fillMaxWidth()
                .shadow(16.dp, RoundedCornerShape(34.dp), ambientColor = colors.onSurface.copy(alpha = 0.25f), spotColor = colors.onSurface.copy(alpha = 0.25f))
                .border(1.dp, colors.onSurface.copy(alpha = 0.08f), RoundedCornerShape(34.dp)),
        ) {
            Row(Modifier.padding(6.dp).selectableGroup().semantics { paneTitle = tabsLabel }, verticalAlignment = Alignment.CenterVertically) {
                val page = current.takeUnless { home.searchOpen }
                BarTab(R.drawable.mexerica_home_bots, stringResource(R.string.shell_page_bots), page == HomePage.Chats, "home-tab-${HomePage.Chats.route}") { onSelect(HomePage.Chats) }
                BarTab(R.drawable.mexerica_home_tasks, stringResource(R.string.page_agent), page == HomePage.Agent, "home-tab-${HomePage.Agent.route}") { onSelect(HomePage.Agent) }
                BarTab(R.drawable.mexerica_home_inbox, stringResource(R.string.shell_page_inbox), page == HomePage.Inbox, "home-tab-${HomePage.Inbox.route}",
                    badge = inboxCount.takeIf { it > 0 }) { onSelect(HomePage.Inbox) }
                AccountTab(user, onAccount)
                BarTab(R.drawable.mexerica_home_search, stringResource(R.string.mexerica_home_tab_search), home.searchOpen, "home-tab-search") { home.searchOpen = true }
            }
        }
    }
}

@Composable
private fun androidx.compose.foundation.layout.RowScope.BarTab(icon: Int, label: String, selected: Boolean, tag: String, badge: Int? = null, onClick: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    val badgeLabel = badge?.let { stringResource(R.string.shell_inbox_badge, it) }
    Box(
        Modifier.weight(1f).height(56.dp).clip(RoundedCornerShape(28.dp))
            .background(if (selected) colors.onSurface.copy(alpha = 0.07f) else colors.surface)
            .selectable(selected = selected, role = Role.Tab, onClick = onClick)
            .semantics { contentDescription = listOfNotNull(label, badgeLabel).joinToString(", ") }
            .testTag(tag),
        contentAlignment = Alignment.Center,
    ) {
        Icon(painterResource(icon), null, Modifier.size(27.dp), tint = colors.onSurface)
        if (badge != null) Box(
            Modifier.offset(x = 14.dp, y = (-12).dp).sizeIn(minWidth = 20.dp, minHeight = 20.dp).clip(CircleShape)
                .background(colors.onSurface).border(1.5.dp, colors.surface, CircleShape).padding(horizontal = 5.dp)
                .testTag("inbox-badge"),
            contentAlignment = Alignment.Center,
        ) {
            Text(if (badge > 99) "99+" else "$badge", color = colors.surface, fontSize = 11.sp, fontWeight = FontWeight.SemiBold, maxLines = 1)
        }
    }
}

@Composable
private fun androidx.compose.foundation.layout.RowScope.AccountTab(user: NuphosUser, onClick: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    val label = stringResource(R.string.home_toolbar_account)
    Box(
        Modifier.weight(1f).height(56.dp).clip(RoundedCornerShape(28.dp))
            .clickable(role = Role.Button, onClickLabel = label, onClick = onClick)
            .semantics { contentDescription = label }
            .testTag("home-tab-account"),
        contentAlignment = Alignment.Center,
    ) {
        Initials(user, 38.dp)
    }
}

@Composable
private fun Initials(user: NuphosUser, size: androidx.compose.ui.unit.Dp) {
    val colors = MaterialTheme.colorScheme
    Box(Modifier.size(size).clip(CircleShape).background(colors.onSurface.copy(alpha = 0.07f))
        .border(1.dp, colors.onSurface.copy(alpha = 0.10f), CircleShape), contentAlignment = Alignment.Center) {
        Text(user.initials, color = colors.onSurface, fontSize = (size.value * 0.4f).sp, fontWeight = FontWeight.Medium, maxLines = 1)
    }
}

/** What the account sheet opens; Home owns each page and runs it as before. */
class AccountActions(
    val onAgenda: (() -> Unit)?,
    val onRuntimes: () -> Unit,
    val onPlugins: (() -> Unit)?,
    val onSwitchSpace: (() -> Unit)?,
    val onSettings: () -> Unit,
    val onSignOut: () -> Unit,
)

/** The sheet the account tab opens: the person, then the pages that left the top bar (MEP-413). */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MexericaAccountSheet(user: NuphosUser, workspaceName: String?, actions: AccountActions, onDismiss: () -> Unit) {
    var confirmSignOut by remember { mutableStateOf(false) }
    ModalBottomSheet(onDismissRequest = onDismiss) {
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).navigationBarsPadding().testTag("mexerica-account-sheet")) {
            Row(Modifier.fillMaxWidth().padding(horizontal = 24.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                Initials(user, 48.dp)
                Spacer(Modifier.width(14.dp))
                Column(Modifier.weight(1f)) {
                    Text(user.displayName, style = MaterialTheme.typography.titleMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    if (!workspaceName.isNullOrBlank()) Text(workspaceName, style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }
            HorizontalDivider(Modifier.padding(vertical = 8.dp), color = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.08f))
            actions.onAgenda?.let { SheetAction(R.drawable.mexerica_home_calendar, stringResource(R.string.mexerica_home_agenda_title), "account-agenda", it) }
            SheetAction(R.drawable.mexerica_home_computer, stringResource(R.string.home_toolbar_runtimes), "home-runtimes", actions.onRuntimes)
            actions.onPlugins?.let { SheetAction(R.drawable.mexerica_home_plugins, ai.nuphos.android.mexerica.PluginsCopy.NAME, "account-plugins", it) }
            actions.onSwitchSpace?.let { SheetAction(R.drawable.mexerica_home_swap, stringResource(R.string.mexerica_home_switch_space), "account-switch-space", it) }
            SheetAction(R.drawable.mexerica_home_settings, stringResource(R.string.mexerica_home_settings), "account-settings", actions.onSettings)
            HorizontalDivider(Modifier.padding(vertical = 8.dp), color = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.08f))
            SheetAction(R.drawable.mexerica_home_logout, stringResource(R.string.sign_out), "account-sign-out", chevron = false) { confirmSignOut = true }
            Spacer(Modifier.height(16.dp))
        }
    }
    if (confirmSignOut) AlertDialog(
        onDismissRequest = { confirmSignOut = false },
        text = { Text(stringResource(R.string.mexerica_home_sign_out_confirm)) },
        confirmButton = { TextButton(onClick = { confirmSignOut = false; onDismiss(); actions.onSignOut() }) { Text(stringResource(R.string.sign_out)) } },
        dismissButton = { TextButton(onClick = { confirmSignOut = false }) { Text(stringResource(R.string.cancel)) } },
    )
}

@Composable
internal fun SheetAction(icon: Int, label: String, tag: String, onClick: () -> Unit) = SheetAction(icon, label, tag, true, onClick)

@Composable
internal fun SheetAction(icon: Int, label: String, tag: String, chevron: Boolean, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 56.dp).clickable(onClick = onClick).padding(horizontal = 24.dp).testTag(tag),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Icon(painterResource(icon), null, Modifier.size(24.dp), tint = MaterialTheme.colorScheme.onSurface)
        Text(label, Modifier.weight(1f), style = MaterialTheme.typography.bodyLarge)
        if (chevron) Icon(painterResource(R.drawable.mexerica_home_chev_r), null, Modifier.size(18.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}
