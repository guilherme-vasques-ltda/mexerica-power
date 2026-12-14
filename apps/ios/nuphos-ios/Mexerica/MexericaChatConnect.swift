import Foundation

/// The Mexerica Plugins card a Bot's question asks for (MEP-159), as Desktop reads and answers it:
/// what the server sends, what the app may open, which Bots it offers and how it finishes. Nothing
/// here draws or opens anything, so it builds and is tested without UIKit.
enum MexericaChatConnect {
    /// The first card version the app answers itself: the server checks and publishes the answer.
    static let version = 2
    static let effects = ["read", "create", "edit", "delete"]
    static let defaultEffects = ["read", "create", "edit"]

    /// The card a question asks to draw: a service slug from the search, or none.
    struct Card: Equatable, Sendable {
        var service: String?
    }

    static func isSlug(_ text: String) -> Bool {
        !text.isEmpty && text.count <= 100
            && text.unicodeScalars.allSatisfy { ("a"..."z").contains($0) || ("0"..."9").contains($0) || $0 == "_" || $0 == "-" }
    }

    /// A `preference` question with `mexericaConnect` holding nothing but a valid `service`.
    /// Anything else, or a shape this app does not know, stays a plain question.
    static func parseCard(category: String?, mexericaConnect: JSONValue?) -> Card? {
        guard category == "preference", let card = mexericaConnect?.objectValue,
              card.keys.allSatisfy({ $0 == "service" }) else { return nil }
        guard let service = card["service"] else { return Card() }
        guard let slug = service.stringValue, isSlug(slug) else { return nil }
        return Card(service: slug)
    }

    /// What the Or decided for a question, once it asked the server.
    enum Decision: Equatable, Sendable {
        case pending
        case plain
        case card(Mode)
    }

    enum Display: Equatable, Sendable {
        case loading
        case plain
        case card(Mode)
    }

    /// While the Or decides, a card it may draw waits instead of showing the plain question, whose
    /// answers would bypass the card's connecting, permissions and verified answer.
    static func display(_ card: Card?, sameTeam: Bool, decision: Decision) -> Display {
        switch decision {
        case .card(let mode): .card(mode)
        case .plain: .plain
        case .pending: card != nil && sameTeam ? .loading : .plain
        }
    }

    // MARK: - Capabilities

    struct Capabilities: Equatable, Sendable {
        var catalog = false
        var connections = false
        var chatConnect: Int?
        var projectConnectors = false
        var personalKeys: [String] = []
        var braveQuery = false
        /// Team connections (MEP-96); share requests, the owner's "Make private" and a team reconnect only with them.
        var teamConnections = false
        var shareRequests = false
        var teamOwnership = false
        var teamReconnect = false

        static let none = Capabilities()
    }

    /// `GET /composio-catalog/capabilities`. An old server answers 404 or a shape without the card:
    /// nothing is on, and the question stays plain.
    static func parseCapabilities(_ body: JSONValue?) -> Capabilities {
        guard let body = body?.objectValue else { return .none }
        let catalog = body["composioCatalog"]?.boolValue == true
        let connections = catalog && body["composioConnections"]?.boolValue == true
        let hosted = body["composioHostedPersonalKey"]?.arrayValue?.compactMap(\.stringValue) ?? []
        let personalKeys = connections ? ["posthog", "brave_search"].filter(hosted.contains) : []
        var chatConnect: Int?
        if connections, let number = body["chatConnect"]?.numberValue, number > 0, number <= 9_007_199_254_740_991,
           number.rounded() == number {
            chatConnect = Int(number)
        }
        let team = connections && body["composioTeamConnections"]?.numberValue == 1
        return Capabilities(
            catalog: catalog, connections: connections, chatConnect: chatConnect,
            projectConnectors: connections && body["composioProjectConnectors"]?.boolValue == true,
            personalKeys: personalKeys,
            braveQuery: personalKeys.contains("brave_search") && body["composioBraveQuery"]?.boolValue == true,
            teamConnections: team,
            shareRequests: team && body["composioShareRequests"]?.numberValue == 1,
            teamOwnership: team && body["composioTeamOwnership"]?.numberValue == 1,
            teamReconnect: team && body["composioTeamReconnect"]?.numberValue == 1)
    }

    static func ready(_ capabilities: Capabilities?) -> Bool {
        (capabilities?.chatConnect ?? 0) >= version
    }

    private static let queryMcpSlugs: Set = ["context7", "context7_mcp", "firecrawl", "firecrawl_mcp", "sentry_mcp", "posthog_mcp"]

    /// The start route a service connects through; the card draws only for `start`: a service with
    /// its own steps (a project, a personal key) keeps them on its settings page.
    static func startRoute(_ toolkit: String, _ capabilities: Capabilities?) -> String? {
        guard isSlug(toolkit), !queryMcpSlugs.contains(toolkit) else { return nil }
        switch toolkit {
        case "sentry": return capabilities?.projectConnectors == true ? "start-project" : nil
        case "posthog":
            return capabilities?.projectConnectors == true && capabilities?.personalKeys.contains("posthog") == true
                ? "start-personal-key" : nil
        case "brave_search": return capabilities?.braveQuery == true ? "start-personal-key" : nil
        default: return "start"
        }
    }

    /// The service the card draws for, or nil for the plain question the server also sent: a card for no
    /// service, a server before version 2, a service with its own steps, one that needs setup or is not in
    /// the catalog, or a question from another team.
    static func cardService(_ card: Card?, capabilities: Capabilities?, services: [Service], sameTeam: Bool) -> Service? {
        guard sameTeam, let slug = card?.service, ready(capabilities), startRoute(slug, capabilities) == "start",
              let service = services.first(where: { $0.slug == slug }), service.authState != "needs_setup" else { return nil }
        return service
    }

    // MARK: - Catalog

    struct Service: Equatable, Sendable {
        let slug: String
        let name: String
        /// `composio_managed` (sign in), `personal_key` (a key on the hosted page) or `needs_setup`.
        let authState: String
    }

    struct Connection: Equatable, Identifiable, Sendable {
        let id: String
        let toolkit: String
        let serviceName: String
        let status: String
        let displayName: String
        let name: String?
        var number: Int?
        /// `pending` until the person confirms the project of a service that binds one; nil for the rest.
        var project: String?
        /// The account in the service, when the server shows it, to tell accounts of one service apart.
        var identity: String? = nil
        /// False when the server says the connection stays private; nil on an older server.
        var shareable: Bool? = nil
    }

    /// The provider's product word, shown to people as Mexerica Plugins.
    static func pluginsText(_ text: String) -> String { PluginsCopy.errorMessage(text) }

    static func parseServices(_ body: JSONValue?) -> [Service] {
        (body?["items"]?.arrayValue ?? []).compactMap { row in
            guard let slug = row["slug"]?.stringValue, isSlug(slug), let name = row["name"]?.stringValue,
                  row["description"]?.stringValue != nil, let auth = row["authState"]?.stringValue,
                  ["composio_managed", "personal_key", "needs_setup"].contains(auth) else { return nil }
            return Service(slug: slug, name: pluginsText(name), authState: auth)
        }
    }

    static func parseConnection(_ row: JSONValue?) -> Connection? {
        guard let row, let id = row["id"]?.stringValue, let toolkit = row["toolkit"]?.stringValue, isSlug(toolkit),
              let serviceName = row["serviceName"]?.stringValue, let status = row["status"]?.stringValue,
              status == "active" || status == "needs_reconnect", let displayName = row["displayName"]?.stringValue
        else { return nil }
        let rawName = row["name"]
        guard rawName == nil || rawName?.isNull == true || rawName?.stringValue != nil else { return nil }
        let rawNumber = row["number"]
        var number: Double?
        if let rawNumber, !rawNumber.isNull {
            guard let value = rawNumber.numberValue, value > 0, value.rounded() == value else { return nil }
            number = value
        }
        let name = rawName?.stringValue
        let service = pluginsText(serviceName)
        let generated = name == nil
            && (number != nil || (displayName == serviceName && displayName != row["identity"]?.stringValue))
        return Connection(
            id: id, toolkit: toolkit, serviceName: service, status: status,
            displayName: generated ? pluginsText(displayName) : (displayName.isEmpty ? service : displayName), name: name,
            number: number.flatMap { Int(exactly: $0) },
            project: row["project"]?.stringValue.flatMap { ["pending", "bound"].contains($0) ? $0 : nil },
            identity: row["identity"]?.stringValue.flatMap { $0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : $0 },
            shareable: row["shareable"]?.boolValue)
    }

    /// Version 1 of the list; any other version reads as "no catalog connections".
    static func parseConnections(_ body: JSONValue?) -> [Connection]? {
        guard body?["version"]?.numberValue == 1, let rows = body?["connections"]?.arrayValue else { return nil }
        return rows.compactMap(parseConnection)
    }

    /// The sign-in page the sheet may open: the provider's https page, with no user, password or port.
    static func isConnectLink(_ url: URL) -> Bool {
        guard let parts = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return false }
        return parts.scheme?.lowercased() == "https" && parts.host?.lowercased() == "connect.composio.dev"
            && parts.user == nil && parts.password == nil && parts.port == nil
    }

    /// Why connecting failed, in the card's words.
    enum ConnectError: String, Equatable, Sendable {
        case otherAccount, cancelled, limit, pendingLimit, needsSetup, notConfigured, failed
    }

    static func connectError(_ code: String?) -> ConnectError {
        switch code {
        case "composio_identity_mismatch": .otherAccount
        case "access_denied": .cancelled
        case "composio_connection_limit": .limit
        case "composio_connection_pending_limit": .pendingLimit
        case "composio_service_needs_setup": .needsSetup
        case "composio_connections_not_configured": .notConfigured
        default: .failed
        }
    }

    // MARK: - The sign-in's return

    /// What the sheet came back with, for this card's flow only.
    enum Return: Equatable, Sendable {
        case code(String)
        case error(String)
        /// Not this flow's return (another state, or no `mexerica://composio-connection` link): it never
        /// finishes this card.
        case foreign
    }

    /// Reads `mexerica://composio-connection?state=…&code=…` (or `&error=…`) for the flow started with `state`.
    static func route(_ url: URL, state: String) -> Return {
        guard let parts = URLComponents(url: url, resolvingAgainstBaseURL: false),
              parts.scheme?.lowercased() == "mexerica", parts.host?.lowercased() == "composio-connection", !state.isEmpty
        else { return .foreign }
        let items = parts.queryItems ?? []
        func value(_ name: String) -> String? {
            items.first { $0.name == name }?.value.flatMap { $0.isEmpty ? nil : $0 }
        }
        guard value("state") == state else { return .foreign }
        if let error = value("error") { return .error(error) }
        guard let code = value("code") else { return .error("missing_code") }
        return .code(code)
    }

    // MARK: - Bots

    struct BotRow: Equatable, Sendable {
        let sessionId: String
        let title: String
        var isBot = true
        var isOwner: Bool? = true
        var parentSessionId: String?
        /// The Bot a Task under it uses the credentials of.
        var credentialSource: String?
        var triggerRun = false
    }

    struct Bot: Equatable, Identifiable, Sendable {
        let id: String
        let title: String
    }

    /// The Bots the card offers: the person's own, never a Task, a chat or a trigger run. The Bot this
    /// chat runs as comes first and is the one chosen at first; nothing else is chosen for them.
    static func bots(_ rows: [BotRow], sessionId: String) -> (bots: [Bot], thisBot: String?) {
        let here = rows.first { $0.sessionId == sessionId }
        let thisBot = here?.credentialSource ?? sessionId
        let offered = rows
            .filter { $0.isBot && $0.isOwner != false && $0.parentSessionId == nil && $0.credentialSource == nil && !$0.triggerRun }
            .map { Bot(id: $0.sessionId, title: $0.title) }
        var seen = Set<String>()
        let unique = offered.filter { seen.insert($0.id).inserted }
        let ordered = unique.filter { $0.id == thisBot } + unique.filter { $0.id != thisBot }
        return (ordered, ordered.contains { $0.id == thisBot } ? thisBot : nil)
    }

    // MARK: - Finishing

    static func connectionKey(_ id: String) -> String { "composio:\(id)" }

    /// The names API type of a catalog connection.
    static func nameService(_ toolkit: String) -> String { "composio-\(toolkit)" }

    struct PolicyEntry: Equatable, Sendable {
        let connection: String
        let applicableEffects: [String]
        let revision: Int
    }

    /// Version 1 of a Bot's connection permissions; a shape this app does not know is refused.
    static func parsePolicies(_ body: JSONValue?) -> [PolicyEntry]? {
        guard body?["version"]?.numberValue == 1, let rows = body?["connections"]?.arrayValue else { return nil }
        var entries: [PolicyEntry] = []
        for row in rows {
            guard let connection = row["connection"]?.stringValue,
                  let applicable = row["applicableEffects"]?.arrayValue?.compactMap(\.stringValue),
                  applicable.allSatisfy(effects.contains),
                  let number = row["policy"]?["revision"]?.numberValue, let revision = Int(exactly: number), revision >= 0
            else { return nil }
            entries.append(PolicyEntry(connection: connection, applicableEffects: applicable, revision: revision))
        }
        return entries
    }

    struct NamedConnection: Equatable, Sendable {
        let id: String
        let displayName: String
        let revision: Int
        let editable: Bool
    }

    static func parseNames(_ body: JSONValue?) -> [NamedConnection]? {
        guard body?["version"]?.numberValue == 1, let rows = body?["connections"]?.arrayValue else { return nil }
        return rows.compactMap { row in
            guard let id = row["id"]?.stringValue, let displayName = row["displayName"]?.stringValue, !displayName.isEmpty,
                  let number = row["revision"]?.numberValue, let revision = Int(exactly: number), revision >= 0,
                  let editable = row["editable"]?.boolValue else { return nil }
            return NamedConnection(id: id, displayName: displayName, revision: revision, editable: editable)
        }
    }

    /// What the server verified and told the Bot.
    struct Answered: Equatable, Sendable {
        let connection: String
        let bots: [String]
        let forThisBot: Bool
    }

    static func parseAnswered(_ body: JSONValue?) -> Answered? {
        guard let connection = body?["connection"]?.stringValue, isConnectionKey(connection),
              let bots = body?["bots"]?.arrayValue, bots.allSatisfy({ $0.stringValue != nil }),
              let forThisBot = body?["forThisBot"]?.boolValue else { return nil }
        return Answered(connection: connection, bots: bots.compactMap(\.stringValue), forThisBot: forThisBot)
    }

    private static func isConnectionKey(_ key: String) -> Bool {
        let parts = key.split(separator: ":", omittingEmptySubsequences: false).map(String.init)
        switch parts.count {
        case 2: return (parts[0] == "composio" || parts[0] == "mcp") && isObjectId(parts[1])
        case 3: return parts[0] == "mcp" && isObjectId(parts[1]) && parts[2].count == 64 && isHex(parts[2])
        default: return false
        }
    }

    private static func isObjectId(_ id: String) -> Bool { id.count == 24 && isHex(id) }

    private static func isHex(_ text: String) -> Bool {
        text.unicodeScalars.allSatisfy { ("0"..."9").contains($0) || ("a"..."f").contains($0) }
    }

    /// The card's answer: the connection it made, and who it names.
    struct Answer: Encodable, Equatable, Sendable {
        let sessionId: String
        let requestId: String
        let connection: String
        let botIds: [String]
    }

    /// The calls the card finishes with; the app's is `MexericaChatConnectAPI`.
    protocol Server {
        func policies(teamId: String, botId: String) async throws -> [PolicyEntry]?
        func names(service: String) async throws -> [NamedConnection]?
        func rename(service: String, id: String, name: String, revision: Int) async throws
        func writePolicy(teamId: String, botId: String, connection: String, _ write: PolicyWrite) async throws
        func answer(teamId: String, _ answer: Answer) async throws -> Answered
        func mcpServers(teamId: String) async throws -> [McpServer]
        func addMcpServer(teamId: String, _ input: McpServerInput) async throws -> McpServer
    }

    /// One Bot's permission for a connection: the chosen effects, or every action of a connection whose
    /// actions are not classified, which needs the person's explicit consent.
    enum PolicyWrite: Encodable, Equatable, Sendable {
        case selected(effects: [String], revision: Int)
        case all(revision: Int)

        private enum Keys: String, CodingKey { case mode, effects, confirmAllActions, revision }

        func encode(to encoder: Encoder) throws {
            var body = encoder.container(keyedBy: Keys.self)
            switch self {
            case .selected(let effects, let revision):
                try body.encode("selected", forKey: .mode)
                try body.encode(effects, forKey: .effects)
                try body.encode(revision, forKey: .revision)
            case .all(let revision):
                try body.encode("all", forKey: .mode)
                try body.encode(true, forKey: .confirmAllActions)
                try body.encode(revision, forKey: .revision)
            }
        }
    }

    enum FinishResult: Equatable, Sendable {
        case answered(Answered)
        /// A chosen Bot cannot use the connection (or anything chosen): nothing was enabled.
        case refused
        /// This many Bots were enabled before a later step failed.
        case saved(Int)
        /// More Bots than the answer names: nothing was checked or enabled.
        case tooManyBots
    }

    /// The most Bots one answer names; the server refuses more.
    static let maxBots = 20

    /// Checks or unchecks a Bot; past `maxBots` a new one stays unchecked.
    static func toggle(_ botId: String, in botIds: [String]) -> [String] {
        if botIds.contains(botId) { return botIds.filter { $0 != botId } }
        return botIds.count < maxBots ? botIds + [botId] : botIds
    }

    /// Names the catalog connection the person picked, then enables it and answers as `enableAndAnswer`.
    static func finish(
        server: Server, teamId: String, sessionId: String, requestId: String, connection: Connection,
        name: String, botIds: [String], effects chosen: [String]
    ) async throws -> FinishResult {
        let name = name.trimmingCharacters(in: .whitespacesAndNewlines)
        return try await enableAndAnswer(
            server: server, teamId: teamId, sessionId: sessionId, requestId: requestId, key: connectionKey(connection.id),
            botIds: botIds, effects: chosen
        ) {
            guard !name.isEmpty, name != connection.displayName else { return }
            let service = nameService(connection.toolkit)
            if let named = try await server.names(service: service)?.first(where: { $0.id == connection.id }), named.editable {
                try await server.rename(service: service, id: named.id, name: name, revision: named.revision)
            }
        }
    }

    /// Checks every chosen Bot first, so nothing is enabled when one of them cannot use the connection
    /// `key`; then runs `beforeWrites`, enables it for each Bot and has the server answer the card. A
    /// connection whose actions are not classified is enabled for all of them only with `allActions`, the
    /// person's explicit consent; without it nothing is written. A failure after a Bot was enabled is not
    /// thrown: the result says how many were, for the card to tell.
    static func enableAndAnswer(
        server: Server, teamId: String, sessionId: String, requestId: String, key: String,
        botIds: [String], effects chosen: [String], allActions: Bool = false, beforeWrites: () async throws -> Void = {}
    ) async throws -> FinishResult {
        guard botIds.count <= maxBots else { return .tooManyBots }
        var writes: [(botId: String, write: PolicyWrite)] = []
        for botId in botIds {
            guard let entry = try await server.policies(teamId: teamId, botId: botId)?.first(where: { $0.connection == key })
            else { return .refused }
            if entry.applicableEffects.isEmpty {
                guard allActions else { return .refused }
                writes.append((botId, .all(revision: entry.revision)))
            } else {
                let effects = chosen.filter(entry.applicableEffects.contains)
                guard !effects.isEmpty else { return .refused }
                writes.append((botId, .selected(effects: effects, revision: entry.revision)))
            }
        }
        try await beforeWrites()
        var saved = 0
        do {
            for write in writes {
                try await server.writePolicy(teamId: teamId, botId: write.botId, connection: key, write.write)
                saved += 1
            }
            return .answered(try await server.answer(
                teamId: teamId, Answer(sessionId: sessionId, requestId: requestId, connection: key, botIds: botIds)))
        } catch {
            if saved == 0 { throw error }
            return .saved(saved)
        }
    }

    // MARK: - Own MCP server

    /// What the card draws for a question it may answer: the catalog service, or the own-server step
    /// when the question names no service.
    enum Mode: Equatable, Sendable {
        case service(Service)
        case ownServer
    }

    static func mode(_ card: Card?, capabilities: Capabilities?, services: [Service], sameTeam: Bool) -> Mode? {
        guard let card, sameTeam, ready(capabilities) else { return nil }
        guard card.service != nil else { return mcpReady(capabilities) ? .ownServer : nil }
        return cardService(card, capabilities: capabilities, services: services, sameTeam: sameTeam).map(Mode.service)
    }

    /// The connection a team's own MCP server is, as the Bot permissions and the card's answer name it.
    static func mcpConnectionKey(_ id: String) -> String { "mcp:\(id)" }

    /// The first card version whose answer also selects a team MCP server for the Bots it enabled.
    static let mcpVersion = 3

    static func mcpReady(_ capabilities: Capabilities?) -> Bool {
        (capabilities?.chatConnect ?? 0) >= mcpVersion
    }

    /// Whether a permission row is this team MCP server: by its id, or its query profile's version.
    static func isMcpConnection(of id: String, _ key: String) -> Bool {
        key == mcpConnectionKey(id) || key.hasPrefix("\(mcpConnectionKey(id)):")
    }

    /// A server picked for the card, as the Bot permissions name it, and whether its actions are classified.
    struct McpChoice: Equatable, Sendable {
        let server: McpServer
        let key: String
        let unclassified: Bool
    }

    /// Reads how one Bot's permissions name the server (`reader`: this chat's Bot, or the first offered).
    /// Nil when they do not list it, or when there is no Bot to read: it cannot be enabled from the chat.
    static func chooseMcp(server: Server, teamId: String, _ mcp: McpServer, reader: String?) async throws -> McpChoice? {
        guard let reader else { return nil }
        guard let entry = try await server.policies(teamId: teamId, botId: reader)?.first(where: { isMcpConnection(of: mcp.id, $0.connection) })
        else { return nil }
        return McpChoice(server: mcp, key: entry.connection, unclassified: entry.applicableEffects.isEmpty)
    }

    /// Only a team administrator lists or adds MCP servers; until the team's role is known, neither.
    enum McpAccess: Equatable, Sendable {
        case unknown, adminOnly, admin
    }

    static func mcpAccess(isAdministrator: Bool?) -> McpAccess {
        switch isAdministrator {
        case nil: .unknown
        case true?: .admin
        case false?: .adminOnly
        }
    }

    /// A team's MCP server as the server returns it: header names only, never their values.
    struct McpServer: Equatable, Identifiable, Sendable {
        let id: String
        let name: String
        let url: String
        let headers: [String]
    }

    static func parseMcpServer(_ row: JSONValue?) -> McpServer? {
        guard let id = row?["id"]?.stringValue, isObjectId(id), let name = row?["name"]?.stringValue, !name.isEmpty,
              let url = row?["url"]?.stringValue else { return nil }
        return McpServer(id: id, name: name, url: url, headers: row?["headers"]?.arrayValue?.compactMap(\.stringValue) ?? [])
    }

    /// `GET /teams/:id/mcp-servers`; rows this app cannot read are left out.
    static func parseMcpServers(_ body: JSONValue?) -> [McpServer]? {
        body?["mcpServers"]?.arrayValue?.compactMap(parseMcpServer)
    }

    static let maxHeaders = 10

    /// One header row of the add form. The value is typed in a secure field and leaves the app only in
    /// the create call.
    struct McpHeader: Equatable, Identifiable, Sendable {
        let id = UUID()
        var name = ""
        var value = ""
    }

    /// The create call's body, the same as Settings sends.
    struct McpServerInput: Encodable, Sendable {
        struct Header: Encodable, Sendable {
            let name: String
            let value: String
        }

        let name: String
        let url: String
        let headers: [Header]
    }

    /// The add form. `take()` hands the body to send and clears every header value from the form.
    struct McpDraft: Equatable, Sendable {
        var name = ""
        var url = ""
        var headers: [McpHeader] = []

        private var rows: [McpHeader] {
            headers.filter { !$0.name.isEmpty || !$0.value.isEmpty }
        }

        var validationMessage: String? {
            let name = name.trimmingCharacters(in: .whitespacesAndNewlines)
            guard name.range(of: "^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$", options: .regularExpression) != nil else {
                return String(localized: "Name: start with A-Z, a-z or 0-9. Use only these characters, - or _ (up to 64). Example: my-mcp.")
            }
            if name.lowercased().range(of: "^nuphos-(credentials|tools)(_|$)", options: .regularExpression) != nil {
                return String(localized: "This name is reserved. Choose another name.")
            }
            guard isMcpURL(url.trimmingCharacters(in: .whitespacesAndNewlines)) else {
                return String(localized: "Use the HTTPS MCP endpoint, not the login page. Remove credentials, query parameters and fragments.")
            }
            guard rows.count <= maxHeaders,
                  rows.allSatisfy({ isHeaderName($0.name) && isHeaderValue($0.value) }),
                  Set(rows.map { $0.name.lowercased() }).count == rows.count else {
                return String(localized: "Check the headers. Use unique, allowed names and fill in new values or remove incomplete rows.")
            }
            return nil
        }

        var input: McpServerInput? {
            guard validationMessage == nil else { return nil }
            let name = name.trimmingCharacters(in: .whitespacesAndNewlines)
            let url = url.trimmingCharacters(in: .whitespacesAndNewlines)
            return McpServerInput(name: name, url: url, headers: rows.map { .init(name: $0.name, value: $0.value) })
        }

        mutating func take() -> McpServerInput? {
            guard let input else { return nil }
            clearValues()
            return input
        }

        mutating func clearValues() {
            headers = headers.map { McpHeader(name: $0.name) }
        }
    }

    /// An https address with a host and nothing a token could hide in (a user, a query, a fragment).
    /// The server checks the rest, such as private addresses.
    static func isMcpURL(_ text: String) -> Bool {
        guard text.utf16.count <= 2048, let parts = URLComponents(string: text), parts.scheme?.lowercased() == "https",
              let host = parts.host, !host.isEmpty, parts.user == nil, parts.password == nil,
              parts.query == nil, parts.fragment == nil else { return false }
        return true
    }

    private static let headerNameCharacters = Set("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!#$%&'*+.^_`|~-")
    private static let reservedHeaders: Set = ["host", "content-length", "content-type", "transfer-encoding", "connection",
                                               "user-agent", "accept-encoding"]

    static func isHeaderName(_ name: String) -> Bool {
        (1...64).contains(name.count) && name.allSatisfy(headerNameCharacters.contains) && !reservedHeaders.contains(name.lowercased())
    }

    static func isHeaderValue(_ value: String) -> Bool {
        (1...4096).contains(value.utf16.count) && !value.unicodeScalars.contains { $0 == "\r" || $0 == "\n" || $0 == "\0" }
    }

    /// The team's servers, read only by an administrator: anyone else makes no call.
    static func mcpServers(server: Server, teamId: String, access: McpAccess) async throws -> [McpServer] {
        guard access == .admin else { return [] }
        return try await server.mcpServers(teamId: teamId)
    }

    /// Adds the server, only for an administrator: anyone else sends nothing and gets nil.
    static func addMcpServer(server: Server, teamId: String, access: McpAccess, _ input: McpServerInput) async throws -> McpServer? {
        guard access == .admin else { return nil }
        return try await server.addMcpServer(teamId: teamId, input)
    }
}
