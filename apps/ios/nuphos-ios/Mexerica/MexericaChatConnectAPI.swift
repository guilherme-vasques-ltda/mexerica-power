import Foundation

/// The server calls the Mexerica Plugins card makes (MEP-159), the same routes Desktop uses.
struct MexericaChatConnectAPI: MexericaChatConnect.Server {
    let token: String

    /// The server's error code for a refused call; nil for anything else.
    static func code(_ error: Error) -> String? {
        if case AgentChatAPI.Conflict.other(let code, _, _) = error { return code }
        return nil
    }

    private func get(_ path: String, query: [URLQueryItem] = []) async throws -> JSONValue {
        let data = try await AgentChatAPI.send("GET", path, query: query, token: token, body: Optional<Int>.none)
        return try JSONDecoder().decode(JSONValue.self, from: data)
    }

    private func post<B: Encodable>(_ path: String, _ body: B, method: String = "POST") async throws -> JSONValue? {
        let data = try await AgentChatAPI.send(method, path, token: token, body: body)
        return try? JSONDecoder().decode(JSONValue.self, from: data)
    }

    /// A POST whose body is a secret: sent through `MexericaNoRedirect`, so a redirect fails instead of
    /// carrying the body to another address. The same headers and errors as `AgentChatAPI.send`.
    private func postSecret<B: Encodable>(_ path: String, _ body: B) async throws -> JSONValue? {
        let data = try await StepUp.retrying(token: token) {
            let request = MexericaNoRedirect.request(
                "POST", NuphosAPI.baseURL(for: token).appending(path: path), token: token,
                headers: ["x-atlas-client": AgentChatAPI.clientVersion, "x-nuphos-ai-consent-version": AccountAPI.aiConsentVersion],
                body: try AgentChatAPI.encoder.encode(body))
            let (data, http) = try await MexericaNoRedirect.data(for: request)
            switch http.statusCode {
            case 200..<300: return data
            case 401: throw NuphosAPI.Failure.unauthorized
            case 403 where NuphosAPI.needsStepUp(data): throw NuphosAPI.Failure.reauthRequired
            default: throw AgentChatAPI.conflict(status: http.statusCode, body: String(data: data, encoding: .utf8))
            }
        }
        return try? JSONDecoder().decode(JSONValue.self, from: data)
    }

    private func connectionsPath(_ teamId: String) -> String { "teams/\(teamId)/composio-connections" }
    private func policyPath(_ teamId: String, _ botId: String) -> String { "connection-policies/\(teamId)/bots/\(botId)/connections" }

    /// `GET /composio-catalog/capabilities`: an older server (404) or any failure turns nothing on.
    func capabilities() async -> MexericaChatConnect.Capabilities {
        MexericaChatConnect.parseCapabilities(try? await get("composio-catalog/capabilities"))
    }

    func service(_ slug: String) async -> MexericaChatConnect.Service? {
        let page = try? await get("composio-catalog/services", query: [URLQueryItem(name: "q", value: slug)])
        return MexericaChatConnect.parseServices(page).first { $0.slug == slug }
    }

    func connections(teamId: String) async throws -> [MexericaChatConnect.Connection] {
        MexericaChatConnect.parseConnections(try await get(connectionsPath(teamId))) ?? []
    }

    /// Starts a sign-in; only the provider's https page comes back to open.
    func start(teamId: String, toolkit: String) async throws -> (state: String, url: URL) {
        try await start(teamId: teamId, toolkit: toolkit, route: "start", reconnect: nil)
    }

    /// Finishes the sign-in the sheet returned from; `asNew` keeps another account as a new connection.
    func complete(teamId: String, state: String, code: String, asNew: Bool = false) async throws -> MexericaChatConnect.Connection {
        try await complete(at: "\(connectionsPath(teamId))/complete", state: state, code: code, asNew: asNew)
    }

    private func complete(at path: String, state: String, code: String, asNew: Bool) async throws -> MexericaChatConnect.Connection {
        struct Body: Encodable { let state: String; let code: String }
        struct AsNew: Encodable { let state: String; let code: String; let asNew = true }
        let view = asNew ? try await postSecret(path, AsNew(state: state, code: code))
            : try await postSecret(path, Body(state: state, code: code))
        guard let connection = MexericaChatConnect.parseConnection(view) else { throw NuphosAPI.Failure.invalidResponse }
        return connection
    }

    /// The state and the page a started sign-in answered with; any other link is refused.
    private static func signIn(_ started: JSONValue?) throws -> (state: String, url: URL) {
        guard let state = started?["state"]?.stringValue, !state.isEmpty,
              let url = started?["authorizeUrl"]?.stringValue.flatMap(URL.init(string:)),
              MexericaChatConnect.isConnectLink(url) else { throw NuphosAPI.Failure.invalidResponse }
        return (state, url)
    }

    func policies(teamId: String, botId: String) async throws -> [MexericaChatConnect.PolicyEntry]? {
        do {
            return MexericaChatConnect.parsePolicies(try await get(policyPath(teamId, botId)))
        } catch AgentChatAPI.Conflict.other(_, _, let status) where status == 404 {
            return nil
        }
    }

    func names(service: String) async throws -> [MexericaChatConnect.NamedConnection]? {
        do {
            return MexericaChatConnect.parseNames(try await get("personal-credentials/connection-names/\(service)"))
        } catch AgentChatAPI.Conflict.other(_, _, let status) where status == 404 || status == 403 {
            return nil
        }
    }

    func rename(service: String, id: String, name: String, revision: Int) async throws {
        struct Body: Encodable { let id: String; let name: String; let revision: Int }
        _ = try await post("personal-credentials/connection-names/\(service)", Body(id: id, name: name, revision: revision), method: "PATCH")
    }

    func writePolicy(teamId: String, botId: String, connection: String, _ write: MexericaChatConnect.PolicyWrite) async throws {
        _ = try await post("\(policyPath(teamId, botId))/\(connection)", write, method: "PUT")
    }

    func answer(teamId: String, _ answer: MexericaChatConnect.Answer) async throws -> MexericaChatConnect.Answered {
        guard let answered = MexericaChatConnect.parseAnswered(try await post("connection-policies/\(teamId)/chat-answer", answer))
        else { throw NuphosAPI.Failure.invalidResponse }
        return answered
    }

    /// `GET /teams/:id/mcp-servers` (administrators only): header names, never their values.
    func mcpServers(teamId: String) async throws -> [MexericaChatConnect.McpServer] {
        guard let servers = MexericaChatConnect.parseMcpServers(try await get("teams/\(teamId)/mcp-servers"))
        else { throw NuphosAPI.Failure.invalidResponse }
        return servers
    }

    /// `POST /teams/:id/mcp-servers`, the one call a header value is sent in, never across a redirect; the
    /// server stores it encrypted.
    func addMcpServer(teamId: String, _ input: MexericaChatConnect.McpServerInput) async throws -> MexericaChatConnect.McpServer {
        guard let server = MexericaChatConnect.parseMcpServer(try await postSecret("teams/\(teamId)/mcp-servers", input)?["mcpServer"])
        else { throw NuphosAPI.Failure.invalidResponse }
        return server
    }
}

/// The calls the Connectors page's catalog makes (MEP-79), the same routes Desktop uses. A server without
/// them answers with one of the codes below, or 404, and the page stays out of the way.
extension MexericaChatConnectAPI: MexericaCatalog.Server {
    private static let unavailableCodes: Set = [
        "composio_catalog_disabled", "composio_connections_disabled", "route_not_found", "not_found", "session_required",
    ]

    private static func unavailable(_ error: Error) -> Bool {
        guard case AgentChatAPI.Conflict.other(let code, _, let status) = error else { return false }
        return status == 404 || code.map(unavailableCodes.contains) == true
    }

    /// Marks the cursor of a page read from the catalog the server keeps.
    private static let kept = "kept:"

    private func keptServices(query: [URLQueryItem]) async throws -> MexericaCatalog.Page {
        var page = MexericaCatalog.parsePage(try await get("composio-catalog/pages", query: query))
        page.nextCursor = page.nextCursor.map { Self.kept + $0 }
        return page
    }

    /// The catalog the server keeps comes first: its logos load from our own server and say on which theme
    /// they need a background. A server without it answers from its provider.
    func services(query: String, cursor: String?) async throws -> MexericaCatalog.Page? {
        var items: [URLQueryItem] = []
        if !query.isEmpty { items.append(URLQueryItem(name: "q", value: query)) }
        if let cursor, cursor.hasPrefix(Self.kept) {
            return try await keptServices(query: items + [URLQueryItem(name: "cursor", value: String(cursor.dropFirst(Self.kept.count)))])
        }
        if cursor == nil, let page = try? await keptServices(query: items) { return page }
        if let cursor { items.append(URLQueryItem(name: "cursor", value: cursor)) }
        do {
            return MexericaCatalog.parsePage(try await get("composio-catalog/services", query: items))
        } catch where Self.unavailable(error) {
            return nil
        }
    }

    func catalogConnections(teamId: String) async throws -> [MexericaChatConnect.Connection]? {
        do {
            return MexericaChatConnect.parseConnections(try await get(connectionsPath(teamId)))
        } catch where Self.unavailable(error) {
            return nil
        }
    }

    func start(teamId: String, toolkit: String, route: String, reconnect: String?) async throws -> (state: String, url: URL) {
        struct Body: Encodable { let toolkit: String; let reconnect: String? }
        guard ["start", "start-personal-key"].contains(route) else { throw NuphosAPI.Failure.invalidResponse }
        return try Self.signIn(try await post("\(connectionsPath(teamId))/\(route)", Body(toolkit: toolkit, reconnect: reconnect)))
    }

    func remove(teamId: String, id: String) async throws {
        guard let id = id.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) else { throw NuphosAPI.Failure.invalidResponse }
        try await AgentChatAPI.send("DELETE", "\(connectionsPath(teamId))/\(id)", token: token, body: Optional<Int>.none)
    }

    /// An empty name is sent as `null`, which brings back the automatic name.
    func setName(service: String, id: String, name: String?, revision: Int) async throws {
        _ = try await post("personal-credentials/connection-names/\(service)", NameBody(id: id, name: name, revision: revision), method: "PATCH")
    }

    func errorCode(_ error: Error) -> String? { Self.code(error) }
}

/// A rename; an empty name is sent as `null`, which brings back the automatic name.
private struct NameBody: Encodable {
    let id: String
    let name: String?
    let revision: Int

    private enum Keys: String, CodingKey { case id, name, revision }

    func encode(to encoder: Encoder) throws {
        var body = encoder.container(keyedBy: Keys.self)
        try body.encode(id, forKey: .id)
        if let name { try body.encode(name, forKey: .name) } else { try body.encodeNil(forKey: .name) }
        try body.encode(revision, forKey: .revision)
    }
}

/// Team connections and share requests (MEP-96), the same routes Desktop uses. A server without them answers
/// with one of the catalog's codes, 404, or one of its own below, and the screens stay out of the way.
extension MexericaChatConnectAPI: MexericaTeam.Server {
    private static func teamUnavailable(_ error: Error) -> Bool {
        if unavailable(error) { return true }
        guard case AgentChatAPI.Conflict.other(let code, _, _) = error else { return false }
        return code == "composio_team_connections_disabled" || code == "composio_share_requests_disabled"
    }

    private func teamPath(_ teamId: String) -> String { "\(connectionsPath(teamId))/team" }

    /// The server's ids are plain words; anything else is refused before it reaches a path.
    private func segment(_ id: String) throws -> String {
        guard !id.isEmpty, id.count <= 64, id.allSatisfy({ $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "-" || $0 == "_") })
        else { throw NuphosAPI.Failure.invalidResponse }
        return id
    }

    func teamConnections(teamId: String) async throws -> [MexericaTeam.Connection]? {
        do {
            return MexericaTeam.parseConnections(try await get(teamPath(teamId)))
        } catch where Self.teamUnavailable(error) {
            return nil
        }
    }

    /// `reconnect` goes only to a server that announced it reconnects the same team connection.
    func startTeam(teamId: String, toolkit: String, reconnect: String?) async throws -> (state: String, url: URL) {
        struct Body: Encodable { let toolkit: String; let reconnect: String? }
        return try Self.signIn(try await post("\(teamPath(teamId))/start", Body(toolkit: toolkit, reconnect: reconnect)))
    }

    func completeTeam(teamId: String, state: String, code: String, asNew: Bool) async throws -> MexericaChatConnect.Connection {
        try await complete(at: "\(teamPath(teamId))/complete", state: state, code: code, asNew: asNew)
    }

    func setMembers(teamId: String, id: String, members: [String], revision: Int) async throws {
        struct Body: Encodable { let memberAllowList: [String]; let listRevision: Int }
        _ = try await post("\(teamPath(teamId))/\(try segment(id))/members", Body(memberAllowList: members, listRevision: revision), method: "PATCH")
    }

    func removeTeam(teamId: String, id: String) async throws {
        try await AgentChatAPI.send("DELETE", "\(teamPath(teamId))/\(try segment(id))", token: token, body: Optional<Int>.none)
    }

    func teamNames(teamId: String, service: String) async throws -> [MexericaChatConnect.NamedConnection]? {
        do {
            return MexericaChatConnect.parseNames(try await get("teams/\(teamId)/connection-names/\(service)"))
        } catch AgentChatAPI.Conflict.other(_, _, let status) where status == 404 || status == 403 {
            return nil
        }
    }

    func setTeamName(teamId: String, service: String, id: String, name: String?, revision: Int) async throws {
        _ = try await post("teams/\(teamId)/connection-names/\(service)", NameBody(id: id, name: name, revision: revision), method: "PATCH")
    }

    func shareRequests(teamId: String) async throws -> [MexericaTeam.ShareRequest]? {
        do {
            return MexericaTeam.parseShareRequests(try await get("\(teamPath(teamId))/requests"))
        } catch where Self.teamUnavailable(error) {
            return nil
        }
    }

    func teamPeople(teamId: String) async throws -> [MexericaTeam.Person] {
        try await NuphosAPI.teamMembers(token: token, teamId: teamId, includeRemoved: false)
            .filter { !$0.isRemoved }
            .map { MexericaTeam.Person(id: $0.id, name: $0.displayName) }
    }

    func requestShare(teamId: String, id: String) async throws {
        struct Body: Encodable { let id: String }
        _ = try await post("\(teamPath(teamId))/requests", Body(id: id))
    }

    func approveShare(teamId: String, connectionId: String, revision: Int, name: String?) async throws {
        struct Body: Encodable { let revision: Int; let name: String? }
        _ = try await post("\(teamPath(teamId))/requests/\(try segment(connectionId))/approve", Body(revision: revision, name: name))
    }

    /// An administrator refuses a request, or its owner withdraws it.
    func declineShare(teamId: String, connectionId: String) async throws {
        try await AgentChatAPI.send("DELETE", "\(teamPath(teamId))/requests/\(try segment(connectionId))", token: token, body: Optional<Int>.none)
    }

    /// Back to its owner's private connections.
    func unshare(teamId: String, connectionId: String) async throws {
        try await AgentChatAPI.send("POST", "\(teamPath(teamId))/requests/\(try segment(connectionId))/unshare", token: token, body: Optional<Int>.none)
    }
}
