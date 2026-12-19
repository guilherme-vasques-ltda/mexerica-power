package ai.nuphos.android.mexerica.officialmcp

import ai.nuphos.android.data.AgentChatApi
import androidx.annotation.StringRes
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CancellationException

/**
 * The sign-in this app instance started, held in memory only: its proof ([initiator]) never leaves the process
 * except to the server that completes it, and a return no pending sign-in waits for concludes nothing.
 */
object OfficialMcpReturns {
    private const val PENDING_MS = 10 * 60 * 1000L

    data class Pending(val teamId: String, val provider: String, val initiator: String, val startedAt: Long)
    data class Arrived(val pending: Pending, val returned: OfficialMcpReturn)

    private var account: String? = null
    private var pending: Pending? = null
    var arrived by mutableStateOf<Arrived?>(null)
        private set

    /** Another signed-in account, or none, drops what the earlier one started. */
    @Synchronized
    fun account(id: String?) {
        if (id == account) return
        account = id
        pending = null
        arrived = null
    }

    @Synchronized
    fun begin(next: Pending) {
        pending = next
        arrived = null
    }

    @Synchronized
    fun waiting(): Pending? = pending

    /** Hands [uri] to the sign-in it returns to; true when it was one. A late return tells its sign-in it expired. */
    @Synchronized
    fun route(uri: String, now: Long = System.currentTimeMillis()): Boolean {
        val returned = OfficialMcpContract.parseReturn(uri) ?: return false
        val open = pending ?: return false
        if (returned.provider != null && returned.provider != open.provider) return false
        if (returned.provider == null && returned.error == null) return false
        pending = null
        arrived = Arrived(open, if (now - open.startedAt > PENDING_MS) returned.copy(code = null, error = "expired") else returned)
        return true
    }

    @Synchronized
    fun take(arrival: Arrived): Boolean {
        if (arrived !== arrival) return false
        arrived = null
        return true
    }

    @Synchronized
    internal fun clear() {
        account = null
        pending = null
        arrived = null
    }
}

/** What a finished change tells: a connection, a removal (and whether the provider revoked it), or a failure. */
sealed class OfficialMcpNotice {
    data class Connected(val provider: String) : OfficialMcpNotice()
    data class Disconnected(val provider: String, val revoked: Boolean) : OfficialMcpNotice()
    data class Failed(@StringRes val text: Int) : OfficialMcpNotice()
}

/**
 * The person's official MCP cards for one team. [providers] stays null (no card drawn) until the server lists them,
 * and goes back to null when it answers 404, as an older server does.
 */
class OfficialMcpModel(private val api: OfficialMcpApi, private val teamId: String, private val now: () -> Long = System::currentTimeMillis) {
    var providers by mutableStateOf<List<OfficialMcpProvider>?>(null)
        private set
    var busy by mutableStateOf(false)
        private set
    var notice by mutableStateOf<OfficialMcpNotice?>(null)

    private var reads = 0

    /** A failure other than a missing route keeps what the list showed. */
    suspend fun load() {
        val mine = ++reads
        val listed = try { api.list(teamId) } catch (e: CancellationException) { throw e } catch (_: Exception) { return }
        if (mine == reads) providers = listed
    }

    private suspend fun <T> exclusive(block: suspend () -> T): T? {
        if (busy) return null
        busy = true
        try { return block() } finally { busy = false }
    }

    /** The page to open for [provider], or null when nothing may start; a broad-only one needs [acceptBroad]. */
    suspend fun start(provider: OfficialMcpProvider, acceptBroad: Boolean): String? {
        if (!OfficialMcpContract.canStart(provider, acceptBroad)) return null
        return exclusive {
            notice = null
            val initiator = OfficialMcpContract.newInitiator()
            try {
                api.start(teamId, provider.id, initiator, provider.broadOnly && acceptBroad).also {
                    OfficialMcpReturns.begin(OfficialMcpReturns.Pending(teamId, provider.id, initiator, now()))
                }
            } catch (e: CancellationException) { throw e } catch (e: Exception) {
                notice = OfficialMcpNotice.Failed(OfficialMcpContract.errorText((e as? AgentChatApi.Conflict.Other)?.code))
                null
            }
        }
    }

    /** Completes a return of this team's sign-in with the proof only this instance holds. */
    suspend fun complete(arrival: OfficialMcpReturns.Arrived) {
        val pending = arrival.pending
        if (pending.teamId != teamId || !OfficialMcpReturns.take(arrival)) return
        val returned = arrival.returned
        val state = returned.state
        val code = returned.code
        if (returned.error != null || state == null || code == null) {
            notice = OfficialMcpNotice.Failed(OfficialMcpContract.errorText(returned.error ?: "missing_code"))
            return
        }
        busy = true
        try {
            api.complete(teamId, pending.provider, state, code, pending.initiator)
            notice = OfficialMcpNotice.Connected(pending.provider)
        } catch (e: CancellationException) { throw e } catch (e: Exception) {
            notice = OfficialMcpNotice.Failed(OfficialMcpContract.errorText((e as? AgentChatApi.Conflict.Other)?.code))
        } finally {
            busy = false
        }
        load()
    }

    /** Disconnects; a provider that could not revoke the access is told in the notice. */
    suspend fun disconnect(provider: String) {
        exclusive {
            notice = null
            try {
                notice = OfficialMcpNotice.Disconnected(provider, api.disconnect(teamId, provider))
            } catch (e: CancellationException) { throw e } catch (e: Exception) {
                notice = OfficialMcpNotice.Failed(OfficialMcpContract.errorText((e as? AgentChatApi.Conflict.Other)?.code))
            }
        }
        load()
    }
}
