package ai.nuphos.android.mexerica.home

import ai.nuphos.android.R
import ai.nuphos.android.model.HomePage
import ai.nuphos.android.model.NuphosUser
import ai.nuphos.android.model.Team
import ai.nuphos.android.ui.theme.LocalAttention
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.sizeIn
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.foundation.gestures.detectHorizontalDragGestures

/**
 * Leading-edge Material 3 Atalhos drawer opened via the top-left menu button:
 * My accounts switcher + 3x3 square flat monochrome Mexerica shortcut tiles + bottom quick pills.
 */
@Composable
fun MexericaAtalhosDrawer(
    current: HomePage,
    home: MexericaHome,
    user: NuphosUser,
    teams: List<Team>,
    selectedTeamId: String?,
    inboxCount: Int,
    onSelectTeam: (Team) -> Unit,
    onSelectPage: (HomePage) -> Unit,
    actions: AccountActions,
    onDismiss: () -> Unit,
) {
    BackHandler(onBack = onDismiss)
    val colors = MaterialTheme.colorScheme
    val isRtl = LocalLayoutDirection.current == LayoutDirection.Rtl
    Box(
        Modifier
            .fillMaxSize()
            .background(Color.Black.copy(alpha = 0.32f))
            .clickable(
                interactionSource = remember { MutableInteractionSource() },
                indication = null,
                onClick = onDismiss,
            )
            .testTag("mexerica-atalhos-drawer"),
    ) {
        Surface(
            modifier = Modifier
                .width(314.dp)
                .fillMaxHeight()
                .pointerInput(isRtl) {
                    var total = 0f
                    detectHorizontalDragGestures(
                        onDragStart = { total = 0f },
                        onHorizontalDrag = { _, dragAmount -> total += dragAmount },
                        onDragEnd = {
                            val towardEdge = if (isRtl) total else -total
                            if (towardEdge > 64.dp.toPx()) onDismiss()
                        },
                    )
                }
                .clickable(
                    interactionSource = remember { MutableInteractionSource() },
                    indication = null,
                    onClick = {},
                ),
            shape = RoundedCornerShape(topEnd = 24.dp, bottomEnd = 24.dp),
            color = colors.background,
        ) {
            Column(
                Modifier
                    .fillMaxSize()
                    .statusBarsPadding()
                    .navigationBarsPadding()
                    .padding(horizontal = 12.dp, vertical = 8.dp),
            ) {
                // Header
                Row(
                    Modifier.fillMaxWidth().height(48.dp).padding(horizontal = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        "Mexerica",
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.SemiBold,
                        color = colors.onSurface,
                        modifier = Modifier.weight(1f),
                    )
                    IconButton(onClick = onDismiss, modifier = Modifier.size(48.dp)) {
                        Icon(
                            painterResource(R.drawable.mexerica_home_x),
                            contentDescription = stringResource(R.string.mexerica_close),
                            modifier = Modifier.size(18.dp),
                            tint = colors.onSurface,
                        )
                    }
                }

                Column(
                    Modifier
                        .weight(1f)
                        .verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    // My accounts section
                    Text(
                        stringResource(R.string.mexerica_drawer_accounts),
                        style = MaterialTheme.typography.labelLarge,
                        color = colors.onSurfaceVariant,
                        modifier = Modifier.padding(horizontal = 4.dp, vertical = 2.dp),
                    )
                    Surface(
                        shape = RoundedCornerShape(16.dp),
                        color = colors.surfaceContainer,
                        border = BorderStroke(1.dp, colors.outlineVariant),
                    ) {
                        Column(Modifier.fillMaxWidth()) {
                            val shownTeams = teams.take(3)
                            if (shownTeams.isEmpty()) {
                                AccountTileRow(
                                    title = user.displayName,
                                    subtitle = user.email,
                                    initials = user.initials,
                                    selected = true,
                                    onClick = { onDismiss(); actions.onSwitchSpace?.invoke() },
                                )
                            } else {
                                shownTeams.forEachIndexed { idx, team ->
                                    val active = team.id == selectedTeamId
                                    val initials = team.name.trim().split(Regex("\\s+")).take(2)
                                        .mapNotNull { it.firstOrNull()?.uppercaseChar() }.joinToString("").ifEmpty { "M" }
                                    AccountTileRow(
                                        title = team.name,
                                        subtitle = user.email,
                                        initials = initials,
                                        selected = active,
                                        onClick = {
                                            if (!active) onSelectTeam(team)
                                            onDismiss()
                                        },
                                    )
                                    if (idx < shownTeams.lastIndex) {
                                        HorizontalDivider(color = colors.outlineVariant.copy(alpha = 0.6f))
                                    }
                                }
                                if (actions.onSwitchSpace != null) {
                                    HorizontalDivider(color = colors.outlineVariant.copy(alpha = 0.6f))
                                    Row(
                                        Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag("home-workspace-picker").clickable {
                                            onDismiss()
                                            actions.onSwitchSpace.invoke()
                                        }.padding(horizontal = 12.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                    ) {
                                        Text(
                                            stringResource(R.string.mexerica_home_switch_space),
                                            style = MaterialTheme.typography.labelLarge,
                                            color = colors.primary,
                                            modifier = Modifier.weight(1f),
                                        )
                                        Icon(painterResource(R.drawable.mexerica_home_chev_r), null, Modifier.size(14.dp), tint = colors.onSurfaceVariant)
                                    }
                                }
                            }
                        }
                    }

                    // Shortcuts 3x3 square tile grid
                    Text(
                        stringResource(R.string.mexerica_drawer_shortcuts),
                        style = MaterialTheme.typography.labelLarge,
                        color = colors.onSurfaceVariant,
                        modifier = Modifier.padding(horizontal = 4.dp, vertical = 2.dp),
                    )

                    val tiles = listOf(
                        DrawerTile(R.drawable.mexerica_home_bots, stringResource(R.string.mexerica_nav_agents), !home.searchOpen && current == HomePage.Chats, 0, enabled = true) {
                            onDismiss(); home.searchOpen = false; onSelectPage(HomePage.Chats)
                        },
                        DrawerTile(R.drawable.mexerica_home_inbox, stringResource(R.string.shell_page_inbox), !home.searchOpen && current == HomePage.Inbox, inboxCount, enabled = true) {
                            onDismiss(); home.searchOpen = false; onSelectPage(HomePage.Inbox)
                        },
                        DrawerTile(R.drawable.mexerica_home_calendar, stringResource(R.string.mexerica_drawer_calendar), false, 0, enabled = actions.onAgenda != null) {
                            onDismiss(); actions.onAgenda?.invoke()
                        },
                        DrawerTile(R.drawable.mexerica_home_tasks, stringResource(R.string.page_agent), !home.searchOpen && current == HomePage.Agent, 0, enabled = true) {
                            onDismiss(); home.searchOpen = false; onSelectPage(HomePage.Agent)
                        },
                        DrawerTile(R.drawable.mexerica_home_people, stringResource(R.string.mexerica_drawer_people), false, 0, enabled = actions.onPeople != null) {
                            onDismiss(); actions.onPeople?.invoke()
                        },
                        DrawerTile(R.drawable.mexerica_home_notes, stringResource(R.string.mexerica_drawer_notes), false, 0, enabled = actions.onNotes != null) {
                            onDismiss(); actions.onNotes?.invoke()
                        },
                        DrawerTile(R.drawable.mexerica_home_tower, stringResource(R.string.mexerica_drawer_tower), false, 0, enabled = actions.onTower != null) {
                            onDismiss(); actions.onTower?.invoke()
                        },
                        DrawerTile(R.drawable.mexerica_home_plugins, stringResource(R.string.mexerica_drawer_plugins), false, 0, enabled = actions.onPlugins != null) {
                            onDismiss(); actions.onPlugins?.invoke()
                        },
                        DrawerTile(R.drawable.mexerica_home_mcp, "MCP", false, 0, enabled = actions.onMcp != null) {
                            onDismiss(); actions.onMcp?.invoke()
                        },
                    ) + listOfNotNull(actions.onDrive?.let { open ->
                        DrawerTile(R.drawable.mexerica_home_drive, stringResource(R.string.mexerica_drive_title), false, 0) { onDismiss(); open() }
                    }, actions.onMail?.let { open ->
                        DrawerTile(R.drawable.mexerica_home_mail, stringResource(R.string.mexerica_mail_title), false, 0) { onDismiss(); open() }
                    })

                    tiles.chunked(3).forEach { row ->
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            row.forEach { tile ->
                                ShortcutSquareTile(tile, Modifier.weight(1f))
                            }
                            repeat(3 - row.size) { Spacer(Modifier.weight(1f)) }
                        }
                    }

                    Spacer(Modifier.height(4.dp))
                }

                // Bottom quick pills: Computers, Vault, Settings
                Row(
                    Modifier.fillMaxWidth().padding(top = 8.dp, bottom = 4.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    FooterPill(
                        icon = R.drawable.mexerica_home_computer,
                        label = stringResource(R.string.mexerica_drawer_computers),
                        modifier = Modifier.weight(1.15f),
                        onClick = { onDismiss(); actions.onRuntimes() },
                    )
                    FooterPill(
                        icon = R.drawable.mexerica_home_vault,
                        label = stringResource(R.string.mexerica_drawer_vault),
                        modifier = Modifier.weight(0.95f),
                        onClick = { onDismiss(); actions.onVault?.invoke() },
                    )
                    Surface(
                        shape = RoundedCornerShape(14.dp),
                        color = colors.surfaceContainer,
                        border = BorderStroke(1.dp, colors.outlineVariant),
                        modifier = Modifier.size(48.dp).clip(RoundedCornerShape(14.dp))
                            .clickable(role = Role.Button, onClick = { onDismiss(); actions.onSettings() }),
                    ) {
                        Box(contentAlignment = Alignment.Center) {
                            Icon(
                                painterResource(R.drawable.mexerica_home_settings),
                                contentDescription = stringResource(R.string.mexerica_home_settings),
                                modifier = Modifier.size(20.dp),
                                tint = colors.onSurface,
                            )
                        }
                    }
                }
            }
        }
    }
}

private data class DrawerTile(
    val icon: Int,
    val label: String,
    val active: Boolean,
    val badge: Int,
    val enabled: Boolean = true,
    val onClick: () -> Unit,
)

@Composable
private fun AccountTileRow(title: String, subtitle: String, initials: String, selected: Boolean, onClick: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    Row(
        Modifier.fillMaxWidth().heightIn(min = 56.dp).clickable(onClick = onClick).padding(horizontal = 12.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Box(
            Modifier.size(34.dp).clip(CircleShape).background(colors.surfaceVariant),
            contentAlignment = Alignment.Center,
        ) {
            Text(initials, style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.SemiBold, color = colors.onSurface)
        }
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (subtitle.isNotBlank()) {
                Text(subtitle, style = MaterialTheme.typography.bodySmall, color = colors.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
        if (selected) {
            Icon(painterResource(R.drawable.mexerica_home_check), null, Modifier.size(16.dp), tint = colors.primary)
        }
    }
}

@Composable
private fun ShortcutSquareTile(tile: DrawerTile, modifier: Modifier) {
    val colors = MaterialTheme.colorScheme
    val border = if (tile.active) BorderStroke(1.25.dp, colors.primary.copy(alpha = 0.5f)) else BorderStroke(1.dp, colors.outlineVariant)
    val cardBg = if (tile.active) colors.primary.copy(alpha = 0.08f) else colors.surfaceContainer
    val badgeBg = if (tile.active) colors.primary else colors.surfaceVariant
    val iconTint = if (tile.active) colors.onPrimary else colors.onSurface

    Surface(
        shape = RoundedCornerShape(16.dp),
        color = cardBg,
        border = border,
        modifier = modifier.heightIn(min = 96.dp).alpha(if (tile.enabled) 1f else 0.42f)
            .clip(RoundedCornerShape(16.dp))
            .clickable(enabled = tile.enabled, role = Role.Button, onClick = tile.onClick),
    ) {
        Box(Modifier.fillMaxWidth().padding(horizontal = 4.dp, vertical = 8.dp), contentAlignment = Alignment.Center) {
            Column(
                Modifier.fillMaxWidth(),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterVertically),
            ) {
                Box(
                    Modifier.size(40.dp).clip(RoundedCornerShape(12.dp)).background(badgeBg),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(painterResource(tile.icon), contentDescription = null, modifier = Modifier.size(22.dp), tint = iconTint)
                }
                Text(
                    tile.label,
                    style = MaterialTheme.typography.labelMedium,
                    fontWeight = if (tile.active) FontWeight.SemiBold else FontWeight.Medium,
                    color = if (tile.active) colors.primary else colors.onSurface,
                    textAlign = TextAlign.Center,
                    minLines = 2,
                )
            }
            if (tile.badge > 0) {
                Box(
                    Modifier.align(Alignment.TopEnd).sizeIn(minWidth = 18.dp, minHeight = 18.dp)
                        .clip(CircleShape).background(LocalAttention.current).padding(horizontal = 4.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        if (tile.badge > 99) "99+" else "${tile.badge}",
                        color = colors.onPrimary,
                        fontSize = 10.sp,
                        fontWeight = FontWeight.SemiBold,
                        maxLines = 1,
                    )
                }
            }
        }
    }
}

@Composable
private fun FooterPill(icon: Int, label: String, modifier: Modifier, onClick: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    Surface(
        shape = RoundedCornerShape(14.dp),
        color = colors.surfaceContainer,
        border = BorderStroke(1.dp, colors.outlineVariant),
        modifier = modifier.height(48.dp).clip(RoundedCornerShape(14.dp)).clickable(role = Role.Button, onClick = onClick),
    ) {
        Row(
            Modifier.fillMaxSize().padding(horizontal = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterHorizontally),
        ) {
            Icon(painterResource(icon), contentDescription = null, modifier = Modifier.size(18.dp), tint = colors.onSurfaceVariant)
            Text(label, fontSize = 12.sp, fontWeight = FontWeight.Medium, color = colors.onSurface, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}
