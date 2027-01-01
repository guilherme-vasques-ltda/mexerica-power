import Foundation

struct ChatApprovalAPI: ChatApprovalServer {
    let token: String
    let teamId: String

    /// Without probing the computer: what is waiting is what the server last recorded.
    func detail(_ agent: String) async throws -> JSONValue {
        try await send("GET", try path(agent), query: [URLQueryItem(name: "tail", value: "1"), URLQueryItem(name: "runtimeState", value: "omit")])
    }

    func call(_ agent: String, waitId: String) async throws -> JSONValue {
        guard let wait = PlanStatus.segment(waitId),
              let call = try await send("GET", "\(try path(agent))/tool-approvals/\(wait)")["call"]
        else { throw NuphosAPI.Failure.invalidResponse }
        return call
    }

    func decide(_ agent: String, _ approval: ChatApproval, _ answer: PlanStatus.Answer, resolutionId: String) async throws {
        guard let call = PlanStatus.segment(approval.toolCallId) else { throw NuphosAPI.Failure.invalidResponse }
        let reply = try await send("POST", "\(try path(agent))/tool-approvals/\(call)",
                                   body: PlanStatus.body(waitId: approval.waitId, answer, resolutionId: resolutionId))
        guard reply["ok"]?.boolValue == true else { throw NuphosAPI.Failure.invalidResponse }
    }

    private func path(_ agent: String) throws -> String {
        guard let agent = PlanStatus.segment(agent) else { throw NuphosAPI.Failure.invalidResponse }
        return "agent/conversations/\(agent)"
    }

    private func send(_ method: String, _ path: String, query: [URLQueryItem] = [], body: [String: String]? = nil) async throws -> JSONValue {
        try JSONDecoder().decode(JSONValue.self, from: try await AgentChatAPI.send(
            method, path, query: [URLQueryItem(name: "teamId", value: teamId)] + query, token: token, body: body))
    }
}
