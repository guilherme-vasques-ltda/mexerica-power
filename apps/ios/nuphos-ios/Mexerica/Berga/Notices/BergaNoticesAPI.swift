import Foundation

enum BergaNoticesAPI {
    static func send(token: String, teamId: String) -> BergaNoticesModel.Send {
        { change in
            // The server writes the notices, so each request says the app's language and how it shows times.
            let clock = ClockPreference.shared
            let view = [
                URLQueryItem(name: "lang", value: NuphosAPI.requestLanguageTag),
                URLQueryItem(name: "clock", value: clock.selection.requestValue(systemCycle: clock.systemCycle)),
            ]
            do {
                let data = try await AgentChatAPI.send(
                    change == nil ? "GET" : "PUT", "teams/\(teamId)/berga/brief", query: view, token: token, body: change,
                    timeout: 20)
                return try JSONDecoder().decode(JSONValue.self, from: data)
            } catch AgentChatAPI.Conflict.other(let code, _, let status) {
                if status == 403 || status == 404 { throw BergaNoticesModel.Missing() }
                if code == "berga_rules_full" { throw BergaNoticesModel.RulesFull() }
                throw NuphosAPI.Failure.invalidResponse
            }
        }
    }
}
