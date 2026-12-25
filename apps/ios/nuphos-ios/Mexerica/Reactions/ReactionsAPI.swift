import Foundation
import Observation

extension AgentChatAPI {
    /// `GET /agent/mexerica-reactions/capabilities`: everything off unless the server says otherwise.
    static func mexericaReactionCapabilities(token: String, teamId: String) async -> MexericaReactionCapabilities? {
        do {
            let data = try await send("GET", "agent/mexerica-reactions/capabilities",
                query: teamId.isEmpty ? [] : [URLQueryItem(name: "teamId", value: teamId)], token: token, body: Optional<Int>.none)
            return MexericaReactionCapabilities.decode(data)
        } catch Conflict.other(_, _, let status) where status == 404 {
            return .off
        } catch {
            return nil
        }
    }

    /// `GET /agent/mexerica-reactions/preference`.
    static func botReactions(token: String) async throws -> Bool {
        MexericaBotReactions.decode(try await send("GET", "agent/mexerica-reactions/preference", token: token, body: Optional<Int>.none))
    }

    /// The person's setting, or nil when the server does not give it (no session, an older server, an error).
    static func botReactionsIfGiven(token: String) async -> Bool? {
        try? await botReactions(token: token)
    }

    /// `PUT /agent/mexerica-reactions/preference`.
    static func setBotReactions(token: String, on: Bool) async throws -> Bool {
        struct Body: Encodable { var botReactions: Bool }
        return MexericaBotReactions.decode(try await send("PUT", "agent/mexerica-reactions/preference", token: token, body: Body(botReactions: on)))
    }
}

/// Whether each server this device signs in to announced reactions.
@Observable
final class MexericaReactions {
    static let shared = MexericaReactions()

    private var announced: [String: MexericaReactionCapabilities] = [:]
    @ObservationIgnored private var readAt: [String: Date] = [:]
    static let lifetime: TimeInterval = 5 * 60

    private static func key(_ token: String?) -> String? {
        token.map { NuphosAPI.baseURL(for: $0).absoluteString }
    }

    func capabilities(for token: String?) -> MexericaReactionCapabilities {
        Self.key(token).flatMap { announced[$0] } ?? .off
    }

    /// Asks the server once in a while; a failed read keeps what was known, or off.
    func refresh(token: String?, teamId: String, now: Date = .now) async {
        guard let token, let key = Self.key(token) else { return }
        if let at = readAt[key], now.timeIntervalSince(at) < Self.lifetime { return }
        // Until this server first answers, a chat opened beside another asks for itself: it reads its messages at
        // the same time, and would show without the react button if the other chat closed or was slower.
        if announced[key] != nil { readAt[key] = now }
        guard let value = await AgentChatAPI.mexericaReactionCapabilities(token: token, teamId: teamId) else {
            readAt[key] = nil
            return
        }
        readAt[key] = now
        if announced[key] != value { announced[key] = value }
    }

    func forget() {
        announced = [:]
        readAt = [:]
    }
}
