package ai.nuphos.android.mexerica

import ai.nuphos.android.data.AgentChatApi
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CancellationException

/**
 * What the Connectors screen keeps about the member's catalog connections (MEP-79): read from the same routes
 * Desktop's `use-catalog.ts` reads. Everything is off until the server announces the catalog and the
 * connections; an older server, or any failure reading what it announces, leaves the screen as it was.
 */
internal class CatalogModel(private val api: ChatConnectApi, private val teamId: String) {
    var capabilities by mutableStateOf<CatalogCapabilities?>(null)
        private set
    var connections by mutableStateOf<List<CatalogConnection>?>(null)
        private set
    var names by mutableStateOf<Map<String, NamedConnection>>(emptyMap())
        private set
    var loadFailed by mutableStateOf(false)
        private set

    val visible: Boolean get() = CatalogScreenContract.available(capabilities) && connections != null || loadFailed

    /** True while a sign-in start, a removal or a rename is running: no other change begins meanwhile. */
    var busy by mutableStateOf(false)
        private set

    private var reads = 0

    /**
     * Reads the capabilities first and asks for nothing else on a server that does not announce the catalog. Reads
     * may overlap (a return, a rename, a removal); only the newest one writes, so an older answer never replaces it.
     */
    suspend fun load() {
        val mine = ++reads
        loadFailed = false
        val announced = try {
            api.capabilities()
        } catch (e: CancellationException) { throw e } catch (_: Exception) { null }
        if (mine != reads) return
        capabilities = announced
        if (!CatalogScreenContract.available(announced)) { clear(); return }
        try {
            val rows = api.connections(teamId)
            val named = if (rows == null) emptyMap() else readNames(rows)
            if (mine != reads) return
            connections = rows
            names = named
        } catch (e: CancellationException) { throw e } catch (_: Exception) {
            if (mine != reads) return
            connections = null
            names = emptyMap()
            loadFailed = true
        }
    }

    /** What the server stopped announcing (an older one after a rollback, a failed read) leaves no action on screen. */
    private fun clear() {
        connections = null
        names = emptyMap()
    }

    private suspend fun readNames(rows: List<CatalogConnection>): Map<String, NamedConnection> = buildMap {
        for (toolkit in rows.map { it.toolkit }.distinct()) {
            val named = try { api.names(toolkit) } catch (e: CancellationException) { throw e } catch (_: Exception) { null }
            named?.forEach { put(it.id, it) }
        }
    }

    /** The name the member sees: the names API's when it answered, else the connection's own, never the vendor's name. */
    fun label(connection: CatalogConnection): String =
        PluginsCopy.errorMessage(names[connection.id]?.displayName ?: connection.displayName)

    fun renamable(connection: CatalogConnection): NamedConnection? = names[connection.id]?.takeIf { it.editable }

    private suspend fun <T> exclusive(block: suspend () -> T): T? {
        if (busy) return null
        busy = true
        try { return block() } finally { busy = false }
    }

    /** Starts a sign-in; null when another change is running, so a second start never replaces the first one's state. */
    suspend fun start(toolkit: String, reconnect: String? = null, team: Boolean = false): Pair<String, String>? =
        exclusive { api.start(teamId, toolkit, reconnect, team) }

    /**
     * Renames and answers how it ended; a refusal is told by its code, never by the server's words. [onResult] hears
     * the outcome first, so a refusal shows at once; the list is read again after a rename or a stale one, and the model
     * stays busy until that read ends, so no second change starts on the old revision.
     */
    suspend fun rename(connection: CatalogConnection, name: String, onResult: (CatalogRename) -> Unit = {}): CatalogRename {
        if (busy) return CatalogRename.Busy.also(onResult)
        val named = renamable(connection) ?: return CatalogRename.Failed.also(onResult)
        return exclusive {
            val result = try {
                api.rename(connection.toolkit, named.id, name.trim(), named.revision)
                CatalogRename.Done
            } catch (e: CancellationException) { throw e } catch (e: Exception) {
                CatalogScreenContract.renameResult((e as? AgentChatApi.Conflict.Other)?.code)
            }
            onResult(result)
            if (result == CatalogRename.Done || result == CatalogRename.Stale) load()
            result
        } ?: CatalogRename.Busy.also(onResult)
    }

    /** False when another change is running and nothing was removed; a refusal is thrown, after the list is read again. */
    suspend fun remove(connection: CatalogConnection): Boolean = exclusive {
        try { api.remove(teamId, connection.id) } finally { load() }
        true
    } ?: false
}

/** The pages of the catalog list: a search starts a new list, "Show more" adds the next page to it. */
internal class CatalogPickerModel(private val api: ChatConnectApi) {
    var items by mutableStateOf<List<CatalogEntry>>(emptyList())
        private set
    var nextCursor by mutableStateOf<String?>(null)
        private set
    var loading by mutableStateOf(true)
        private set
    var loadingMore by mutableStateOf(false)
        private set
    var failed by mutableStateOf(false)
        private set
    /** Counts the accepted edits of the search text; the screen restarts its search on this, not on the text, which may end up unchanged (mail, mails, mail). */
    var edits by mutableIntStateOf(0)
        private set
    private var query = ""
    private var generation = 0

    /** The text of the search changed: the rows of the earlier one are no longer actionable while the new one waits to be asked. */
    fun typing() {
        edits += 1
        generation += 1
        items = emptyList()
        nextCursor = null
        loading = true
        failed = false
        loadingMore = false
    }

    /** The entry a click may connect: still in the list now shown, with no search waiting, and one the sign-in connects. */
    fun connectable(slug: String): CatalogEntry? {
        if (loading) return null
        return CatalogScreenContract.listed(items).firstOrNull { it.slug == slug }?.takeIf(CatalogScreenContract::canConnect)
    }

    suspend fun search(q: String) {
        val mine = ++generation
        query = q
        items = emptyList()
        nextCursor = null
        loading = true
        failed = false
        loadingMore = false
        try {
            val page = api.servicesPage(q, null)
            if (mine != generation) return
            items = CatalogScreenContract.append(emptyList(), page)
            nextCursor = page.nextCursor
        } catch (e: CancellationException) { throw e } catch (_: Exception) {
            if (mine == generation) failed = true
        } finally {
            if (mine == generation) loading = false
        }
    }

    suspend fun more() {
        val cursor = nextCursor ?: return
        if (loadingMore || loading) return
        val mine = generation
        loadingMore = true
        failed = false
        try {
            val page = api.servicesPage(query, cursor)
            if (mine != generation) return
            items = CatalogScreenContract.append(items, page)
            nextCursor = page.nextCursor
        } catch (e: CancellationException) { throw e } catch (_: Exception) {
            if (mine == generation) failed = true
        } finally {
            if (mine == generation) loadingMore = false
        }
    }
}

/** Each service's catalog entry, asked once per toolkit (again only after a failure) and kept for the screen, so a saved account shows the card's logo and rules. */
class CatalogEntries(private val lookup: suspend (String) -> CatalogEntry?) {
    val known = mutableStateMapOf<String, CatalogEntry?>()
    private val asked = HashSet<String>()

    val logos: Map<String, String?> get() = known.mapValues { it.value?.logoUrl }

    fun seen(entries: List<CatalogEntry>) {
        entries.forEach { known[it.slug] = it; asked += it.slug }
    }

    suspend fun resolve(slugs: Collection<String>) {
        for (slug in slugs) {
            if (!asked.add(slug)) continue
            try { known[slug] = lookup(slug) } catch (e: Exception) { asked -= slug; if (e is CancellationException) throw e }
        }
    }
}
