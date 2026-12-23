import Foundation

/// The owner's answer on a plan-progress card and what they allowed for a while, with the app's sign-in session.
struct PlanStatusAPI: PlanStatusServer {
    let token: String
    let teamId: String
    let botId: String

    func decide(_ request: PlanStatus.Request, _ answer: PlanStatus.Answer) async throws {
        guard let bot = PlanStatus.segment(botId), let call = PlanStatus.segment(request.toolCallId) else { throw NuphosAPI.Failure.invalidResponse }
        let reply = try await send("POST", "agent/conversations/\(bot)/tool-approvals/\(call)", query: [URLQueryItem(name: "teamId", value: teamId)],
                                   body: PlanStatus.body(request, answer, resolutionId: UUID().uuidString.lowercased()))
        guard reply["ok"]?.boolValue == true else { throw NuphosAPI.Failure.invalidResponse }
    }

    func rules() async throws -> [PlanStatus.Rule] {
        PlanStatus.rules(try await send("GET", try path()))
    }

    func revoke(_ id: String) async throws -> Bool {
        guard let id = PlanStatus.segment(id) else { return false }
        return try await send("DELETE", "\(try path())/\(id)")["revoked"]?.boolValue == true
    }

    private func send(_ method: String, _ path: String, query: [URLQueryItem] = [], body: [String: String]? = nil) async throws -> JSONValue {
        try JSONDecoder().decode(JSONValue.self, from: try await AgentChatAPI.send(method, path, query: query, token: token, body: body))
    }

    private func path() throws -> String {
        guard let team = PlanStatus.segment(teamId), let bot = PlanStatus.segment(botId) else { throw NuphosAPI.Failure.invalidResponse }
        return "mexerica-plugins/\(team)/plan-status/\(bot)"
    }
}
