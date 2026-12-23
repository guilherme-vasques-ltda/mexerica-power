package ai.nuphos.android.mexerica.home

import ai.nuphos.android.R
import ai.nuphos.android.model.HomePage
import ai.nuphos.android.model.NuphosUser
import ai.nuphos.android.model.Team
import ai.nuphos.android.session.AgentStore
import androidx.compose.foundation.layout.size
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.navigation.NavHostController
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/** The Bots "+" menu's New session and New task (MEP-413), after New bot. */
@Composable
fun MexericaCreateItems(home: MexericaHome, enabled: Boolean, close: () -> Unit, newTask: () -> Unit) {
    if (home.sectionsReady) DropdownMenuItem(
        text = { Text(stringResource(R.string.mexerica_home_new_section)) },
        leadingIcon = { Icon(painterResource(R.drawable.mexerica_home_session_add), null, Modifier.size(22.dp)) },
        onClick = { close(); home.newSection() },
        modifier = Modifier.testTag("home-new-section"),
    )
    DropdownMenuItem(
        text = { Text(stringResource(R.string.home_toolbar_new_task)) },
        leadingIcon = { Icon(painterResource(R.drawable.mexerica_home_tasks), null, Modifier.size(22.dp)) },
        onClick = { if (enabled) { close(); newTask() } },
        enabled = enabled,
        modifier = Modifier.testTag("home-new-task"),
    )
}

/** Search results open as the lists open them: a Bot's chat, a Task, the Inbox. */
@Composable
fun rememberSearchActions(nav: NavHostController, store: AgentStore, home: MexericaHome, selectPage: (HomePage) -> Unit): SearchActions {
    val scope = rememberCoroutineScope()
    return remember(nav, store, home, scope) {
        SearchActions(
            openBot = { row ->
                if (row.isChannel) nav.navigate("channel/${android.net.Uri.encode(row.sessionId)}") { launchSingleTop = true }
                else scope.launch(Dispatchers.Main.immediate) {
                    val chat = store.openBotChat(row.sessionId) ?: return@launch
                    nav.navigate("channel/${android.net.Uri.encode(chat)}") { launchSingleTop = true }
                }
            },
            openTask = { row -> nav.navigate("conversation/${android.net.Uri.encode(row.sessionId)}") { launchSingleTop = true } },
            openMessage = { hit ->
                ai.nuphos.android.mexerica.messagesearch.MessageTarget.pending[hit.sessionId] = hit.target
                nav.navigate("${if (hit.isChannel) "channel" else "conversation"}/${android.net.Uri.encode(hit.sessionId)}") { launchSingleTop = true }
            },
            openInbox = { home.searchOpen = false; selectPage(HomePage.Inbox) },
        )
    }
}

/**
 * Home overlays: Account sheet, Leading Atalhos Drawer, Mexerica Plugins, Notes, People,
 * Control Tower, Vault, and Session sheets.
 */
@Composable
fun MexericaHomeOverlays(
    home: MexericaHome,
    current: HomePage,
    user: NuphosUser,
    teams: List<Team>,
    selectedTeamId: String?,
    workspaceName: String?,
    inboxCount: Int,
    aiAllowed: Boolean,
    onSelectTeam: (Team) -> Unit,
    onSelectPage: (HomePage) -> Unit,
    openConversation: (String) -> Unit,
    actions: AccountActions,
) {
    val wrapped = AccountActions(
        onAgenda = actions.onAgenda?.let { open -> { home.accountOpen = false; open() } },
        onRuntimes = { home.accountOpen = false; actions.onRuntimes() },
        onPlugins = actions.onPlugins?.let { open -> { home.accountOpen = false; open() } },
        onSwitchSpace = actions.onSwitchSpace?.let { open -> { home.accountOpen = false; open() } },
        onSettings = { home.accountOpen = false; actions.onSettings() },
        onSignOut = actions.onSignOut,
        onNotes = { home.accountOpen = false; home.notesOpen = true }.takeIf { aiAllowed && home.teamId != null },
        onDrive = { home.accountOpen = false; home.driveOpen = true }.takeIf { aiAllowed && home.teamId != null && home.storage.drive },
        onMail = { home.accountOpen = false; home.mailOpen = true }.takeIf { aiAllowed && home.mail?.state != null },
        onPeople = { home.accountOpen = false; home.peopleOpen = true }.takeIf { aiAllowed && home.teamId != null },
        onTower = { home.accountOpen = false; home.towerOpen = true }.takeIf { aiAllowed && home.teamId != null },
        onVault = { home.accountOpen = false; home.vaultOpen = true },
        onMcp = { home.accountOpen = false; home.mcpOpen = true }.takeIf { aiAllowed && home.teamId != null },
    )

    if (home.accountOpen) {
        MexericaAccountSheet(user, workspaceName, wrapped) { home.accountOpen = false }
    }
    if (home.drawerOpen) {
        MexericaAtalhosDrawer(
            current = current,
            home = home,
            user = user,
            teams = teams,
            selectedTeamId = selectedTeamId,
            inboxCount = inboxCount,
            onSelectTeam = onSelectTeam,
            onSelectPage = onSelectPage,
            actions = wrapped,
            onDismiss = { home.drawerOpen = false },
        )
    }
    if (home.pluginsOpen && aiAllowed) {
        ai.nuphos.android.ui.profile.PushedPage(
            ai.nuphos.android.mexerica.PluginsCopy.NAME,
            { home.pluginsOpen = false },
            titleTag = "account-plugins-title",
        ) {
            ai.nuphos.android.ui.connectors.ConnectorsPage()
        }
    }
    val teamId = home.teamId
    if (home.mcpOpen && aiAllowed && teamId != null) {
        ai.nuphos.android.mexerica.officialmcp.MexericaMcpPage(
            token = home.token,
            teamId = teamId,
            userId = user.id,
            openPlugins = { home.pluginsOpen = true },
            onBack = { home.mcpOpen = false },
        )
    }
    if (home.notesOpen && aiAllowed && teamId != null) {
        ai.nuphos.android.mexerica.notes.MexericaNotesPage(
            token = home.token,
            teamId = teamId,
            userId = user.id,
            onBack = { home.notesOpen = false },
        )
    }
    if (home.driveOpen && aiAllowed && teamId != null) {
        ai.nuphos.android.mexerica.files.MexericaDrivePage(
            token = home.token,
            teamId = teamId,
            userId = user.id,
            capabilities = home.storage,
            onBack = { home.driveOpen = false },
        )
    }
    val mail = home.mail
    if (home.mailOpen && aiAllowed && mail != null) {
        ai.nuphos.android.mexerica.mail.MexericaMailPage(
            store = mail,
            openConnectors = { home.mailOpen = false; home.pluginsOpen = true },
            onBack = { home.mailOpen = false },
        )
    }
    if (home.peopleOpen && aiAllowed && teamId != null) {
        ai.nuphos.android.mexerica.people.MexericaPeoplePage(
            token = home.token,
            teamId = teamId,
            userId = user.id,
            openConversation = openConversation,
            onBack = { home.peopleOpen = false },
        )
    }
    if (home.towerOpen && aiAllowed && teamId != null) {
        ai.nuphos.android.mexerica.berga.MexericaTowerPage(
            token = home.token,
            teamId = teamId,
            openSession = openConversation,
            onBack = { home.towerOpen = false },
        )
    }
    if (home.vaultOpen) {
        ai.nuphos.android.ui.vault.VaultPage(onDismiss = { home.vaultOpen = false })
    }
    BotSectionsOverlays(home)
}
