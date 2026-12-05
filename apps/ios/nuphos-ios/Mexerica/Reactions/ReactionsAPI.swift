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

    /// `PUT` adds the caller's own reaction, `DELETE` takes it away.
    static func setReaction(token: String, teamId: String, sessionId: String, messageId: String, emoji: String, on: Bool) async throws {
        _ = try await send(on ? "PUT" : "DELETE", MessageReactions.path(sessionId: sessionId, messageId: messageId, emoji: emoji),
            query: [URLQueryItem(name: "teamId", value: teamId)], token: token, body: Optional<Int>.none)
    }

    /// `GET /agent/mexerica-reactions/preference`.
    static func botReactions(token: String) async throws -> Bool {
        MessageReactions.botReactions(try await send("GET", "agent/mexerica-reactions/preference", token: token, body: Optional<Int>.none))
    }

    /// `PUT /agent/mexerica-reactions/preference`.
    static func setBotReactions(token: String, on: Bool) async throws -> Bool {
        struct Body: Encodable { var botReactions: Bool }
        return MessageReactions.botReactions(try await send("PUT", "agent/mexerica-reactions/preference", token: token, body: Body(botReactions: on)))
    }
}

/// Reactions on this device: what each server announced, and the changes on their way.
@Observable
final class MexericaReactions {
    static let shared = MexericaReactions()

    private var announced: [String: MexericaReactionCapabilities] = [:]
    @ObservationIgnored private var readAt: [String: Date] = [:]
    static let lifetime: TimeInterval = 5 * 60

    private(set) var pending = PendingReactions()
    /// A short line shown after a reaction could not be saved.
    var notice: String?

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
        readAt[key] = now
        guard let value = await AgentChatAPI.mexericaReactionCapabilities(token: token, teamId: teamId) else {
            readAt[key] = nil
            return
        }
        if announced[key] != value { announced[key] = value }
    }

    func forget() {
        announced = [:]
        readAt = [:]
    }

    /// Adds or takes away the person's `emoji` at once, and puts it back if the server refuses.
    func toggle(_ emoji: String, messageId: String, server: [MessageReaction]?, me: MessageReaction.Reactor,
                token: String, teamId: String, sessionId: String) async {
        let shown = pending.reactions(messageId, server: server)
        let adding = !(shown?.first { $0.emoji == emoji }?.by.contains { $0.type == me.type && $0.id == me.id } ?? false)
        pending.show(MessageReactions.toggled(shown, emoji: emoji, me: me, adding: adding), for: messageId, server: server)
        do {
            try await AgentChatAPI.setReaction(token: token, teamId: teamId, sessionId: sessionId, messageId: messageId, emoji: emoji, on: adding)
            notice = nil
        } catch {
            pending.drop(messageId)
            if case AgentChatAPI.Conflict.other(let code, _, _) = error, code == "too_many_reactions" {
                notice = String(localized: "This message has too many reactions.")
            } else {
                notice = String(localized: "Couldn't save your reaction.")
            }
        }
    }
}
