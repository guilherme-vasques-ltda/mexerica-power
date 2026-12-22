import Foundation

enum NoticeSilenceAPI {
    private struct Change: Encodable {
        let choice: String
        let timeZone: String
    }

    static func send(token: String?, timeZone: String) -> NoticeSilenceModel.Send {
        { choice in
            guard let token else { throw NoticeSilenceModel.MissingRoute() }
            do {
                let data = try await AgentChatAPI.send(
                    choice == nil ? "GET" : "PUT", NoticeSilence.path, token: token,
                    body: choice.map { Change(choice: $0.rawValue, timeZone: timeZone) })
                return try JSONDecoder().decode(JSONValue.self, from: data)
            } catch AgentChatAPI.Conflict.other(_, _, let status) where status == 404 {
                throw NoticeSilenceModel.MissingRoute()
            }
        }
    }
}
