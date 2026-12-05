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

    /// The person's setting, or nil when the server does not give it (no session, an older server, an error).
    static func botReactionsIfGiven(token: String) async -> Bool? {
        try? await botReactions(token: token)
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

    @ObservationIgnored private var server: [String: [MessageReaction]?] = [:]

    /// Notes the server's reactions for a message each time they are read.
    func read(_ messageId: String, server reactions: [MessageReaction]?) {
        server[messageId] = .some(reactions)
        var next = pending
        next.read(messageId, server: reactions)
        if next != pending { pending = next }
    }

    /// Adds or takes away the person's `emoji` at once, and puts it back if the
    /// server refuses. Whether it adds or takes away follows the server's
    /// reactions, with a change it has confirmed and not yet sent back; a tap
    /// while a change to the message is on its way does nothing.
    func toggle(_ emoji: String, messageId: String, server reactions: [MessageReaction]?, me: MessageReaction.Reactor,
                token: String, teamId: String, sessionId: String) async {
        guard !pending.sending(messageId) else { return }
        read(messageId, server: reactions)
        let known = pending.reactions(messageId, server: reactions)
        let adding = !(known?.first { $0.emoji == emoji }?.by.contains { $0.type == me.type && $0.id == me.id } ?? false)
        pending.show(MessageReactions.toggled(known, emoji: emoji, me: me, adding: adding), for: messageId, server: reactions)
        do {
            try await AgentChatAPI.setReaction(token: token, teamId: teamId, sessionId: sessionId, messageId: messageId, emoji: emoji, on: adding)
            pending.confirmed(messageId, server: server[messageId] ?? nil)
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
