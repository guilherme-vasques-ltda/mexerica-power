package ai.nuphos.android.mexerica

import ai.nuphos.android.BuildConfig
import ai.nuphos.android.data.JsonValue
import java.net.URI
import java.net.URLDecoder
import java.nio.charset.StandardCharsets

/** The Mexerica Plugins card a question asks for: a service slug from the search, or none. */
data class ChatConnectAsk(val service: String? = null)

/** A team MCP server as the card shows it: its id and name; header values never come back. */
data class McpServer(val id: String, val name: String)

/** What the question shows while and after the card is decided. */
enum class ChatConnectDisplay { Loading, Plain, Card }

/** What `/composio-catalog/capabilities` announces; all off on an older server. */
data class CatalogCapabilities(
    val catalog: Boolean = false,
    val connections: Boolean = false,
    /** The chat connect card's version; null on a server that has none, which gets plain questions. */
    val chatConnect: Int? = null,
    val projectConnectors: Boolean = false,
    val personalKeys: Set<String> = emptySet(),
    val braveQuery: Boolean = false,
    /** Team connections and share requests (MEP-96), and what a newer server adds to them; an older one announces none. */
    val teamConnections: Boolean = false,
    val shareRequests: Boolean = false,
    val teamOwnership: Boolean = false,
    val teamReconnect: Boolean = false,
)

data class CatalogService(val slug: String, val name: String, val authState: String)

data class CatalogConnection(
    val id: String,
    val toolkit: String,
    val serviceName: String,
    val status: String,
    val displayName: String,
    val name: String?,
    /** `pending` or `bound` for a Sentry or PostHog connection that asks for a project; null for any other. */
    val project: String? = null,
    /** The account in the service, when the server shows it, to tell accounts of one service apart. */
    val identity: String? = null,
    /** False when the server says the row stays private; null on an older server. */
    val shareable: Boolean? = null,
)

data class NamedConnection(val id: String, val displayName: String, val name: String?, val revision: Long, val editable: Boolean)

data class PolicyEntry(val connection: String, val applicableEffects: List<String>, val revision: Long)

/** What the server verified and told the bot. */
data class ChatConnectAnswered(val connection: String, val bots: List<String>, val forThisBot: Boolean)

/** One row of the Bots listing, as the card reads it. */
data class ChatConnectBotRow(
    val sessionId: String,
    val title: String,
    val avatar: String? = null,
    val kind: String? = null,
    val isOwner: Boolean? = null,
    val parentSessionId: String? = null,
    val credentialSource: String? = null,
    val triggerRun: Boolean = false,
)

data class ChatConnectBot(val id: String, val title: String)

/** Why a sign-in did not end in a connection, as Desktop's `catalogConnectError` names it. */
enum class CatalogConnectError { OtherAccount, Cancelled, Limit, PendingLimit, NeedsSetup, NotConfigured, Failed }

/** The rules Desktop's `chat-connect/contract.ts` and `composio/contract.ts` apply, for the Android card. */
object ChatConnectContract {
    /** The first card version the app answers itself: the server checks and publishes the answer. */
    const val VERSION = 2
    /** The first version whose answer also selects a team MCP server for the Bots enabled. */
    const val MCP_VERSION = 3
    /** The most headers a team MCP server keeps. */
    const val MCP_HEADERS = 10
    val EFFECTS = listOf("read", "create", "edit", "delete")
    val DEFAULT_EFFECTS = listOf("read", "create", "edit")
    const val NAME_LIMIT = 64
    /** The most Bots the server's card answer takes (`chat-connect-answer.ts`). */
    const val MAX_BOTS = 20
    const val RETURN_HOST = "composio-connection"

    private val SLUG = Regex("^[a-z0-9_-]{1,100}$")
    private val KEY = Regex("^(?:composio:[0-9a-f]{24}|mcp:[0-9a-f]{24}(?::[0-9a-f]{64})?)$")
    private val MCP_ID = Regex("^[0-9a-f]{24}$")
    private val MCP_NAME = Regex("^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$")
    private val QUERY_MCP = setOf("context7", "context7_mcp", "firecrawl", "firecrawl_mcp", "sentry_mcp", "posthog_mcp")
    private val QUERY_CARDS = setOf("sentry", "posthog", "brave_search", "context7", "firecrawl")
    private val AUTH_STATES = setOf("composio_managed", "personal_key", "needs_setup")
    private val CONNECT_ERRORS = mapOf(
        "composio_identity_mismatch" to CatalogConnectError.OtherAccount,
        "access_denied" to CatalogConnectError.Cancelled,
        "composio_connection_limit" to CatalogConnectError.Limit,
        "composio_connection_pending_limit" to CatalogConnectError.PendingLimit,
        "composio_service_needs_setup" to CatalogConnectError.NeedsSetup,
        "composio_connections_not_configured" to CatalogConnectError.NotConfigured,
    )

    /**
     * The card a decision asks to draw, read as the server writes it: a `preference` question with
     * `mexericaConnect` holding nothing or only a `service` slug. Anything else is a plain question.
     */
    fun parseCard(category: String?, mexericaConnect: JsonValue?): ChatConnectAsk? {
        if (category != "preference") return null
        val card = (mexericaConnect as? JsonValue.Obj)?.value ?: return null
        if (card.keys.any { it != "service" }) return null
        val service = card["service"] ?: return ChatConnectAsk()
        val slug = service.stringValue ?: return null
        return if (SLUG.matches(slug)) ChatConnectAsk(slug) else null
    }

    /** Anything but a JSON object, or an error, is an older server: nothing is on. */
    fun parseCapabilities(body: JsonValue?): CatalogCapabilities {
        val json = body as? JsonValue.Obj ?: return CatalogCapabilities()
        val catalog = json["composioCatalog"]?.boolValue == true
        val connections = catalog && json["composioConnections"]?.boolValue == true
        val hosted = json["composioHostedPersonalKey"]?.arrayValue.orEmpty().mapNotNull { it.stringValue }
        val personalKeys = if (connections) listOf("posthog", "brave_search").filter { it in hosted }.toSet() else emptySet()
        val version = json["chatConnect"]?.numberValue
            ?.takeIf { connections && it > 0 && it == Math.floor(it) && it <= 9_007_199_254_740_991.0 }
        fun one(key: String) = json[key]?.numberValue == 1.0
        val team = connections && one("composioTeamConnections")
        return CatalogCapabilities(
            catalog = catalog,
            connections = connections,
            chatConnect = version?.let { if (it > Int.MAX_VALUE) Int.MAX_VALUE else it.toInt() },
            projectConnectors = connections && json["composioProjectConnectors"]?.boolValue == true,
            personalKeys = personalKeys,
            braveQuery = "brave_search" in personalKeys && json["composioBraveQuery"]?.boolValue == true,
            teamConnections = team,
            shareRequests = team && one("composioShareRequests"),
            teamOwnership = team && one("composioTeamOwnership"),
            teamReconnect = team && one("composioTeamReconnect"),
        )
    }

    /**
     * iOS's `MexericaChatConnect.display`: a question that asks for a card (a service's, or the team MCP server step) shows loading, never
     * the plain answers, until it is known whether the card is drawn ([decided] true) or the plain question
     * stays ([decided] false); [decided] null is not known yet. Any other question is plain at once.
     */
    fun display(category: String?, mexericaConnect: JsonValue?, decided: Boolean?): ChatConnectDisplay = when (decided) {
        true -> ChatConnectDisplay.Card
        false -> ChatConnectDisplay.Plain
        null -> if (parseCard(category, mexericaConnect) != null) ChatConnectDisplay.Loading else ChatConnectDisplay.Plain
    }

    fun ready(capabilities: CatalogCapabilities?): Boolean = (capabilities?.chatConnect ?: 0) >= VERSION

    fun mcpReady(capabilities: CatalogCapabilities?): Boolean = (capabilities?.chatConnect ?: 0) >= MCP_VERSION

    /** Whether a permission row is this team MCP server: by its id, or its query profile's version. */
    fun isMcpConnectionOf(id: String, key: String): Boolean = key == "mcp:$id" || key.startsWith("mcp:$id:")

    /** A team's MCP servers (`GET /teams/:teamId/mcp-servers`, administrators only): names only, never header values. */
    fun parseMcpServers(body: JsonValue?): List<McpServer> =
        body?.get("mcpServers")?.arrayValue.orEmpty().mapNotNull(::parseMcpServer)

    fun parseMcpServer(row: JsonValue?): McpServer? {
        val id = row?.get("id")?.stringValue?.takeIf(MCP_ID::matches) ?: return null
        val name = row["name"]?.stringValue ?: return null
        return McpServer(id, name)
    }

    /** What the server takes for a new server: a name it accepts, an https URL and at most ten named headers with values. */
    fun mcpDraftReady(name: String, url: String, headers: List<Pair<String, String>>): Boolean {
        val target = runCatching { URI(url.trim()) }.getOrNull()
        return MCP_NAME.matches(name.trim()) && target?.scheme == "https" && !target.host.isNullOrEmpty() &&
            headers.size <= MCP_HEADERS && headers.all { (key, value) -> key.isNotBlank() && value.isNotEmpty() }
    }

    /** A service with its own steps (a project, a key, a query-only server) that the catalog does not list for connecting. */
    fun isQueryCard(slug: String): Boolean = slug in QUERY_MCP || slug in QUERY_CARDS

    /** The route a service starts on; only `start` is drawn in the card, the rest keep their own steps. */
    fun startRoute(toolkit: String, capabilities: CatalogCapabilities?): String? {
        if (!SLUG.matches(toolkit) || toolkit in QUERY_MCP) return null
        return when (toolkit) {
            "sentry" -> if (capabilities?.projectConnectors == true) "start-project" else null
            "posthog" -> if (capabilities?.projectConnectors == true && "posthog" in capabilities.personalKeys) "start-personal-key" else null
            "brave_search" -> if (capabilities?.braveQuery == true) "start-personal-key" else null
            else -> "start"
        }
    }

    fun parseServices(body: JsonValue?): List<CatalogService> = body?.get("items")?.arrayValue.orEmpty().mapNotNull { row ->
        val slug = row["slug"]?.stringValue?.takeIf(SLUG::matches) ?: return@mapNotNull null
        val name = row["name"]?.stringValue ?: return@mapNotNull null
        if (row["description"]?.stringValue == null) return@mapNotNull null
        val auth = row["authState"]?.stringValue?.takeIf { it in AUTH_STATES } ?: return@mapNotNull null
        CatalogService(slug, PluginsCopy.errorMessage(name), auth)
    }

    fun parseConnection(row: JsonValue?): CatalogConnection? {
        val json = row as? JsonValue.Obj ?: return null
        val id = json["id"]?.stringValue ?: return null
        val toolkit = json["toolkit"]?.stringValue?.takeIf(SLUG::matches) ?: return null
        val serviceRaw = json["serviceName"]?.stringValue ?: return null
        val status = json["status"]?.stringValue?.takeIf { it == "active" || it == "needs_reconnect" } ?: return null
        val displayRaw = json["displayName"]?.stringValue ?: return null
        val nameField = json["name"]
        if (nameField != null && !nameField.isNull && nameField.stringValue == null) return null
        val numberField = json["number"]
        val number = numberField?.numberValue
        if (numberField != null && !numberField.isNull && (number == null || number <= 0 || number != Math.floor(number))) return null
        val name = nameField?.stringValue
        val serviceName = PluginsCopy.errorMessage(serviceRaw)
        val generated = name == null && (number != null || (displayRaw == serviceRaw && displayRaw != json["identity"]?.stringValue))
        return CatalogConnection(id, toolkit, serviceName, status,
            if (generated) PluginsCopy.errorMessage(displayRaw) else displayRaw.ifEmpty { serviceName }, name,
            json["project"]?.stringValue?.takeIf { it == "pending" || it == "bound" },
            json["identity"]?.stringValue?.takeIf { it.isNotBlank() }, json["shareable"]?.boolValue)
    }

    /** Version 1 of the list; any other version reads as "no catalog connections". */
    fun parseConnections(body: JsonValue?): List<CatalogConnection>? {
        if (body?.get("version")?.numberValue != 1.0) return null
        return body["connections"]?.arrayValue?.mapNotNull(::parseConnection)
    }

    /** Version 1 of the names API; any other shape means "no names". */
    fun parseNames(body: JsonValue?): List<NamedConnection>? {
        if (body?.get("version")?.numberValue != 1.0) return null
        return body["connections"]?.arrayValue?.mapNotNull { row ->
            val id = row["id"]?.stringValue ?: return@mapNotNull null
            val display = row["displayName"]?.stringValue?.takeIf { it.isNotEmpty() } ?: return@mapNotNull null
            val revision = row["revision"]?.numberValue?.takeIf { it >= 0 && it == Math.floor(it) } ?: return@mapNotNull null
            val editable = row["editable"]?.boolValue ?: return@mapNotNull null
            NamedConnection(id, display, row["name"]?.stringValue, revision.toLong(), editable)
        }
    }

    /** A Bot's connection permissions (version 1); a shape this app does not know is refused, never guessed. */
    fun parsePolicies(body: JsonValue?): List<PolicyEntry>? {
        if (body?.get("version")?.numberValue != 1.0) return null
        val rows = body["connections"]?.arrayValue ?: throw IllegalArgumentException("Invalid connection permissions response")
        return rows.map { row ->
            val connection = row["connection"]?.stringValue
            val effects = row["applicableEffects"]?.arrayValue?.map { it.stringValue }
            val revision = row["policy"]?.get("revision")?.numberValue
            if (connection == null || effects == null || effects.any { it == null || it !in EFFECTS } ||
                revision == null || revision < 0 || revision != Math.floor(revision)) {
                throw IllegalArgumentException("Invalid connection permissions response")
            }
            PolicyEntry(connection, effects.filterNotNull(), revision.toLong())
        }
    }

    fun parseAnswered(body: JsonValue?): ChatConnectAnswered {
        val connection = body?.get("connection")?.stringValue?.takeIf(KEY::matches)
        val bots = body?.get("bots")?.arrayValue?.map { it.stringValue }
        val forThisBot = body?.get("forThisBot")?.boolValue
        if (connection == null || bots == null || bots.any { it == null } || forThisBot == null) {
            throw IllegalArgumentException("Invalid connect card answer")
        }
        return ChatConnectAnswered(connection, bots.filterNotNull(), forThisBot)
    }

    /** The connection a catalog connection is, as the Bot permissions and the card's answer name it. */
    fun connectionKey(id: String) = "composio:$id"

    /** The names API type of a catalog connection. */
    fun nameService(toolkit: String) = "composio-$toolkit"

    fun connectError(code: String?): CatalogConnectError = code?.let(CONNECT_ERRORS::get) ?: CatalogConnectError.Failed

    /** The page the sheet may open; anything else is refused before it leaves the app. */
    fun isConnectLink(url: String): Boolean = runCatching {
        val uri = URI(url)
        uri.scheme == "https" && uri.host == "connect.composio.dev" && uri.userInfo == null && uri.port == -1
    }.getOrDefault(false)

    /**
     * The open request this card asked, read from the conversation as the server keeps it (only open
     * requests are sent): matched by its own id, so a card whose request was answered never stands for a newer one.
     */
    fun openRequest(conversation: JsonValue?, requestId: String): JsonValue? =
        conversation?.get("inputRequests")?.arrayValue?.firstOrNull {
            it["id"]?.stringValue == requestId && (it["status"] == null || it["status"]?.stringValue == "open")
        }

    /**
     * The service the card connects, or null for the plain question: a server that does not answer the card,
     * a conversation of another team, a request no longer open or not a card, no service named, or a service
     * with its own steps (a project, a personal key) that keeps them on its settings page.
     */
    fun askedService(capabilities: CatalogCapabilities?, conversation: JsonValue?, teamId: String, requestId: String): String? =
        asked(capabilities, conversation, teamId, requestId)?.service

    /**
     * The card to draw, or null for the plain question: [askedService]'s rules, and a card with no service
     * (nothing found in Mexerica Plugins) only on a server that selects a team MCP server for Bots (version 3).
     */
    fun asked(capabilities: CatalogCapabilities?, conversation: JsonValue?, teamId: String, requestId: String): ChatConnectAsk? {
        if (!ready(capabilities) || conversation?.get("teamId")?.stringValue != teamId) return null
        val request = openRequest(conversation, requestId) ?: return null
        val ask = parseCard(request["category"]?.stringValue, request["mexericaConnect"]) ?: return null
        val slug = ask.service ?: return ask.takeIf { mcpReady(capabilities) }
        return ask.takeIf { startRoute(slug, capabilities) == "start" }
    }

    /** The Bot whose permissions the conversation runs with: its Bot for a Task, else itself. */
    fun thisBotOf(conversation: JsonValue?, sessionId: String): String =
        conversation?.get("credentialSource")?.get("sessionId")?.stringValue ?: sessionId

    fun botRow(row: JsonValue): ChatConnectBotRow? {
        val sessionId = row["sessionId"]?.stringValue ?: return null
        return ChatConnectBotRow(
            sessionId = sessionId,
            title = row["title"]?.stringValue.orEmpty(),
            avatar = row["avatar"]?.stringValue,
            kind = row["kind"]?.stringValue,
            isOwner = row["isOwner"]?.boolValue,
            parentSessionId = row["parentSessionId"]?.stringValue,
            credentialSource = row["credentialSource"]?.get("sessionId")?.stringValue,
            triggerRun = row["triggerRun"]?.let { !it.isNull } == true,
        )
    }

    /**
     * The Bots the card offers: the person's own, never a Task, a chat or a trigger run. The Bot this
     * chat runs as comes first and is the one chosen at first; nothing else is chosen for them.
     */
    fun bots(rows: List<ChatConnectBotRow>, thisBot: String): Pair<List<ChatConnectBot>, String?> {
        val bots = rows.filter {
            !it.avatar.isNullOrEmpty() && it.kind != "channel" && it.isOwner != false &&
                it.parentSessionId == null && it.credentialSource == null && !it.triggerRun
        }.distinctBy { it.sessionId }.map { ChatConnectBot(it.sessionId, it.title) }
            .sortedByDescending { it.id == thisBot }
        return bots to thisBot.takeIf { id -> bots.any { it.id == id } }
    }

    /** The `${scheme}://<host>` return's query (`composio-connection` unless told), or null when it is not one or repeats a key. */
    fun returnQuery(value: String, host: String = RETURN_HOST): Map<String, String>? = runCatching {
        val uri = URI(value)
        if (uri.scheme != BuildConfig.PUBLIC_SCHEME || uri.host != host || uri.userInfo != null || uri.port != -1 ||
            !uri.path.isNullOrEmpty() || uri.fragment != null) return null
        val pairs = uri.rawQuery.orEmpty().split('&').filter(String::isNotEmpty).map { part ->
            val pair = part.split('=', limit = 2)
            URLDecoder.decode(pair[0], StandardCharsets.UTF_8) to URLDecoder.decode(pair.getOrElse(1) { "" }, StandardCharsets.UTF_8)
        }
        if (pairs.map { it.first }.toSet().size != pairs.size) return null
        pairs.toMap()
    }.getOrNull()
}
