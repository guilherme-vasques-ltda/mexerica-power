import Foundation

enum BergaNoticesAPI {
    static func send(token: String, teamId: String) -> BergaNoticesModel.Send {
        { change in
            do {
                let data = try await AgentChatAPI.send(
                    change == nil ? "GET" : "PUT", "teams/\(teamId)/berga/brief", token: token, body: change, timeout: 20)
                return try JSONDecoder().decode(JSONValue.self, from: data)
            } catch AgentChatAPI.Conflict.other(let code, _, let status) {
                if status == 403 || status == 404 { throw BergaNoticesModel.Missing() }
                if code == "berga_rules_full" { throw BergaNoticesModel.RulesFull() }
                throw NuphosAPI.Failure.invalidResponse
            }
        }
    }
}
