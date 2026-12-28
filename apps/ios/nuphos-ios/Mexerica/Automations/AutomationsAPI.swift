import Foundation

/// The routes the Automations page uses: the same ones as a conversation's own list.
enum AutomationsAPI {
    private struct Made: Decodable { let id: String }

    static func list(token: String, teamId: String) async throws -> [MexericaAutomation] {
        try MexericaAutomation.list(await send("GET", "agent/triggers", token: token, teamId: teamId))
    }

    /// The new automation's id. The same `key` sent again, as after a lost answer, finds the one already made.
    static func create(_ draft: AutomationDraft, key: String, token: String, teamId: String) async throws -> String {
        try JSONDecoder().decode(Made.self, from: await send("POST", "agent/triggers", token: token, teamId: teamId,
                                                             body: draft.creation(teamId: teamId, key: key))).id
    }

    static func update(_ id: String, _ changes: [String: Any], token: String, teamId: String) async throws {
        _ = try await send("PATCH", "agent/triggers/\(id)", token: token, teamId: teamId, body: changes)
    }

    static func delete(_ id: String, token: String, teamId: String) async throws {
        _ = try await send("DELETE", "agent/triggers/\(id)", token: token, teamId: teamId)
    }

    /// The same `press` runs it once however many times it arrives.
    static func run(_ id: String, press: String, token: String, teamId: String) async throws {
        _ = try await send("POST", "agent/triggers/\(id)/test-fire", token: token, teamId: teamId, body: ["requestId": press])
    }

    static func isOffline(_ error: Error) -> Bool {
        guard let code = (error as? URLError)?.code else { return false }
        return [.notConnectedToInternet, .networkConnectionLost, .cannotFindHost, .cannotConnectToHost, .timedOut, .dataNotAllowed].contains(code)
    }

    private static func send(_ method: String, _ path: String, token: String, teamId: String, body: [String: Any]? = nil) async throws -> Data {
        let json = try body.map { try JSONDecoder().decode(JSONValue.self, from: JSONSerialization.data(withJSONObject: $0)) }
        return try await AgentChatAPI.send(method, path, query: [URLQueryItem(name: "teamId", value: teamId)], token: token, body: json)
    }
}
