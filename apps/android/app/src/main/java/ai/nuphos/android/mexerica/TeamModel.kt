package ai.nuphos.android.mexerica

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.model.TeamMember
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CancellationException

/**
 * What the Connectors screen keeps about team connections and share requests (MEP-96), read from the routes Desktop's
 * `use-team-connections.ts` reads. Nothing is asked until the server announces them; an older server, or a failed read,
 * leaves the section hidden. Every change reads the list again when it ends, as Desktop does, so a refused one
 * (a list changed meanwhile, a name taken) shows the current state.
 */
internal class TeamModel(
    private val api: TeamApi,
    private val names: ChatConnectApi,
    private val teamId: String,
    val isAdmin: Boolean,
    private val readMembers: suspend () -> List<TeamMember>,
) {
    var capabilities by mutableStateOf<CatalogCapabilities?>(null)
        private set
    var connections by mutableStateOf<List<TeamConnection>?>(null)
        private set
    var requests by mutableStateOf<List<ShareRequest>>(emptyList())
        private set
    /** The last read of the requests failed; [requests] are the ones from the read before. */
    var requestsFailed by mutableStateOf(false)
        private set
    var named by mutableStateOf<Map<String, NamedConnection>>(emptyMap())
        private set
    var members by mutableStateOf<List<TeamMember>>(emptyList())
        private set
    var busy by mutableStateOf(false)
        private set

    val screens: TeamScreens get() = TeamContract.screens(capabilities)

    /** Drawn once the list was read; a member with no team connection sees nothing, an administrator the way to add one. */
    val visible: Boolean get() = screens.team && connections.let { it != null && (isAdmin || it.isNotEmpty()) }

    private var reads = 0

    suspend fun load(announced: CatalogCapabilities? = capabilities) {
        val mine = ++reads
        capabilities = announced
        val screens = TeamContract.screens(announced)
        if (!screens.team) { clear(); return }
        val rows = quiet { api.connections(teamId) }
        val labels = if (rows != null && isAdmin) readNames(rows) else emptyMap()
        val pending = if (isAdmin && screens.shares) readRequests() else emptyList()
        // Read on every load, so someone who joined or left shows; a failed read keeps the last list.
        val people = (if (isAdmin) quiet { readMembers() }?.filterNot { it.isRemoved } else null) ?: members
        if (mine != reads) return
        connections = rows
        named = labels
        show(pending)
        members = people
    }

    /** The pending requests alone, read again while the section is open, as Desktop does every minute. */
    suspend fun refreshRequests() {
        if (busy || !isAdmin || !screens.shares) return
        val mine = reads
        val pending = readRequests()
        if (mine == reads) show(pending)
    }

    /** Null when the read failed, which is not the same as no request waiting. */
    private suspend fun readRequests(): List<ShareRequest>? = quiet { api.requests(teamId).orEmpty() }

    private fun show(pending: List<ShareRequest>?) {
        requestsFailed = pending == null
        if (pending != null) requests = pending
    }

    private fun clear() {
        connections = null
        requests = emptyList()
        requestsFailed = false
        named = emptyMap()
    }

    private suspend fun <T> quiet(read: suspend () -> T?): T? =
        try { read() } catch (e: CancellationException) { throw e } catch (_: Exception) { null }

    private suspend fun readNames(rows: List<TeamConnection>): Map<String, NamedConnection> = buildMap {
        for (toolkit in rows.map { it.connection.toolkit }.distinct()) {
            quiet { names.names(toolkit, teamId) }?.forEach { put(it.id, it) }
        }
    }

    fun label(row: TeamConnection): String = PluginsCopy.errorMessage(named[row.id]?.displayName ?: row.connection.displayName)

    fun memberName(id: String): String? = members.firstOrNull { it.id == id }?.displayName?.takeIf { it.isNotEmpty() }

    /** Runs one change at a time and reads the list again after it, whatever the answer; null when it went through. */
    private suspend fun change(block: suspend () -> Unit): TeamError? {
        if (busy) return null
        busy = true
        try {
            block()
            return null
        } catch (e: CancellationException) { throw e } catch (e: Exception) {
            return TeamContract.error((e as? AgentChatApi.Conflict.Other)?.code)
        } finally {
            try { load() } finally { busy = false }
        }
    }

    suspend fun setMembers(row: TeamConnection, chosen: List<String>): TeamError? {
        val admin = row.admin ?: return TeamError.Failed
        return change { api.setMembers(teamId, row.id, chosen, admin.listRevision) }
    }

    suspend fun remove(row: TeamConnection): TeamError? = change { api.remove(teamId, row.id) }

    suspend fun makePrivate(row: TeamConnection): TeamError? = change { api.makePrivate(teamId, row.id) }

    suspend fun requestShare(connectionId: String): TeamError? = change { api.requestShare(teamId, connectionId) }

    suspend fun approve(request: ShareRequest, typed: String): TeamError? {
        if (TeamContract.approveBlocked(request, typed)) return TeamError.NameUnavailable
        return change { api.approve(teamId, request.connectionId, request.preview.revision, TeamContract.chosenName(request, typed)) }
    }

    suspend fun decline(request: ShareRequest): TeamError? = change { api.decline(teamId, request.connectionId) }

    /** A rename in the team's space; told as the personal rename is, and the list is read again after it. */
    suspend fun rename(row: TeamConnection, name: String): CatalogRename {
        val target = named[row.id]?.takeIf { TeamContract.canRename(row, isAdmin, it) } ?: return CatalogRename.Failed
        if (busy) return CatalogRename.Busy
        var result = CatalogRename.Done
        change {
            try {
                names.rename(row.connection.toolkit, target.id, name.trim(), target.revision, teamId)
            } catch (e: CancellationException) { throw e } catch (e: Exception) {
                result = CatalogScreenContract.renameResult((e as? AgentChatApi.Conflict.Other)?.code)
            }
        }
        return result
    }
}
