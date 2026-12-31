package ai.nuphos.android.mexerica.settings

import ai.nuphos.android.R
import ai.nuphos.android.mexerica.home.SearchText
import androidx.compose.runtime.Composable
import androidx.compose.ui.res.stringResource

/** The rows of Settings, one for each subject, and the page each opens. */
enum class SettingsPage(val icon: Int, val title: Int, val tag: String) {
    Appearance(R.drawable.entity_lucide_moon, R.string.mexerica_look_appearance, "settings-appearance"),
    Notifications(R.drawable.settings_lucide_bell, R.string.account_notifications, "settings-notifications"),
    Voice(R.drawable.composer_lucide_mic, R.string.mexerica_look_voice, "settings-voice"),
    Conversation(R.drawable.share_lucide_message_circle, R.string.mexerica_files_folder_conversations, "settings-conversation"),
    Connectors(R.drawable.account_connectors, R.string.account_connectors, "settings-connectors"),
    Vault(R.drawable.composer_lucide_key_round, R.string.vault_title, "settings-vault"),
    Pages(R.drawable.dock_lucide_globe, R.string.mexerica_pages_title, "settings-pages"),
    Computers(R.drawable.bot_access_laptop, R.string.composer_computers, "settings-computers"),
    Team(R.drawable.home_lucide_users, R.string.profile_workspace, "settings-team"),
    Security(R.drawable.chat_lucide_shield, R.string.mexerica_settings_security, "settings-security"),
    About(R.drawable.mexerica_lucide_circle_help, R.string.mexerica_about_title, "settings-about"),
    Deletion(R.drawable.box_delete_trash, R.string.account_delete_account, "settings-deletion");

    companion object {
        /** The same headings as on the computer. */
        val groups = listOf(
            SettingsGroup(R.string.mexerica_settings_you, listOf(Appearance, Notifications)),
            SettingsGroup(R.string.mexerica_settings_agents, listOf(Conversation, Voice, Connectors, Vault, Pages)),
            SettingsGroup(R.string.mexerica_settings_team, listOf(Team, Computers, Security)),
            SettingsGroup(R.string.mexerica_settings_help, listOf(About)),
            SettingsGroup(null, listOf(Deletion)),
        )
    }
}

/** Pages under one heading of the list. */
class SettingsGroup<T>(val title: Int?, val rows: List<T>)

/** A page as the list shows it: its name and [holds], the settings in it, which a search finds too. */
class SettingsRow(val page: SettingsPage, val title: String, val holds: List<String>) {
    fun found(query: String) = query.isBlank() || SearchText.matches(query, title, *holds.toTypedArray())
}

/** The rows of [offered], each with the names of the settings it holds, grouped as the list draws them. */
@Composable
fun settingsRows(offered: Map<SettingsPage, List<Int>>): List<SettingsGroup<SettingsRow>> = SettingsPage.groups.map { group ->
    SettingsGroup(group.title, group.rows.filter { it in offered }.map { page ->
        SettingsRow(page, stringResource(page.title), offered.getValue(page).map { stringResource(it) })
    })
}
