import Foundation

enum RewindAPI {
    /// `POST /agent/conversations/:id/rewind` and `…/rewind/undo`.
    static func send(_ change: RewindChange, token: String, teamId: String, sessionId: String) async throws {
        let request = change.request
        do {
            _ = try await AgentChatAPI.send("POST", "agent/conversations/\(sessionId)/\(request.path)", token: token,
                                            body: JSONValue.object([request.field: .string(request.id), "teamId": .string(teamId)]))
        } catch AgentChatAPI.Conflict.conversationBusy {
            throw RewindRefused(code: "conversation_busy")
        } catch AgentChatAPI.Conflict.other(let code, _, _) {
            throw RewindRefused(code: code)
        }
    }
}

extension Rewinder {
    @discardableResult
    func follow(_ detail: AgentConversationDetail) -> Bool {
        follow(canRewind: detail.canRewind, readOnly: detail.readOnly, rewinds: detail.rewinds)
    }
}
