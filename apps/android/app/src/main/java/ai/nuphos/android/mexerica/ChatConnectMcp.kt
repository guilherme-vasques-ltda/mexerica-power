package ai.nuphos.android.mexerica

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue

/** One header being typed: its name, and its value, which only the add request carries. */
class McpHeaderDraft {
    var name by mutableStateOf("")
    var value by mutableStateOf("")

    override fun toString() = "McpHeaderDraft(name=$name)"
}

/**
 * A new team MCP server being typed. It lives only while the form is shown (`remember`, never saved
 * state), and its header values are cleared as soon as the add request is sent.
 */
class McpServerDraft {
    var name by mutableStateOf("")
    var url by mutableStateOf("https://")
    val headers = mutableStateListOf<McpHeaderDraft>()

    val ready: Boolean get() = ChatConnectContract.mcpDraftReady(name, url, rows())

    internal fun rows() = headers.filter { it.name.isNotBlank() || it.value.isNotEmpty() }.map { it.name.trim() to it.value }

    fun clearValues() = headers.forEach { it.value = "" }

    override fun toString() = "McpServerDraft(name=$name, headers=${headers.size})"
}

/** The server the card enables, as the Bot permissions name it, and whether its actions are classified. */
data class McpChosen(val server: McpServer, val key: String, val unclassified: Boolean)

/**
 * The card's own-MCP-server step, Desktop's `ChatConnectMcpCard`: an administrator adds a server or picks
 * one the team has; the card then reads how a Bot's permissions name it. The server adds it to the
 * selection of each Bot the answer enabled; the app never writes that selection.
 */
object ChatConnectMcp {
    sealed interface Choice {
        data class Chosen(val chosen: McpChosen) : Choice
        /** No Bot permission names this server: it cannot be enabled from the chat. */
        data object Blocked : Choice
    }

    /** The team's servers to pick from; only an administrator may read them, so anyone else asks nothing. */
    suspend fun servers(api: ChatConnectApi, teamId: String, isAdmin: Boolean): List<McpServer> =
        if (isAdmin) api.mcpServers(teamId) else emptyList()

    /**
     * Reads [reader]'s permissions (this chat's Bot, or the first one) for the row that is this server.
     * With no Bot to read, the key is unknown, so the server cannot be enabled from the chat.
     */
    suspend fun choose(api: ChatConnectApi, teamId: String, server: McpServer, reader: String?): Choice {
        reader ?: return Choice.Blocked
        val entry = api.policies(teamId, reader)?.firstOrNull { ChatConnectContract.isMcpConnectionOf(server.id, it.connection) }
            ?: return Choice.Blocked
        return Choice.Chosen(McpChosen(server, entry.connection, unclassified = entry.applicableEffects.isEmpty()))
    }

    /**
     * Adds the typed server, whose header values go only in this request and are cleared once it is sent.
     * Only the add: the card lists the server and reads the permissions next, so a failed read is retried
     * from the list without adding it again.
     */
    suspend fun add(api: ChatConnectApi, teamId: String, draft: McpServerDraft): McpServer = try {
        api.addMcpServer(teamId, draft.name.trim(), draft.url.trim(), draft.rows())
    } finally {
        draft.clearValues()
    }

    /** The servers the card lists: the team's as last read, then any added here that the read does not have yet. */
    fun listed(read: List<McpServer>, added: List<McpServer>): List<McpServer> = (read + added).distinctBy { it.id }
}
