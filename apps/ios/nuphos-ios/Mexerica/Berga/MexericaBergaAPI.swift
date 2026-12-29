import Foundation

/// `/teams/:teamId/berga`, the routes Desktop uses, over the app's own transport (MEP-657).
@MainActor final class MexericaBergaAPI: BergaSource {
    let token: String
    let teamId: String
    private var allowPause = false

    init(token: String, teamId: String) {
        self.token = token
        self.teamId = teamId
    }

    private func path(_ route: String) -> String { "teams/\(teamId)/berga/\(route)" }

    private func send(_ method: String, _ route: String, _ body: JSONValue? = nil, query: [URLQueryItem] = []) async throws -> Data {
        do {
            return try await AgentChatAPI.send(method, path(route), query: query, token: token, body: body, timeout: 20)
        } catch AgentChatAPI.Conflict.other(_, _, let status) where status == 403 || status == 404 {
            throw BergaSourceError.unavailable
        }
    }

    func supported() async -> Bool {
        (try? await checkSupport()) ?? false
    }

    func checkSupport() async throws -> Bool {
        let data = try await send("GET", "capabilities")
        allowPause = BergaContract.supportsPause(data)
        return BergaContract.supported(data)
    }

    func waiting(cursor: String? = nil) async throws -> BergaWaiting {
        let query = cursor.map { [URLQueryItem(name: "cursor", value: $0)] } ?? []
        return try BergaContract.waiting(await send("GET", "tower", query: query), allowPause: allowPause)
    }

    func change(_ request: BergaRequest, action: BergaAction) async throws -> Bool {
        guard allowPause, BergaContract.validId(request.id), request.allows(action) else { throw BergaContract.Invalid() }
        let body: JSONValue = action == .stop ? .object([:]) : .object(["expectedRevision": .number(Double(request.revision))])
        let data = try await send("POST", "requests/\(request.id)/\(action.rawValue)", body)
        guard let result = try JSONSerialization.jsonObject(with: data) as? [String: Any],
              result["id"] as? String == request.id,
              let state = result[action == .stop ? "status" : "state"] as? String else { throw BergaContract.Invalid() }
        return state != "no_slot"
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
    /// Turns to the team at once, so nothing of the one before can still be answered.
    func follow(token: String, teamId: String?) {
        use(teamId.map { MexericaBergaAPI(token: token, teamId: $0) }, scope: "\(teamId ?? "")\u{0}\(token)")
    }

    /// Home restarts the poll on team changes, foregrounding and the start or end of a reply.
    func poll(token: String, teamId: String?, responding: Bool = false) async {
        follow(token: token, teamId: teamId)
        guard teamId != nil else { return }
        while !Task.isCancelled {
            await refresh()
            try? await Task.sleep(for: .seconds(refreshSeconds(responding: responding)))
        }
    }
}
