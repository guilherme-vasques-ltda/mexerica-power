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
        struct Body: Encodable { let toolkit: String }
        let started = try await post("\(connectionsPath(teamId))/start", Body(toolkit: toolkit))
        guard let state = started?["state"]?.stringValue, !state.isEmpty,
              let url = started?["authorizeUrl"]?.stringValue.flatMap(URL.init(string:)),
              MexericaChatConnect.isConnectLink(url) else { throw NuphosAPI.Failure.invalidResponse }
        return (state, url)
    }

    /// Finishes the sign-in the sheet returned from; `asNew` keeps another account as a new connection.
    func complete(teamId: String, state: String, code: String, asNew: Bool = false) async throws -> MexericaChatConnect.Connection {
        struct Body: Encodable { let state: String; let code: String }
        struct AsNew: Encodable { let state: String; let code: String; let asNew = true }
        let path = "\(connectionsPath(teamId))/complete"
        let view = asNew ? try await post(path, AsNew(state: state, code: code)) : try await post(path, Body(state: state, code: code))
        guard let connection = MexericaChatConnect.parseConnection(view) else { throw NuphosAPI.Failure.invalidResponse }
        return connection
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

    func writePolicy(teamId: String, botId: String, connection: String, effects: [String], revision: Int) async throws {
        struct Body: Encodable { let mode = "selected"; let effects: [String]; let revision: Int }
        _ = try await post("\(policyPath(teamId, botId))/\(connection)", Body(effects: effects, revision: revision), method: "PUT")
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

    /// `POST /teams/:id/mcp-servers`, the one call a header value is sent in; the server stores it encrypted.
    func addMcpServer(teamId: String, _ input: MexericaChatConnect.McpServerInput) async throws -> MexericaChatConnect.McpServer {
        guard let server = MexericaChatConnect.parseMcpServer(try await post("teams/\(teamId)/mcp-servers", input)?["mcpServer"])
        else { throw NuphosAPI.Failure.invalidResponse }
        return server
    }
}
