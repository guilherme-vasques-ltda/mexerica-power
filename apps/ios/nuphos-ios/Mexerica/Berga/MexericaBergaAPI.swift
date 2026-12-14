import Foundation

/// `/teams/:teamId/berga`, the routes Desktop uses, over the app's own transport (MEP-657).
struct MexericaBergaAPI: BergaSource {
    let token: String
    let teamId: String

    private func path(_ route: String) -> String { "teams/\(teamId)/berga/\(route)" }

    private func send(_ method: String, _ route: String, _ body: JSONValue? = nil) async throws -> Data {
        do {
            return try await AgentChatAPI.send(method, path(route), token: token, body: body, timeout: 20)
        } catch AgentChatAPI.Conflict.other(_, _, let status) where status == 403 || status == 404 {
            throw BergaSourceError.unavailable
        }
    }

    /// Any failure, a 404 from an older server included, hides Berga.
    func supported() async -> Bool {
        BergaContract.supported(try? await send("GET", "capabilities"))
    }

    func waiting() async throws -> BergaWaiting {
        try BergaContract.waiting(await send("GET", "tower"))
    }

    func openChat(locale: String) async throws -> String {
        let data: Data
        do {
            data = try await send("POST", "chat", .object(["locale": .string(String(locale.prefix(35)))]))
        } catch AgentChatAPI.Conflict.other(_, _, let status) where status == 409 {
            throw BergaSourceError.needsComputer
        }
        guard let sessionId = BergaContract.sessionId(data) else { throw NuphosAPI.Failure.invalidResponse }
        return sessionId
    }

    func answer(_ proposalId: String, accept: Bool) async throws {
        guard BergaContract.validId(proposalId) else { throw NuphosAPI.Failure.invalidResponse }
        _ = try await send("POST", "proposals/\(proposalId)/answer", .object(["accept": .bool(accept)]))
    }
}

extension MexericaBergaStore {
    /// Reads Berga for the team every 30 seconds, as Desktop's tower, while the Bots list is on screen.
    func poll(token: String, teamId: String?) async {
        use(teamId.map { MexericaBergaAPI(token: token, teamId: $0) }, scope: "\(teamId ?? "")\u{0}\(token)")
        while !Task.isCancelled {
            await refresh()
            try? await Task.sleep(for: .seconds(30))
        }
    }
}
