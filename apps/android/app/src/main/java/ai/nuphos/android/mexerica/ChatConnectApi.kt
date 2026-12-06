package ai.nuphos.android.mexerica

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.data.NuphosApi
import kotlinx.coroutines.CancellationException

/**
 * The server calls the Mexerica Plugins card makes, the same routes Desktop's main process calls
 * (`composio-connections.ts`, `connection-policies.ts`, `connection-names.ts`). A refusal is thrown as
 * [AgentChatApi.Conflict.Other] with the server's code; the sign-in's one-time code goes only to the server.
 */
class ChatConnectApi(
    private val http: suspend (method: String, path: String, query: List<Pair<String, String>>, body: JsonValue?) -> String,
) {
    constructor(token: String) : this({ method, path, query, body -> AgentChatApi.send(method, path, token, query, body) })

    private suspend fun json(method: String, path: String, query: List<Pair<String, String>> = emptyList(), body: JsonValue? = null) =
        http(method, path, query, body).let { if (it.isBlank()) JsonValue.Null else JsonValue.parse(it) }

    private fun code(error: Throwable) = (error as? AgentChatApi.Conflict.Other)?.code

    private fun teamPath(teamId: String) = "teams/${segment(teamId)}/composio-connections"
    private fun botPath(teamId: String, botId: String) = "connection-policies/${segment(teamId)}/bots/${segment(botId)}/connections"

    /** Any failure, or an older server, is "nothing announced": the plain question stays. */
    suspend fun capabilities(): CatalogCapabilities = try {
        ChatConnectContract.parseCapabilities(json("GET", "composio-catalog/capabilities"))
    } catch (e: CancellationException) { throw e } catch (e: Exception) {
        if (code(e) in UNAVAILABLE) CatalogCapabilities() else throw e
    }

    suspend fun service(slug: String): CatalogService? =
        ChatConnectContract.parseServices(json("GET", "composio-catalog/services", listOf("q" to slug))).firstOrNull { it.slug == slug }

    suspend fun connections(teamId: String): List<CatalogConnection>? = try {
        ChatConnectContract.parseConnections(json("GET", teamPath(teamId)))
    } catch (e: CancellationException) { throw e } catch (e: Exception) {
        if (code(e) in UNAVAILABLE) null else throw e
    }

    /** Starts a sign-in on the `start` route; the page it opens is checked before it leaves the app. */
    suspend fun start(teamId: String, toolkit: String, reconnect: String? = null, team: Boolean = false): Pair<String, String> {
        val started = json("POST", "${teamPath(teamId)}${if (team) "/team" else ""}/start", body = JsonValue.Obj(buildMap {
            put("toolkit", JsonValue.Str(toolkit))
            if (reconnect != null) put("reconnect", JsonValue.Str(reconnect))
        }))
        val state = started?.get("state")?.stringValue
        val url = started?.get("authorizeUrl")?.stringValue
        if (state == null || url == null || !ChatConnectContract.isConnectLink(url)) throw NuphosApi.Failure.InvalidResponse
        return state to url
    }

    /** [team] completes a team connection (MEP-96) on its own route. */
    suspend fun complete(teamId: String, state: String, code: String, asNew: Boolean, team: Boolean = false): CatalogConnection {
        val body = JsonValue.Obj(buildMap {
            put("state", JsonValue.Str(state))
            put("code", JsonValue.Str(code))
            if (asNew) put("asNew", JsonValue.Bool(true))
        })
        return ChatConnectContract.parseConnection(json("POST", "${teamPath(teamId)}${if (team) "/team" else ""}/complete", body = body))
            ?: throw NuphosApi.Failure.InvalidResponse
    }

    /** One page of the catalog, as the Desktop picker reads it; an older server or a closed catalog is an empty page. */
    suspend fun servicesPage(q: String, cursor: String?): CatalogPage = try {
        CatalogScreenContract.parsePage(json("GET", "composio-catalog/services", buildList {
            q.trim().take(120).takeIf { it.isNotEmpty() }?.let { add("q" to it) }
            cursor?.let { add("cursor" to it) }
        }))
    } catch (e: CancellationException) { throw e } catch (e: Exception) {
        if (code(e) in UNAVAILABLE) CatalogPage(emptyList(), null) else throw e
    }

    /** Disconnects the member's own catalog connection; the server also disconnects the account at the service. */
    suspend fun remove(teamId: String, id: String) {
        json("DELETE", "${teamPath(teamId)}/${segment(id)}")
    }

    /** A server without per-Bot permissions answers null: the card then enables nothing. */
    suspend fun policies(teamId: String, botId: String): List<PolicyEntry>? = try {
        ChatConnectContract.parsePolicies(json("GET", botPath(teamId, botId)))
    } catch (e: CancellationException) { throw e } catch (e: Exception) {
        if (code(e) == "route_not_found" || code(e) == "not_found") null else throw e
    }

    suspend fun writePolicy(teamId: String, botId: String, connection: String, effects: List<String>, revision: Long) {
        json("PUT", "${botPath(teamId, botId)}/${segment(connection)}", body = JsonValue.obj(
            "mode" to JsonValue.Str("selected"),
            "effects" to JsonValue.Arr(effects.map(JsonValue::Str)),
            "revision" to JsonValue.Number(revision.toDouble()),
        ))
    }

    /** [teamId] reads the team's space (MEP-96) instead of the member's own names. */
    suspend fun names(toolkit: String, teamId: String? = null): List<NamedConnection>? {
        val path = namesPath(toolkit, teamId) ?: return null
        return try {
            ChatConnectContract.parseNames(json("GET", path))
        } catch (e: CancellationException) { throw e } catch (e: Exception) {
            if (code(e) in NAMES_UNAVAILABLE) null else throw e
        }
    }

    /** An empty or null [name] gives the connection its automatic, numbered name back. */
    suspend fun rename(toolkit: String, id: String, name: String?, revision: Long, teamId: String? = null) {
        val path = namesPath(toolkit, teamId) ?: return
        json("PATCH", path, body = JsonValue.obj("id" to JsonValue.Str(id), "name" to (name?.takeIf { it.isNotEmpty() }?.let(JsonValue::Str) ?: JsonValue.Null),
            "revision" to JsonValue.Number(revision.toDouble())))
    }

    /** Answers the card: the server checks every fact, then tells the bot itself. */
    /** The consent to every action of a connection whose actions are not classified, as Bot details writes it. */
    suspend fun writeAllPolicy(teamId: String, botId: String, connection: String, revision: Long) {
        json("PUT", "${botPath(teamId, botId)}/${segment(connection)}", body = JsonValue.obj(
            "mode" to JsonValue.Str("all"),
            "confirmAllActions" to JsonValue.Bool(true),
            "revision" to JsonValue.Number(revision.toDouble()),
        ))
    }

    /** The team's MCP servers; administrators only. */
    suspend fun mcpServers(teamId: String): List<McpServer> =
        ChatConnectContract.parseMcpServers(json("GET", "teams/${segment(teamId)}/mcp-servers"))

    /**
     * Adds a team MCP server. The header values go in this request's body only, to the team's encrypted
     * store; nothing here keeps them, and the server never sends them back.
     */
    suspend fun addMcpServer(teamId: String, name: String, url: String, headers: List<Pair<String, String>>): McpServer =
        ChatConnectContract.parseMcpServer(json("POST", "teams/${segment(teamId)}/mcp-servers", body = JsonValue.obj(
            "name" to JsonValue.Str(name),
            "url" to JsonValue.Str(url),
            "headers" to JsonValue.Arr(headers.map { (key, value) -> JsonValue.obj("name" to JsonValue.Str(key), "value" to JsonValue.Str(value)) }),
        ))?.get("mcpServer")) ?: throw IllegalArgumentException("Invalid MCP server response")

    suspend fun answer(teamId: String, sessionId: String, requestId: String, connection: String, botIds: List<String>): ChatConnectAnswered =
        ChatConnectContract.parseAnswered(json("POST", "connection-policies/${segment(teamId)}/chat-answer", body = JsonValue.obj(
            "sessionId" to JsonValue.Str(sessionId),
            "requestId" to JsonValue.Str(requestId),
            "connection" to JsonValue.Str(connection),
            "botIds" to JsonValue.Arr(botIds.map(JsonValue::Str)),
        )))

    /** The conversation as the server keeps it: its team, its open requests and the Bot it runs as. */
    suspend fun conversation(teamId: String, sessionId: String): JsonValue? =
        json("GET", "agent/conversations/${segment(sessionId)}", listOf("teamId" to teamId, "tail" to "1", "runtimeState" to "omit"))

    suspend fun botRows(teamId: String): List<ChatConnectBotRow> =
        json("GET", "agent/conversations", NuphosApi.conversationQuery(teamId, limit = 100, bots = true))
            ?.get("conversations")?.arrayValue.orEmpty().mapNotNull(ChatConnectContract::botRow)

    private fun namesPath(toolkit: String, teamId: String? = null): String? =
        ChatConnectContract.nameService(toolkit).takeIf { NAME_SERVICE.matches(it) }?.let {
            if (teamId == null) "personal-credentials/connection-names/$it" else "teams/${segment(teamId)}/connection-names/$it"
        }

    private fun segment(value: String): String {
        require(value.isNotEmpty() && '/' !in value)
        return value
    }

    private companion object {
        val UNAVAILABLE = setOf("composio_catalog_disabled", "composio_connections_disabled", "route_not_found", "not_found", "session_required")
        val NAMES_UNAVAILABLE = setOf("connection_names_disabled", "route_not_found", "not_found", "forbidden")
        val NAME_SERVICE = Regex("^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$")
    }
}
