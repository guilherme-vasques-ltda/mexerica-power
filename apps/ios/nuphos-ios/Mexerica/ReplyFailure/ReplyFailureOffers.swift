import Foundation

/// Which servers send a Bot's failed reply (`MexericaReplyFailure`), so a chat opened after Home or after
/// another chat reads its messages first. Only a yes is kept, per server and for five minutes: the next
/// chat asks again after a no, and a read that failed is not an answer.
final class ReplyFailureOffers {
    static let shared = ReplyFailureOffers()
    static let lifetime: TimeInterval = 5 * 60

    private var offeredAt: [String: Date] = [:]
    /// The question on its way, per sign-in: chats opened together share it, and none of them can cancel it.
    private var asking: [String: Task<Bool, Error>] = [:]

    /// Whether the server of this sign-in sends failed replies; throws when it did not answer.
    func offered(token: String, now: Date = .now) async throws -> Bool {
        let server = Self.server(token)
        if let at = offeredAt[server], now.timeIntervalSince(at) < Self.lifetime { return true }
        if let task = asking[token] { return try await task.value }
        let task = Task<Bool, Error> {
            defer { self.asking[token] = nil }
            let answer = MexericaReplyFailure.isOffered(try await NuphosAPI.botCapabilities(token: token))
            self.keep(answer, server: server)
            return answer
        }
        asking[token] = task
        return try await task.value
    }

    /// What the server just answered to someone else's question, such as Home's.
    func learn(_ capabilities: Data, token: String) {
        keep(MexericaReplyFailure.isOffered(capabilities), server: Self.server(token))
    }

    private func keep(_ offered: Bool, server: String) {
        offeredAt[server] = offered ? Date.now : nil
    }

    private static func server(_ token: String) -> String {
        NuphosAPI.baseURL(for: token).absoluteString
    }
}
