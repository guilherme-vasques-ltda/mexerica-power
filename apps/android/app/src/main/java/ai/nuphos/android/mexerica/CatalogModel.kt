package ai.nuphos.android.mexerica

import ai.nuphos.android.data.AgentChatApi
import androidx.compose.runtime.getValue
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

    /** Reads the capabilities first and asks for nothing else on a server that does not announce the catalog. */
    suspend fun load() {
        loadFailed = false
        val announced = try {
            api.capabilities()
        } catch (e: CancellationException) { throw e } catch (_: Exception) { return }
        capabilities = announced
        if (!CatalogScreenContract.available(announced)) { connections = null; names = emptyMap(); return }
        try {
            val rows = api.connections(teamId)
            connections = rows
            names = if (rows == null) emptyMap() else readNames(rows)
        } catch (e: CancellationException) { throw e } catch (_: Exception) { loadFailed = true }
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

    suspend fun rename(connection: CatalogConnection, name: String) {
        val named = renamable(connection) ?: return
        api.rename(connection.toolkit, named.id, name.trim(), named.revision)
    }

    suspend fun remove(connection: CatalogConnection) = api.remove(teamId, connection.id)

    companion object {
        /** The server's own words for a refusal, when it gave some. */
        fun reason(error: Throwable): String? = (error as? AgentChatApi.Conflict.Other)?.message?.takeIf { it.isNotBlank() }
            ?.let(PluginsCopy::errorMessage)
    }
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
    private var query = ""
    private var generation = 0

    suspend fun search(q: String) {
        val mine = ++generation
        query = q
        loading = true
        failed = false
        loadingMore = false
        try {
            val page = api.servicesPage(q, null)
            if (mine != generation) return
            items = CatalogScreenContract.append(emptyList(), page)
            nextCursor = page.nextCursor
        } catch (e: CancellationException) { throw e } catch (_: Exception) {
            if (mine == generation) { items = emptyList(); nextCursor = null; failed = true }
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
