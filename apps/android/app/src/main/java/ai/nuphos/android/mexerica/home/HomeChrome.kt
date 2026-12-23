package ai.nuphos.android.mexerica.home

import ai.nuphos.android.R
import ai.nuphos.android.model.HomePage
import ai.nuphos.android.model.NuphosUser
import ai.nuphos.android.ui.theme.LocalAttention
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
import androidx.compose.ui.graphics.Color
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
 * Compact Material 3 bottom navigation bar (56 dp content height):
 * Agents · Tasks · Inbox (with live badge) · Accounts (avatar). Search lives in the top bar.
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
    Surface(
        color = colors.surfaceContainerLow,
        tonalElevation = 1.dp,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column {
            HorizontalDivider(color = colors.outlineVariant.copy(alpha = 0.6f))
            Row(
                Modifier
                    .fillMaxWidth()
                    .navigationBarsPadding()
                    .height(56.dp)
                    .padding(horizontal = 8.dp)
                    .selectableGroup()
                    .semantics { paneTitle = tabsLabel },
                verticalAlignment = Alignment.CenterVertically,
            ) {
                val page = current.takeUnless { home.searchOpen }
                BarTab(
                    icon = R.drawable.mexerica_home_bots,
                    label = stringResource(R.string.mexerica_nav_agents),
                    selected = page == HomePage.Chats,
                    tag = "home-tab-${HomePage.Chats.route}",
                ) { onSelect(HomePage.Chats) }
                BarTab(
                    icon = R.drawable.mexerica_home_tasks,
                    label = stringResource(R.string.page_agent),
                    selected = page == HomePage.Agent,
                    tag = "home-tab-${HomePage.Agent.route}",
                ) { onSelect(HomePage.Agent) }
                BarTab(
                    icon = R.drawable.mexerica_home_inbox,
                    label = stringResource(R.string.shell_page_inbox),
                    selected = page == HomePage.Inbox,
                    tag = "home-tab-${HomePage.Inbox.route}",
                    badge = inboxCount.takeIf { it > 0 },
                ) { onSelect(HomePage.Inbox) }
                AccountTab(user, onAccount)
            }
        }
    }
}

@Composable
private fun androidx.compose.foundation.layout.RowScope.BarTab(
    icon: Int,
    label: String,
    selected: Boolean,
    tag: String,
    badge: Int? = null,
    onClick: () -> Unit,
) {
    val colors = MaterialTheme.colorScheme
    val badgeLabel = badge?.let { stringResource(R.string.shell_inbox_badge, it) }
    val pillBg = if (selected) colors.surfaceVariant else Color.Transparent
    val iconTint = if (selected) colors.primary else colors.onSurfaceVariant
    Column(
        Modifier
            .weight(1f)
            .height(52.dp)
            .selectable(selected = selected, role = Role.Tab, onClick = onClick)
            .semantics { contentDescription = listOfNotNull(label, badgeLabel).joinToString(", ") }
            .testTag(tag),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(2.dp, Alignment.CenterVertically),
    ) {
        Box(
            Modifier
                .width(52.dp)
                .height(26.dp)
                .clip(RoundedCornerShape(13.dp))
                .background(pillBg),
            contentAlignment = Alignment.Center,
        ) {
            Icon(painterResource(icon), null, Modifier.size(19.dp), tint = iconTint)
            if (badge != null) {
                Box(
                    Modifier
                        .offset(x = 12.dp, y = (-7).dp)
                        .sizeIn(minWidth = 16.dp, minHeight = 16.dp)
                        .clip(CircleShape)
                        .background(LocalAttention.current)
                        .border(1.5.dp, colors.surfaceContainerLow, CircleShape)
                        .padding(horizontal = 4.dp)
                        .testTag("inbox-badge"),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        if (badge > 99) "99+" else "$badge",
                        color = colors.onPrimary,
                        fontSize = 9.5.sp,
                        fontWeight = FontWeight.SemiBold,
                        maxLines = 1,
                    )
                }
            }
        }
        Text(
            label,
            fontSize = 11.sp,
            lineHeight = 12.sp,
            fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Medium,
            color = if (selected) colors.primary else colors.onSurfaceVariant,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

@Composable
private fun androidx.compose.foundation.layout.RowScope.AccountTab(user: NuphosUser, onClick: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    val label = stringResource(R.string.mexerica_nav_accounts)
    Column(
        Modifier
            .weight(1f)
            .height(52.dp)
            .clickable(role = Role.Button, onClickLabel = label, onClick = onClick)
            .semantics { contentDescription = label }
            .testTag("home-tab-account"),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(2.dp, Alignment.CenterVertically),
    ) {
        Box(Modifier.height(26.dp), contentAlignment = Alignment.Center) {
            Initials(user, 22.dp)
        }
        Text(
            label,
            fontSize = 11.sp,
            lineHeight = 12.sp,
            fontWeight = FontWeight.Medium,
            color = colors.onSurfaceVariant,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

@Composable
private fun Initials(user: NuphosUser, size: androidx.compose.ui.unit.Dp) {
    val colors = MaterialTheme.colorScheme
    Box(
        Modifier.size(size).clip(CircleShape).background(colors.surfaceVariant)
            .border(1.dp, colors.outlineVariant, CircleShape),
        contentAlignment = Alignment.Center,
    ) {
        Text(user.initials, color = colors.onSurface, fontSize = (size.value * 0.42f).sp, fontWeight = FontWeight.SemiBold, maxLines = 1)
    }
}

/** What the account sheet and Atalhos drawer open; Home owns each destination. */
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

/** The sheet the Accounts tab opens: the person + every native mobile area. */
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
                    if (!workspaceName.isNullOrBlank()) Text(
                        workspaceName,
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
            HorizontalDivider(Modifier.padding(vertical = 8.dp), color = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.08f))
            actions.onMail?.let { SheetAction(R.drawable.mexerica_home_mail, stringResource(R.string.mexerica_mail_title), "account-mail", it) }
            actions.onDrive?.let { SheetAction(R.drawable.mexerica_home_drive, stringResource(R.string.mexerica_drive_title), "account-drive", it) }
            actions.onNotes?.let { SheetAction(R.drawable.mexerica_home_notes, stringResource(R.string.mexerica_drawer_notes), "account-notes", it) }
            actions.onPeople?.let { SheetAction(R.drawable.mexerica_home_people, stringResource(R.string.mexerica_drawer_people), "account-people", it) }
            actions.onTower?.let { SheetAction(R.drawable.mexerica_home_tower, stringResource(R.string.mexerica_tower_title), "account-tower", it) }
            actions.onAgenda?.let { SheetAction(R.drawable.mexerica_home_calendar, stringResource(R.string.mexerica_home_agenda_title), "account-agenda", it) }
            HorizontalDivider(Modifier.padding(vertical = 8.dp), color = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.08f))
            SheetAction(R.drawable.mexerica_home_computer, stringResource(R.string.home_toolbar_runtimes), "home-runtimes", actions.onRuntimes)
            actions.onVault?.let { SheetAction(R.drawable.mexerica_home_vault, stringResource(R.string.mexerica_drawer_vault), "account-vault", it) }
            actions.onPlugins?.let { SheetAction(R.drawable.mexerica_home_plugins, ai.nuphos.android.mexerica.PluginsCopy.NAME, "account-plugins", it) }
            actions.onMcp?.let { SheetAction(R.drawable.mexerica_home_mcp, "MCP", "account-mcp", it) }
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
        Modifier.fillMaxWidth().heightIn(min = 52.dp).clickable(onClick = onClick).padding(horizontal = 24.dp).testTag(tag),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Icon(painterResource(icon), null, Modifier.size(22.dp), tint = MaterialTheme.colorScheme.onSurface)
        Text(label, Modifier.weight(1f), style = MaterialTheme.typography.bodyLarge)
        if (chevron) Icon(painterResource(R.drawable.mexerica_home_chev_r), null, Modifier.size(18.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}
