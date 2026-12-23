import Foundation

/// `/teams/:teamId/berga`, the same routes Desktop uses, over the app's own transport.
@MainActor final class ActAloneAPI: ActAloneSource {
    private let token: String
    private let teamId: String

    init(token: String, teamId: String) {
        self.token = token
        self.teamId = teamId
    }

    private func send(_ method: String, _ route: String, _ body: JSONValue? = nil, query: [URLQueryItem] = []) async throws -> Data {
        try await AgentChatAPI.send(method, "teams/\(teamId)/berga/\(route)", query: query, token: token, body: body, timeout: 20)
    }

    func offered() async throws -> Bool { ActAloneContract.offered(try await send("GET", "capabilities")) }

    func settings() async throws -> AloneSettings { try ActAloneContract.settings(await send("GET", "alone")) }

    func turnOff(_ off: Bool) async throws -> AloneSettings {
        try ActAloneContract.settings(await send("PUT", "alone", .object(["off": .bool(off)])))
    }

    func askFirst(_ kind: AloneKind, _ ask: Bool) async throws -> AloneSettings {
        try ActAloneContract.settings(await send("PUT", "alone", .object(["kind": .string(kind.rawValue), "ask": .bool(ask)])))
    }

    func state(_ id: String) async throws -> ActionState {
        do {
            return try ActAloneContract.undone(await send("GET", action(id))) ? .undone : .done
        } catch AgentChatAPI.Conflict.other(_, _, let status) where status == 404 {
            return .gone
        }
    }

    func undo(_ id: String) async throws -> ActionState {
        do {
            _ = try await send("POST", "\(action(id))/undo", .object([:]))
            return .undone
        } catch AgentChatAPI.Conflict.other(_, _, let status) where status == 404 || status == 409 {
            return status == 404 ? .gone : .changed
        }
    }

    func changes(since: Date, cursor: String?) async throws -> AlonePage {
        var query = [URLQueryItem(name: "since", value: ActAloneContract.stamp(since)), URLQueryItem(name: "kind", value: ActAloneContract.change)]
        if let cursor { query.append(URLQueryItem(name: "cursor", value: cursor)) }
        return try ActAloneContract.page(await send("GET", "history", query: query))
    }

    private func action(_ id: String) throws -> String {
        guard ActAloneContract.validId(id) else { throw ActAloneContract.Invalid() }
        return "actions/\(id)"
    }
}

extension UndoModel {
    private static var kept: [[String]: UndoModel] = [:]

    /// The same action keeps one state while the app runs, whichever list shows it; per account and team.
    static func shared(token: String, teamId: String, id: String, kind: AloneKind) -> UndoModel {
        let key = [token, teamId, id]
        if let model = kept[key] { return model }
        if kept.count >= 200 { kept.removeAll() }
        let model = UndoModel(id: id, kind: kind, source: ActAloneAPI(token: token, teamId: teamId))
        kept[key] = model
        return model
    }
}
