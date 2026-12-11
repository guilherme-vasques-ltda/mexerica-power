package ai.nuphos.android.mexerica.home

import ai.nuphos.android.R
import ai.nuphos.android.model.HomePage
import ai.nuphos.android.model.NuphosUser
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
            openInbox = { home.searchOpen = false; selectPage(HomePage.Inbox) },
        )
    }
}

/** What Home shows over its pages for MEP-413: the account sheet, Mexerica Plugins and the Sessions' sheets. */
@Composable
fun MexericaHomeOverlays(home: MexericaHome, user: NuphosUser, workspaceName: String?, aiAllowed: Boolean, actions: AccountActions) {
    if (home.accountOpen) MexericaAccountSheet(user, workspaceName, AccountActions(
        onAgenda = actions.onAgenda?.let { open -> { home.accountOpen = false; open() } },
        onRuntimes = { home.accountOpen = false; actions.onRuntimes() },
        onPlugins = actions.onPlugins?.let { open -> { home.accountOpen = false; open() } },
        onSwitchSpace = actions.onSwitchSpace?.let { open -> { home.accountOpen = false; open() } },
        onSettings = { home.accountOpen = false; actions.onSettings() },
        onSignOut = actions.onSignOut,
    )) { home.accountOpen = false }
    if (home.pluginsOpen && aiAllowed) ai.nuphos.android.ui.profile.PushedPage(ai.nuphos.android.mexerica.PluginsCopy.NAME, { home.pluginsOpen = false },
        titleTag = "account-plugins-title") {
        ai.nuphos.android.ui.connectors.ConnectorsPage()
    }
    BotSectionsOverlays(home)
}
