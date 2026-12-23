import Foundation

/// A waiting action in plain words, and whether it can be asked for again (MEP-1830). It never decides
/// the action: the card stays open with the same choices, whatever it says.
struct ApprovalExplanation: Decodable, Equatable, Sendable {
    var text: String
    var more: Bool
}

/// No connected AI can write it, so asking again does not help.
struct NoExplainModel: Error {}

extension AgentChatAPI {
    /// `POST /agent/conversations/:id/tool-approvals/:waitId/explain`. It approves and denies nothing.
    static func explainApproval(token: String, teamId: String, sessionId: String, approvalId: String) async throws -> ApprovalExplanation {
        let waitId = approvalId.hasPrefix("openab:") ? String(approvalId.dropFirst(7)) : approvalId
        do {
            // An AI writes it: the server gives it a minute.
            let data = try await send("POST", "agent/conversations/\(sessionId)/tool-approvals/\(waitId)/explain",
                query: [URLQueryItem(name: "teamId", value: teamId),
                        URLQueryItem(name: "locale", value: Bundle.main.preferredLocalizations.first ?? "en")],
                token: token, body: JSONValue.object([:]), timeout: 75)
            return try JSONDecoder().decode(ApprovalExplanation.self, from: data)
        } catch Conflict.other(let code, _, _) where code == "approval_explain_no_model" {
            throw NoExplainModel()
        }
    }
}
