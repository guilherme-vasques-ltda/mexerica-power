package ai.nuphos.android.mexerica.home

import ai.nuphos.android.NuphosApplication
import ai.nuphos.android.R
import ai.nuphos.android.model.HomePage
import ai.nuphos.android.model.NuphosUser
import ai.nuphos.android.model.Team
import ai.nuphos.android.session.AgentStore
import ai.nuphos.android.session.AiAccess
import ai.nuphos.android.session.ComposerDrafts
import ai.nuphos.android.ui.LocalAuthSession
import androidx.compose.foundation.layout.size
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalResources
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
    val auth = LocalAuthSession.current
    val resources = LocalResources.current
    val incoming = (LocalContext.current.applicationContext as NuphosApplication).incomingShares
    return remember(nav, store, home, scope, auth, resources, incoming) {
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
            openProject = { project -> home.searchOpen = false; selectPage(HomePage.Agent); home.tasksMode = TasksMode.List; home.projects?.opened = project },
            askBerga = ask@{ query, inSearch ->
                val account = auth.user?.id ?: return@ask null
                val team = home.teamId ?: return@ask null
                val origin = nav.currentBackStackEntry ?: return@ask null
                val generation = auth.generation
                val workspace = store.workspaceRevision
                val allowed = AiAccess.bind(home.token)
                fun current() = inSearch() && home.searchOpen && nav.currentBackStackEntry === origin && home.berga.enabled && allowed() &&
                    auth.user?.id == account && auth.generation == generation && auth.token == home.token &&
                    store.selectedTeam?.id == team && store.workspaceRevision == workspace

                if (!current() || home.berga.opening) return@ask null
                val sessionId = home.berga.open() ?: return@ask null
                if (!current()) return@ask null
                val lease = auth.composerDrafts.bind(account, team, ComposerDrafts.Destination.Chat(sessionId), ::current)
                    ?: throw IllegalStateException()
                check(incoming.isBound(account))
                val question = resources.getString(R.string.mexerica_look_find, query)
                val existing = incoming.text(lease.key) ?: lease.text

                BergaSearchDraft(
                    needsConfirmation = existing.isNotBlank() && SearchText.addingBergaQuestion(existing, question) != existing,
                    save = save@{
                        if (!current()) return@save false
                        val shared = incoming.text(lease.key)
                        val draft = shared ?: lease.text
                        val next = SearchText.addingBergaQuestion(draft, question)
                        if (shared != null && next != draft && !incoming.replaceDraftText(lease.key, shared, next, ::current)) {
                            return@save false
                        }
                        current() && lease.write(next)
                    },
                    open = {
                        if (current()) {
                            home.searchOpen = false
                            selectPage(HomePage.Chats)
                            nav.navigate("conversation/${android.net.Uri.encode(sessionId)}") { launchSingleTop = true }
                        }
                    },
                )
            },
        )
    }
}

/** [base] with the areas this home opens itself, each present only when the server and the plan allow it. */
fun MexericaHome.areaActions(aiAllowed: Boolean, base: AccountActions): AccountActions {
    val inTeam = aiAllowed && teamId != null
    return AccountActions(
        onAgenda = base.onAgenda, onRuntimes = base.onRuntimes, onPlugins = base.onPlugins, onSwitchSpace = base.onSwitchSpace,
        onSettings = base.onSettings, onSignOut = base.onSignOut,
        onNotes = { notesOpen = true }.takeIf { inTeam },
        onDrive = { driveOpen = true }.takeIf { inTeam && storage.drive },
        onMail = { mailOpen = true }.takeIf { aiAllowed && mail?.offered == true },
        onPeople = { peopleOpen = true }.takeIf { inTeam },
        onTower = { towerOpen = true }.takeIf { inTeam },
        onVault = { vaultOpen = true },
        onMcp = { mcpOpen = true }.takeIf { inTeam },
    )
}

/**
 * Home overlays: Leading Atalhos Drawer, Mexerica Plugins, Notes, People,
 * Control Tower, Vault, and Session sheets.
 */
@Composable
fun MexericaHomeOverlays(
    home: MexericaHome,
    current: HomePage,
    user: NuphosUser,
    teams: List<Team>,
    selectedTeamId: String?,
    inboxCount: Int,
    aiAllowed: Boolean,
    onSelectTeam: (Team) -> Unit,
    onSelectPage: (HomePage) -> Unit,
    openConversation: (String) -> Unit,
    actions: AccountActions,
) {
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
            actions = actions,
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
