import Foundation

/// The team's `official-mcp` routes (MEP-1032). The app sends the sign-in's proof and our one-time code; no
/// provider token ever reaches it.
struct MexericaOfficialMcpAPI: MexericaOfficialMcpServer {
    let token: String

    private func base(_ teamId: String) -> String { "teams/\(teamId)/official-mcp" }

    private func call<B: Encodable>(_ method: String, _ path: String, _ body: B?) async throws -> JSONValue? {
        do {
            let data = try await AgentChatAPI.send(method, path, token: token, body: body)
            return try? JSONDecoder().decode(JSONValue.self, from: data)
        } catch AgentChatAPI.Conflict.other(let code, _, let status) {
            throw MexericaOfficialMcp.Failure(code: code, status: status)
        }
    }

    func list(teamId: String) async throws -> [MexericaOfficialMcp.Provider]? {
        do {
            return MexericaOfficialMcp.parseList(try await call("GET", base(teamId), Optional<Int>.none))
        } catch let failure as MexericaOfficialMcp.Failure where failure.status == 404 {
            return nil
        }
    }

    func start(teamId: String, provider: String, initiator: String, acceptBroad: Bool) async throws -> URL {
        struct Body: Encodable { let initiator: String; let acceptBroad: Bool? }
        let started = try await call("POST", "\(base(teamId))/\(provider)/start", Body(initiator: initiator, acceptBroad: acceptBroad ? true : nil))
        guard let url = started?["authorizeUrl"]?.stringValue.flatMap({ URL(string: $0) }), MexericaOfficialMcp.isAuthorizeLink(provider, url)
        else { throw NuphosAPI.Failure.invalidResponse }
        return url
    }

    func complete(teamId: String, provider: String, state: String, code: String, initiator: String) async throws {
        struct Body: Encodable { let state: String; let code: String; let initiator: String }
        let view = try await call("POST", "\(base(teamId))/\(provider)/complete", Body(state: state, code: code, initiator: initiator))
        guard MexericaOfficialMcp.parseConnection(view) != nil else { throw NuphosAPI.Failure.invalidResponse }
    }

    func disconnect(teamId: String, provider: String) async throws -> Bool {
        guard let revoked = try await call("DELETE", "\(base(teamId))/\(provider)", Optional<Int>.none)?["revoked"]?.boolValue
        else { throw NuphosAPI.Failure.invalidResponse }
        return revoked
    }
}
