import Foundation

/// The owner's answer on a plan-progress card and what they allowed for a while, with the app's sign-in session.
struct PlanStatusAPI: PlanStatusServer {
    let token: String
    let teamId: String
    let botId: String

    func decide(_ request: PlanStatus.Request, _ answer: PlanStatus.Answer) async throws {
        guard let bot = PlanStatus.segment(botId), let call = PlanStatus.segment(request.toolCallId) else { throw NuphosAPI.Failure.invalidResponse }
        let data = try await AgentChatAPI.send(
            "POST", "agent/conversations/\(bot)/tool-approvals/\(call)", query: [URLQueryItem(name: "teamId", value: teamId)], token: token,
            body: PlanStatus.body(request, answer, resolutionId: UUID().uuidString.lowercased()))
        guard try JSONDecoder().decode(JSONValue.self, from: data)["ok"]?.boolValue == true else { throw NuphosAPI.Failure.invalidResponse }
    }

    func rules() async throws -> [PlanStatus.Rule] {
        do {
            return PlanStatus.rules(try JSONDecoder().decode(JSONValue.self, from: try await VoiceAPI.checked("GET", try path(), token: token)))
        } catch let refused as VoiceAPI.Refused where refused.status == 404 || refused.status == 403 {
            return []
        }
    }

    func revoke(_ id: String) async throws -> Bool {
        guard let id = PlanStatus.segment(id) else { return false }
        let data = try await VoiceAPI.checked("DELETE", "\(try path())/\(id)", token: token)
        return try JSONDecoder().decode(JSONValue.self, from: data)["revoked"]?.boolValue == true
    }

    private func path() throws -> String {
        guard let team = PlanStatus.segment(teamId), let bot = PlanStatus.segment(botId) else { throw NuphosAPI.Failure.invalidResponse }
        return "mexerica-plugins/\(team)/plan-status/\(bot)"
    }
}
