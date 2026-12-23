package ai.nuphos.android.mexerica.home

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle

enum class TasksMode { List, Agenda }

/**
 * The Mexerica home's own state for one workspace (MEP-413): what the server announces, the person's Sessions,
 * the Search tab and the Tasks page's List | Agenda choice. Home keeps one and hands it down.
 */
@Stable
class MexericaHome(
    val token: String,
    val teamId: String?,
    val sections: BotSectionsStore?,
    /** The team's projects with GitHub repositories (MEP-500); null when signed out or without AI access. */
    val projects: ai.nuphos.android.mexerica.projects.ProjectsState? = null,
    /** The person's E-mail (MEP-1722); its state stays null on a server without it. */
    val mail: ai.nuphos.android.mexerica.mail.MailStore? = null,
    /** The Search tab's messages (MEP-1743), kept here so a result opened and left finds them again. */
    val messages: ai.nuphos.android.mexerica.messagesearch.MessageSearchState = ai.nuphos.android.mexerica.messagesearch.MessageSearchState(
        teamId?.let { ai.nuphos.android.mexerica.messagesearch.MessageSearchApi(token, it) }),
) {
    /** What Berga offers and proposes, for its card on the Bots page and for the Inbox. */
    val berga = ai.nuphos.android.mexerica.berga.BergaState(
        teamId?.takeIf { token.isNotEmpty() }?.let { ai.nuphos.android.mexerica.berga.BergaApi(token, it) })
    /** The person's other devices asking into their Vault, read only on a device that is already in it. */
    var vaultPending by mutableStateOf<List<ai.nuphos.android.data.VaultDevice>>(emptyList())
        internal set
    /** What waits for the person besides the Bots' questions. */
    val inboxExtras: Int get() = berga.waiting.proposals.size + vaultPending.size

    /** Reads [vaultPending]; a failed read keeps what is shown. */
    suspend fun refreshVault(context: android.content.Context, userId: String) {
        val mine = ai.nuphos.android.vault.VaultKeys(context, userId).device()
        if (mine == null || token.isEmpty()) { vaultPending = emptyList(); return }
        try {
            vaultPending = VaultWaiting.of(ai.nuphos.android.data.VaultApi(token).devices(), mine.deviceId)
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (_: Exception) {
        }
    }

    var capabilities by mutableStateOf(MexericaHomeCapabilities.None)
        internal set
    var searchOpen by mutableStateOf(false)
    /** Whether each list shows only what is unread (MEP-1743). */
    var unreadBots by mutableStateOf(false)
    var unreadTasks by mutableStateOf(false)
    var botGrouping by mutableStateOf(BotGrouping.Section)
        private set
    var workGrouping by mutableStateOf(WorkGrouping.Status)
        private set
    var bergaExpanded by mutableStateOf(true)
        private set
    var drawerOpen by mutableStateOf(false)
    var pluginsOpen by mutableStateOf(false)
    var mcpOpen by mutableStateOf(false)
    var notesOpen by mutableStateOf(false)
    var driveOpen by mutableStateOf(false)
    /** What the server's storage announces; the Drive shows only when it does (MEP-1833). */
    var storage by mutableStateOf(ai.nuphos.android.mexerica.files.StorageCapabilities.NONE)
        internal set
    var mailOpen by mutableStateOf(false)
    var peopleOpen by mutableStateOf(false)
    var towerOpen by mutableStateOf(false)
    var vaultOpen by mutableStateOf(false)
    var tasksMode by mutableStateOf(TasksMode.List)
    /** The "+" menu's New session, shown by the Bots page. */
    var creatingSection by mutableStateOf(false)
    /** A Bot that goes into the Session being created ("New session with this Bot"). */
    var creatingWith by mutableStateOf<ai.nuphos.android.model.AgentConversation?>(null)

    /** The row being dragged, and the group under it ("" = "My Bots"). */
    var dragging by mutableStateOf<ai.nuphos.android.model.AgentConversation?>(null)
    var dropTarget by mutableStateOf<String?>(null)
    var moving by mutableStateOf<ai.nuphos.android.model.AgentConversation?>(null)
    var renaming by mutableStateOf<BotSection?>(null)
    var deleting by mutableStateOf<BotSection?>(null)
    var looseCollapsed by mutableStateOf(false)
    var hintDismissed by mutableStateOf(false)
        internal set

    fun dismissHint(context: android.content.Context) {
        hintDismissed = true
        prefs(context).edit().putBoolean(HINT_KEY, true).apply()
    }

    fun groupBots(by: BotGrouping, context: android.content.Context) {
        botGrouping = by
        prefs(context).edit().putString(BOTS_KEY, by.name).apply()
    }

    fun groupWork(by: WorkGrouping, context: android.content.Context) {
        workGrouping = by
        prefs(context).edit().putString(WORK_KEY, by.name).apply()
    }

    fun expandBerga(expanded: Boolean, context: android.content.Context) {
        bergaExpanded = expanded
        prefs(context).edit().putBoolean(BERGA_KEY, expanded).apply()
    }

    /** What this device keeps about the home: the tip, how the lists are grouped and Berga's card. */
    internal fun restore(context: android.content.Context) {
        val saved = prefs(context)
        hintDismissed = saved.getBoolean(HINT_KEY, false)
        botGrouping = BotGrouping.entries.firstOrNull { it.name == saved.getString(BOTS_KEY, null) } ?: BotGrouping.Section
        workGrouping = WorkGrouping.entries.firstOrNull { it.name == saved.getString(WORK_KEY, null) } ?: WorkGrouping.Status
        bergaExpanded = saved.getBoolean(BERGA_KEY, true)
    }

    /** Sessions only when the server announces them and the person's copy has been read. */
    val sectionsReady: Boolean get() = capabilities.botSections && sections?.loaded == true
    val calendarAvailable: Boolean get() = capabilities.automationCalendar && teamId != null

    fun openAgenda() {
        tasksMode = TasksMode.Agenda
    }

    fun newSection(with: ai.nuphos.android.model.AgentConversation? = null) {
        creatingWith = with
        creatingSection = true
    }

    /** Moves [row] into [to] (null = "My Bots"), with Undo back to where it was. */
    fun move(row: ai.nuphos.android.model.AgentConversation, to: String?, index: Int? = null) {
        val store = sections ?: return
        val current = store.sections
        val (from, fromIndex) = BotSections.locate(row, current)
        if (from == to && (index == null || index == fromIndex)) return
        val ids = BotSections.ids(row)
        store.change(SectionOp.Move(row.sessionId, to, ids, index),
            SectionsFeedback.Moved(rowTitle(row), current.firstOrNull { it.id == to }?.name,
                SectionOp.Move(row.sessionId, from, ids, fromIndex)))
    }

    fun create(name: String, with: ai.nuphos.android.model.AgentConversation?) {
        val store = sections ?: return
        val id = BotSections.newId()
        store.change(SectionOp.Create(id, name, emptyList()))
        if (with != null) move(with, id)
    }

    fun delete(section: BotSection) {
        val store = sections ?: return
        val index = store.sections.indexOfFirst { it.id == section.id }.takeIf { it >= 0 } ?: return
        store.change(SectionOp.Delete(section.id), SectionsFeedback.Deleted(section.name, SectionOp.Restore(section, index)))
    }

    companion object {
        private const val HINT_KEY = "sections_hint_dismissed"
        private const val BOTS_KEY = "bots_grouping"
        private const val WORK_KEY = "work_grouping"
        private const val BERGA_KEY = "berga_expanded"
        internal fun prefs(context: android.content.Context) =
            context.applicationContext.getSharedPreferences("mexerica_home", android.content.Context.MODE_PRIVATE)

        /** The row's name as the Bots list shows it, for the notices. */
        fun rowTitle(row: ai.nuphos.android.model.AgentConversation): String =
            row.title.ifBlank { row.faces?.singleOrNull()?.name?.takeIf { it.isNotBlank() } ?: row.displayTitle }
    }
}

/** Which devices ask into the Vault, seen from [mine]; none while [mine] is not in it itself. */
internal object VaultWaiting {
    fun of(devices: List<ai.nuphos.android.data.VaultDevice>, mine: String) =
        if (devices.none { it.id == mine && it.enrolled }) emptyList() else devices.filter { !it.enrolled && it.id != mine }
}

val LocalMexericaHome = compositionLocalOf<MexericaHome?> { null }

/**
 * Home's [MexericaHome] for [teamId]: asks /capabilities on each workspace and on each return to the
 * foreground, and reads the Sessions when they are announced. A server without them changes nothing.
 */
@Composable
fun rememberMexericaHome(token: String, teamId: String?, allowed: Boolean): MexericaHome {
    val scope = rememberCoroutineScope()
    val context = androidx.compose.ui.platform.LocalContext.current
    val home = remember(token, teamId, allowed) {
        val api = teamId?.takeIf { allowed && token.isNotEmpty() }?.let { MexericaHomeApi(token, it) }
        MexericaHome(token, teamId.takeIf { api != null }, api?.let { BotSectionsStore(it, scope) },
            teamId?.takeIf { api != null }?.let { ai.nuphos.android.mexerica.projects.ProjectsState(ai.nuphos.android.mexerica.projects.ProjectsApi(token, it)) },
            teamId?.takeIf { api != null }?.let { ai.nuphos.android.mexerica.mail.MailStore(ai.nuphos.android.mexerica.mail.MailApi(token, it), scope) })
            .also { it.restore(context) }
    }
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    LaunchedEffect(home, lifecycle) {
        val teamId = home.teamId ?: return@LaunchedEffect
        val api = MexericaHomeApi(token, teamId)
        lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            home.capabilities = api.capabilities()
            ai.nuphos.android.mexerica.files.BotStorageApi.capabilities(token).let { if (it.botStorage || !home.driveOpen) home.storage = it }
            if (home.capabilities.botSections) home.sections?.load()
            home.projects?.load()
            home.mail?.refresh()
        }
    }
    return home
}
