package ai.nuphos.android.mexerica.home

import ai.nuphos.android.R
import ai.nuphos.android.model.NuphosUser
import ai.nuphos.android.ui.components.NuphosAvatar
import ai.nuphos.android.ui.theme.IosColor
import ai.nuphos.android.ui.theme.IosText
import ai.nuphos.android.ui.theme.LocalMuted
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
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
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp

/** One line of the Areas page. */
class AreaRow(val icon: Int, val label: String, val tag: String, val open: () -> Unit)

/** Every area that is not Bots, Inbox, Jobs or Search, in the groups the page shows. Search lists them too. */
@Composable
fun areaGroups(actions: AccountActions): List<List<AreaRow>> = listOf(
    listOfNotNull(
        actions.onMail?.let { AreaRow(R.drawable.mexerica_home_mail, stringResource(R.string.mexerica_mail_title), "account-mail", it) },
        actions.onDrive?.let { AreaRow(R.drawable.mexerica_home_drive, stringResource(R.string.mexerica_drive_title), "account-drive", it) },
        actions.onNotes?.let { AreaRow(R.drawable.mexerica_home_notes, stringResource(R.string.mexerica_drawer_notes), "account-notes", it) },
        actions.onPeople?.let { AreaRow(R.drawable.mexerica_home_people, stringResource(R.string.mexerica_drawer_people), "account-people", it) },
        actions.onTower?.let { AreaRow(R.drawable.mexerica_home_tower, stringResource(R.string.mexerica_tower_title), "account-tower", it) },
        actions.onAgenda?.let { AreaRow(R.drawable.mexerica_home_calendar, stringResource(R.string.mexerica_home_agenda_title), "account-agenda", it) },
    ),
    listOfNotNull(
        AreaRow(R.drawable.mexerica_home_computer, stringResource(R.string.home_toolbar_runtimes), "home-runtimes", actions.onRuntimes),
        actions.onVault?.let { AreaRow(R.drawable.mexerica_home_vault, stringResource(R.string.mexerica_drawer_vault), "account-vault", it) },
        actions.onPlugins?.let { AreaRow(R.drawable.mexerica_home_plugins, ai.nuphos.android.mexerica.PluginsCopy.NAME, "account-plugins", it) },
        actions.onMcp?.let { AreaRow(R.drawable.mexerica_home_mcp, "MCP", "account-mcp", it) },
        AreaRow(R.drawable.mexerica_home_settings, stringResource(R.string.mexerica_home_settings), "account-settings", actions.onSettings),
    ),
).filter { it.isNotEmpty() }

/** The last tab: the person and their team, then every area in grouped cards, each opening its own screen. */
@Composable
fun MexericaAreasPage(user: NuphosUser, workspaceName: String?, actions: AccountActions) {
    var confirmSignOut by remember { mutableStateOf(false) }
    Column(
        Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background).verticalScroll(rememberScrollState())
            .padding(horizontal = 16.dp).padding(top = 8.dp, bottom = 16.dp).testTag("home-areas"),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        AreaCard {
            Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                NuphosAvatar(user, 42.dp)
                Column(Modifier.weight(1f)) {
                    Text(user.displayName, style = IosText.headline, color = MaterialTheme.colorScheme.onSurface, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    if (!workspaceName.isNullOrBlank()) Text(workspaceName, style = IosText.footnote, color = LocalMuted.current, maxLines = 1,
                        overflow = TextOverflow.Ellipsis)
                }
            }
            actions.onSwitchSpace?.let {
                AreaDivider()
                AreaLine(AreaRow(R.drawable.mexerica_home_swap, stringResource(R.string.mexerica_home_switch_space), "account-switch-space", it))
            }
        }
        areaGroups(actions).forEach { rows ->
            AreaCard { rows.forEachIndexed { i, row -> if (i > 0) AreaDivider(); AreaLine(row) } }
        }
        AreaCard {
            AreaLine(AreaRow(R.drawable.mexerica_home_logout, stringResource(R.string.sign_out), "account-sign-out") { confirmSignOut = true }, destructive = true)
        }
    }
    if (confirmSignOut) AlertDialog(
        onDismissRequest = { confirmSignOut = false },
        text = { Text(stringResource(R.string.mexerica_home_sign_out_confirm)) },
        confirmButton = { TextButton(onClick = { confirmSignOut = false; actions.onSignOut() }) { Text(stringResource(R.string.sign_out)) } },
        dismissButton = { TextButton(onClick = { confirmSignOut = false }) { Text(stringResource(R.string.cancel)) } },
    )
}

/** Rows that belong together, on one raised card. */
@Composable
internal fun AreaCard(modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    val shape = RoundedCornerShape(14.dp)
    Column(modifier.fillMaxWidth().clip(shape).background(IosColor.raised).border(0.75.dp, IosColor.outline, shape)) { content() }
}

@Composable
internal fun AreaDivider() = HorizontalDivider(Modifier.padding(start = 50.dp), color = MaterialTheme.colorScheme.outlineVariant)

@Composable
private fun AreaLine(row: AreaRow, destructive: Boolean = false) {
    val ink = if (destructive) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurface
    Row(
        Modifier.fillMaxWidth().heightIn(min = 50.dp).clickable(role = Role.Button, onClick = row.open).padding(horizontal = 16.dp, vertical = 8.dp).testTag(row.tag),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Icon(painterResource(row.icon), null, Modifier.size(20.dp), tint = ink)
        Text(row.label, Modifier.weight(1f), style = IosText.callout, color = ink)
        if (!destructive) Icon(painterResource(R.drawable.mexerica_home_chev_r), null, Modifier.size(15.dp), tint = LocalMuted.current)
    }
}
