import Foundation

extension AgentChatAPI {
    /// `POST /agent/conversations/:id/decisions/:requestId/explain`: asks the Bot for an open question
    /// in other words. It sends no answer, and a second one while the first is on its way does nothing.
    static func explainDecision(token: String, teamId: String, sessionId: String, requestId: String) async throws {
        _ = try await send("POST", "agent/conversations/\(sessionId)/decisions/\(requestId)/explain",
            query: [URLQueryItem(name: "teamId", value: teamId)], token: token, body: JSONValue.object([:]))
    }
}
