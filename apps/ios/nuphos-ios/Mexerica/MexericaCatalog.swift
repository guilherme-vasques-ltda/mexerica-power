import Foundation

/// The Mexerica Plugins catalog on the Connectors page (MEP-79), as Desktop reads it: the person's own
/// catalog connections with their names and numbers, and the services they can add. Nothing here draws or
/// opens anything, so it builds and is tested without UIKit. The chat card (`MexericaChatConnect`) keeps
/// its own steps; this file only reuses its parsers and its sign-in return.
enum MexericaCatalog {
    typealias Connect = MexericaChatConnect

    // MARK: - Server

    /// The calls this page makes; the app's is `MexericaChatConnectAPI`.
    protocol Server {
        func capabilities() async -> Connect.Capabilities
        /// Nil when the server has no catalog (an older one) or answers a shape this app does not read.
        func services(query: String, cursor: String?) async throws -> Page?
        /// Nil when the server has no personal catalog connections or lists them in a version this app does not read.
        func catalogConnections(teamId: String) async throws -> [Connect.Connection]?
        func start(teamId: String, toolkit: String, route: String, reconnect: String?) async throws -> (state: String, url: URL)
        func complete(teamId: String, state: String, code: String, asNew: Bool) async throws -> Connect.Connection
        func remove(teamId: String, id: String) async throws
        func names(service: String) async throws -> [Connect.NamedConnection]?
        func setName(service: String, id: String, name: String?, revision: Int) async throws
        /// The server's error code for a refused call; nil for anything else.
        func errorCode(_ error: Error) -> String?
    }

    // MARK: - Services

    struct Entry: Equatable, Identifiable, Sendable {
        let slug: String
        let name: String
        let description: String
        let authState: String
        /// The service's logo, only over https.
        var logoURL: URL? = nil
        /// Where the server files the service; nil on a server that sends none.
        var category: String? = nil

        var id: String { slug }
    }

    struct Page: Equatable, Sendable {
        var items: [Entry]
        var nextCursor: String?
    }

    static func parsePage(_ body: JSONValue?) -> Page {
        let items: [Entry] = (body?["items"]?.arrayValue ?? []).compactMap { row in
            guard let slug = row["slug"]?.stringValue, Connect.isSlug(slug), let name = row["name"]?.stringValue,
                  let description = row["description"]?.stringValue, let auth = row["authState"]?.stringValue,
                  ["composio_managed", "personal_key", "needs_setup"].contains(auth) else { return nil }
            return Entry(slug: slug, name: Connect.pluginsText(name), description: Connect.pluginsText(description), authState: auth,
                         logoURL: httpsURL(row["logoUrl"]?.stringValue), category: row["category"]?.stringValue)
        }
        return Page(items: items, nextCursor: body?["nextCursor"]?.stringValue)
    }

    /// Whether the server says a logo disappears on this theme; an older server's address never does.
    static func logoDisappears(_ url: URL, dark: Bool) -> Bool {
        URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.contains(URLQueryItem(name: "tone", value: dark ? "dark" : "light")) ?? false
    }

    /// An https address without a user or password; anything else is no logo.
    static func httpsURL(_ text: String?) -> URL? {
        guard let text, let url = URL(string: text), url.scheme?.lowercased() == "https", url.host?.isEmpty == false,
              url.user == nil, url.password == nil else { return nil }
        return url
    }

    /// Services with steps of their own (a project, a personal key, a query MCP server): Desktop draws them
    /// as cards of their own, so the list leaves them out and the chat connects them.
    private static let ownStepServices: Set = [
        "sentry", "posthog", "brave_search", "context7", "firecrawl",
        "context7_mcp", "firecrawl_mcp", "sentry_mcp", "posthog_mcp",
    ]

    /// Whether services that need setup by whoever runs the server (`needs_setup`) are shown. Off: the list
    /// and the search leave them out until the server prepares them. On brings back how they were shown.
    static let showSetupServices = false

    static func isListed(_ entry: Entry) -> Bool { !ownStepServices.contains(entry.slug) }

    /// A listed service as the search shows it: one that needs setup only while `showSetup` is on.
    static func isShown(_ entry: Entry, showSetup: Bool = showSetupServices) -> Bool {
        isListed(entry) && (showSetup || entry.authState != "needs_setup")
    }

    /// Only a plain sign-in connects here; a service that asks for its own key, or that whoever runs the
    /// server has not prepared, stays off.
    static func canConnect(_ entry: Entry) -> Bool { entry.authState == "composio_managed" }

    static func hasBlocked(_ entries: [Entry]) -> Bool { entries.contains { !canConnect($0) } }

    /// `current` with the next page after it, the services already shown left out of it.
    static func appending(_ page: Page, to current: [Entry]) -> [Entry] {
        var shown = Set(current.map(\.slug))
        return current + page.items.filter { shown.insert($0.slug).inserted }
    }

    static func trimmedQuery(_ text: String) -> String {
        String(text.trimmingCharacters(in: .whitespacesAndNewlines).prefix(120))
    }

    // MARK: - Connections

    /// The page shows only when the server announces both the catalog and the personal connections.
    static func available(_ capabilities: Connect.Capabilities) -> Bool {
        capabilities.catalog && capabilities.connections
    }

    struct Row: Equatable, Identifiable, Sendable {
        let connection: Connect.Connection
        /// The connection's name and number from the names API; its plain label while there is none.
        let label: String
        let named: Connect.NamedConnection?
        let reconnectRoute: String?

        var id: String { connection.id }
        var needsReconnect: Bool { connection.status == "needs_reconnect" }
        var canRename: Bool { named?.editable == true }
        var canReconnect: Bool { needsReconnect && reconnectRoute != nil }
    }

    /// A service reconnects through the route it connects with, except Sentry, which binds a project.
    static func reconnectRoute(_ toolkit: String, _ capabilities: Connect.Capabilities) -> String? {
        toolkit == "sentry" ? nil : Connect.startRoute(toolkit, capabilities)
    }

    struct Overview: Equatable, Sendable {
        var capabilities: Connect.Capabilities
        var rows: [Row]
    }

    enum Loaded: Equatable, Sendable {
        /// An older server, or one without the catalog: nothing is shown, and no error either.
        case unavailable
        case ready(Overview)
    }

    static func rows(_ connections: [Connect.Connection], names: [String: Connect.NamedConnection],
                     capabilities: Connect.Capabilities) -> [Row] {
        connections.map { connection in
            let named = names[connection.id]
            return Row(connection: connection, label: named?.displayName ?? connection.displayName, named: named,
                       reconnectRoute: reconnectRoute(connection.toolkit, capabilities))
        }
    }

    static func load(server: Server, teamId: String) async throws -> Loaded {
        let capabilities = await server.capabilities()
        guard available(capabilities) else { return .unavailable }
        guard let connections = try await server.catalogConnections(teamId: teamId) else { return .unavailable }
        let names = await names(server: server, connections)
        return .ready(Overview(capabilities: capabilities, rows: rows(connections, names: names, capabilities: capabilities)))
    }

    /// The names of every service the connections belong to. A service whose names cannot be read keeps the
    /// plain label of its connections, never an error.
    static func names(server: Server, _ connections: [Connect.Connection]) async -> [String: Connect.NamedConnection] {
        var found: [String: Connect.NamedConnection] = [:]
        for toolkit in Set(connections.map(\.toolkit)).sorted() {
            guard let rows = try? await server.names(service: Connect.nameService(toolkit)) else { continue }
            for row in rows { found[row.id] = row }
        }
        return found
    }

    /// Reads the names again after a rename; the connections stay as they are.
    static func refreshNames(server: Server, _ overview: Overview) async -> Overview {
        let connections = overview.rows.map(\.connection)
        let names = await names(server: server, connections)
        return Overview(capabilities: overview.capabilities,
                        rows: rows(connections, names: names, capabilities: overview.capabilities))
    }

    // MARK: - Connecting

    /// What the system's sign-in sheet came back with.
    enum Sheet: Equatable, Sendable {
        case returned(URL)
        case cancelled
        case failed
    }

    enum Outcome: Equatable, Sendable {
        case connected(Connect.Connection)
        case cancelled
        /// The account that signed in is not the one being reconnected; the person decides to keep it as new.
        case otherAccount(state: String, code: String)
        case failed(Connect.ConnectError)
    }

    /// Starts the sign-in, opens the provider's page with `open`, and finishes with the code the return link
    /// carries. `reconnect` is the connection being signed in again.
    static func connect(
        server: Server, teamId: String, toolkit: String, route: String, reconnect: String? = nil,
        open: (URL) async -> Sheet
    ) async -> Outcome {
        await connect(
            start: { try await server.start(teamId: teamId, toolkit: toolkit, route: route, reconnect: reconnect) },
            finish: { try await server.complete(teamId: teamId, state: $0, code: $1, asNew: $2) },
            errorCode: server.errorCode, open: open)
    }

    /// The same sign-in through any start and complete calls (a team connection has its own).
    static func connect(
        start: () async throws -> (state: String, url: URL),
        finish: (String, String, Bool) async throws -> Connect.Connection,
        errorCode: (Error) -> String?,
        open: (URL) async -> Sheet
    ) async -> Outcome {
        do {
            let started = try await start()
            switch await open(started.url) {
            case .cancelled: return .cancelled
            case .failed: return .failed(.failed)
            case .returned(let url):
                switch Connect.route(url, state: started.state) {
                case .foreign: return .failed(.failed)
                case .error(let code):
                    let reason = Connect.connectError(code)
                    return reason == .cancelled ? .cancelled : .failed(reason == .otherAccount ? .failed : reason)
                case .code(let code):
                    return await complete(state: started.state, code: code, asNew: false, with: finish, errorCode: errorCode)
                }
            }
        } catch {
            let reason = Connect.connectError(errorCode(error))
            return .failed(reason == .otherAccount ? .failed : reason)
        }
    }

    static func complete(server: Server, teamId: String, state: String, code: String, asNew: Bool) async -> Outcome {
        await complete(state: state, code: code, asNew: asNew,
                       with: { try await server.complete(teamId: teamId, state: $0, code: $1, asNew: $2) }, errorCode: server.errorCode)
    }

    static func complete(
        state: String, code: String, asNew: Bool,
        with finish: (String, String, Bool) async throws -> Connect.Connection, errorCode: (Error) -> String?
    ) async -> Outcome {
        do {
            return .connected(try await finish(state, code, asNew))
        } catch {
            let reason = Connect.connectError(errorCode(error))
            if reason == .otherAccount && !asNew { return .otherAccount(state: state, code: code) }
            return .failed(reason == .otherAccount ? .failed : reason)
        }
    }

    // MARK: - Names

    enum RenameError: Equatable, Sendable {
        case inUse, invalid, stale, other
    }

    static func renameError(_ code: String?) -> RenameError {
        switch code {
        case "connection_name_unavailable": .inUse
        case "invalid_connection_name": .invalid
        case "connection_name_changed", "connection_identity_changed", "connection_names_changed": .stale
        default: .other
        }
    }

    static let maxNameLength = 64

    enum NameChange: Equatable, Sendable {
        case set(String)
        /// An empty name brings back the automatic name with its number.
        case reset
        case invalid
    }

    static func nameChange(_ text: String) -> NameChange {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.isEmpty { return .reset }
        return trimmed.count <= maxNameLength ? .set(trimmed) : .invalid
    }

    /// Renames the connection `row` stands for, on the revision it was read with. False when it cannot be
    /// renamed (no names API for it, not editable, or a name that is too long): nothing is sent.
    static func rename(server: Server, row: Row, to text: String) async throws -> Bool {
        guard let named = row.named, named.editable else { return false }
        let name: String?
        switch nameChange(text) {
        case .invalid: return false
        case .reset: name = nil
        case .set(let text): name = text
        }
        try await server.setName(service: Connect.nameService(row.connection.toolkit), id: named.id, name: name, revision: named.revision)
        return true
    }

    // MARK: - Words

    /// Why connecting failed; a cancelled sheet says nothing.
    static func message(_ reason: Connect.ConnectError) -> String? {
        switch reason {
        case .cancelled: nil
        case .limit: String(localized: "You reached the limit of catalog connections.")
        case .pendingLimit: String(localized: "Too many connections in progress. Finish or wait a few minutes.")
        case .needsSetup: String(localized: "This service needs setup on the server before it can be connected.")
        case .notConfigured: String(localized: "Connecting catalog services is not set up on this server.")
        case .otherAccount, .failed: String(localized: "The connection could not be finished. Try again.")
        }
    }

    static func message(_ error: RenameError, fallback: String) -> String {
        switch error {
        case .inUse: String(localized: "This name is already in use.")
        case .invalid: String(localized: "Use a name of 1 to 64 characters.")
        case .stale: String(localized: "This connection changed in the meantime. Try again.")
        case .other: fallback
        }
    }

    /// The line under a connection's name.
    static func status(_ row: Row) -> String {
        let state: String
        if row.needsReconnect {
            state = String(localized: "Reconnect required")
        } else {
            switch row.connection.project {
            case "bound": state = String(localized: "Project confirmed")
            case "pending": state = String(localized: "Confirm the project in Mexerica on a computer")
            default: state = String(localized: "Only me")
            }
        }
        let account = row.connection.identity.flatMap { $0 == row.label ? nil : $0 }
        return [row.connection.serviceName, account, state].compactMap { $0 }.joined(separator: " · ")
    }

    /// Whether a connection may be offered to the team: the server shares, a team is chosen, the connection
    /// is active and the server did not keep it private.
    static func canShare(_ row: Row, shares: Bool, hasTeam: Bool) -> Bool {
        shares && hasTeam && !row.needsReconnect && row.connection.status == "active" && row.connection.shareable != false
    }

    /// What a private connection says in place of sharing it.
    static func privateNote(_ row: Row) -> String? {
        row.connection.shareable == false
            ? String(localized: "Account brought over from the direct Google connection: it stays only with you.") : nil
    }

    /// Removing a connection the server saw change meanwhile: the list is read again and the person tries again.
    static func removeChanged(_ code: String?) -> Bool { code == "composio_connection_changed" }

    static func authLabel(_ entry: Entry) -> String {
        switch entry.authState {
        case "composio_managed": String(localized: "Connects with sign-in")
        case "personal_key": String(localized: "Connects with your key")
        default: String(localized: "Needs setup")
        }
    }
}
