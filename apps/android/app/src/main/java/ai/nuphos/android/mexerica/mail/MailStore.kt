package ai.nuphos.android.mexerica.mail

import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch

/** Whether this team's server offers E-mail to the person. Home keeps one per account and team. */
@Stable
class MailStore(val api: MailApi, val scope: CoroutineScope) {
    /** Null while unknown or when the server has no E-mail. */
    var state by mutableStateOf<MailState?>(null)
        internal set

    /** The server could not be asked and never answered, which is not the same as having no E-mail. */
    var failed by mutableStateOf(false)
        private set
    /** The server said whether it has E-mail. */
    var answered by mutableStateOf(false)
        private set
    var checking by mutableStateOf(false)
        private set

    /** Whether there is a way into E-mail. */
    val offered get() = state != null || failed

    /** The draft left behind by the composer just closed, still being saved. */
    private var saving: Job? = null

    suspend fun refresh() {
        checking = true
        try {
            state = api.state()
            answered = true
            failed = false
        } catch (_: MailFailure) {
            failed = !answered
        } finally {
            checking = false
        }
    }

    /** Saves what is left of a draft after its page is gone. */
    fun leave(session: MailDraftSession, failed: () -> Unit) {
        val before = saving
        saving = scope.launch {
            before?.join()
            try { session.save() } catch (_: MailFailure) { failed() }
        }
    }

    suspend fun saved() { saving?.join() }
}

sealed interface MailPlace {
    data object All : MailPlace
    data object Drafts : MailPlace
    /** [path] null is the account's inbox. */
    data class Folder(val accountId: String, val path: String?) : MailPlace
}

/**
 * What the E-mail page has loaded, only in memory and only while the page is open: closing it, switching team
 * or signing out drops every message.
 */
@Stable
class MailboxState(private val api: MailApi) {
    var accounts by mutableStateOf<List<MailAccount>?>(null)
        private set
    var folders by mutableStateOf<Map<String, List<MailFolder>>>(emptyMap())
        private set
    var drafts by mutableStateOf<List<MailDraft>?>(null)
        private set
    /** Folder branches opened or closed by hand, by account and name. */
    val branches = mutableStateMapOf<String, Boolean>()
    var messages by mutableStateOf<List<MailSummary>?>(null)
        private set
    /** Accounts that could not be read in the merged view. */
    var unread by mutableStateOf<List<MailAccount>>(emptyList())
        private set
    /** Accounts whose server cannot do this search. */
    var unsupported by mutableStateOf<List<MailAccount>>(emptyList())
        private set
    var failure by mutableStateOf<MailFailure?>(null)
        private set
    var loading by mutableStateOf(false)
        private set
    private var chosen by mutableStateOf<MailPlace?>(null)
    var query by mutableStateOf("")
        private set

    private var pages: Map<String, List<MailSummary>> = emptyMap()
    private var cursors: Map<String, String?> = emptyMap()
    private var turn = 0
    /** Grows with every [show], so choosing the same place or searching the same words again reads again. */
    var asked by mutableIntStateOf(0)
        private set
    val hasMore get() = messages != null && cursors.values.any { it != null }

    /** The chosen place while it exists, else the merged inbox or the only one. */
    val place: MailPlace get() {
        val all = accounts.orEmpty()
        return when (val at = chosen) {
            MailPlace.Drafts -> at
            MailPlace.All -> at.takeIf { all.size > 1 }
            is MailPlace.Folder -> at.takeIf { all.any { account -> account.id == at.accountId } }
            null -> null
        } ?: if (all.size == 1) MailPlace.Folder(all.first().id, null) else MailPlace.All
    }

    /** The folder on screen, once the account's folders are known. */
    val folder: MailFolder? get() = (place as? MailPlace.Folder)?.let { at ->
        val known = folders[at.accountId].orEmpty()
        known.firstOrNull { it.path == (at.path ?: MailRules.inboxPath(known)) }
    }

    fun account(id: String) = accounts?.firstOrNull { it.id == id }

    suspend fun loadAccounts() {
        failure = null
        try { accounts = api.accounts() } catch (e: MailFailure) { failure = e }
    }

    suspend fun loadDrafts() {
        failure = null
        try { drafts = api.drafts() } catch (e: MailFailure) { failure = e }
    }

    /** Another place or another search: what was on screen does not belong to it. */
    fun show(place: MailPlace = this.place, query: String = "") {
        chosen = place
        this.query = query
        messages = null
        failure = null
        unread = emptyList()
        unsupported = emptyList()
        loading = false
        turn++
        asked++
    }

    suspend fun loadFolders(accountId: String): List<MailFolder> =
        api.folders(accountId).also { folders = folders + (accountId to it) }

    /** The first page of the place, or everything again after a change. */
    suspend fun reload() {
        val at = place
        if (at == MailPlace.Drafts) return loadDrafts()
        val mine = ++turn
        loading = true
        failure = null
        try {
            val (read, cannot) = read(at, null)
            if (mine != turn) return
            pages = read.mapValues { it.value.messages }
            cursors = read.mapValues { it.value.nextCursor }
            unread = if (at == MailPlace.All) accounts.orEmpty().filter { it.id !in read && it.id !in cannot } else emptyList()
            unsupported = accounts.orEmpty().filter { it.id in cannot }
            messages = MailRules.merge(pages, cursors)
        } catch (e: MailFailure) {
            if (mine == turn) failure = e
        } finally {
            if (mine == turn) loading = false
        }
    }

    /** Older messages, all or nothing, so no account is silently skipped. */
    suspend fun loadOlder() {
        if (loading || !hasMore) return
        val mine = ++turn
        loading = true
        try {
            val (read) = read(place, cursors)
            if (mine != turn) return
            pages = pages.mapValues { (id, had) -> had + read[id]?.messages.orEmpty() }
            cursors = cursors.mapValues { (id, had) -> if (id in read) read.getValue(id).nextCursor else had }
            messages = MailRules.merge(pages, cursors)
        } finally {
            if (mine == turn) loading = false
        }
    }

    private suspend fun read(at: MailPlace, from: Map<String, String?>?): Pair<Map<String, MailMessages>, Set<String>> = coroutineScope {
        val ids = if (at is MailPlace.Folder) listOf(at.accountId) else accounts.orEmpty().map { it.id }
        val q = query
        val results = ids.filter { from == null || from[it] != null }.map { id ->
            async {
                id to runCatching {
                    val path = (at as? MailPlace.Folder)?.path
                        ?: MailRules.inboxPath(folders[id]?.takeIf { from != null } ?: loadFolders(id))
                    api.messages(id, path, q, from?.get(id))
                }
            }
        }.map { it.await() }
        val failed = results.firstNotNullOfOrNull { it.second.exceptionOrNull() }
        if (failed != null && (from != null || failed !is MailFailure || results.none { it.second.isSuccess })) throw failed
        val cannot = results.filter { (it.second.exceptionOrNull() as? MailFailure)?.code == SEARCH_UNSUPPORTED }.map { it.first }.toSet()
        results.mapNotNull { (id, page) -> page.getOrNull()?.let { id to it } }.toMap() to cannot
    }

    /** Asks the server first; the list changes only with what it accepted. */
    suspend fun act(keys: Collection<MailKey>, action: MailAction) {
        var failed: MailFailure? = null
        val done = mutableSetOf<MailKey>()
        keys.groupBy { it.accountId }.forEach { (account, mine) ->
            try {
                api.act(account, mine.map { it.id }, action)
                done += mine
            } catch (e: MailFailure) { failed = e }
        }
        pages = pages.mapValues { (_, messages) ->
            if (action.moves) messages.filterNot { it.key in done }
            else messages.map { if (it.key !in done) it else when (action) {
                MailAction.Read -> it.copy(read = true)
                MailAction.Unread -> it.copy(read = false)
                MailAction.Star -> it.copy(starred = true)
                else -> it.copy(starred = false)
            } }
        }
        if (messages != null) messages = MailRules.merge(pages, cursors)
        failed?.let { throw it }
    }

    fun put(account: MailAccount) { accounts = accounts.orEmpty().filterNot { it.id == account.id } + account }

    fun removed(accountId: String) {
        accounts = accounts?.filterNot { it.id == accountId }
        folders = folders - accountId
        show()
    }

    internal companion object {
        const val SEARCH_UNSUPPORTED = "mail_search_unsupported"
    }
}
