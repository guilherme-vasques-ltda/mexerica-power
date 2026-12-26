import Foundation
import Observation

/// The person's own switch and the suggestions for one Bot message. An older server answers 404.
enum ReplySuggestionsAPI {
    private static let path = "mexerica-reply-suggestions"
    private struct Change: Codable { let enabled: Bool }
    private struct Customize: Encodable { let teamId: String; let preferences: ReplyPreferences }
    private struct Ask: Encodable { let channelId: String; let messageId: String }

    static func read(token: String, teamId: String) async throws -> ReplySwitch? {
        do {
            let data = try await AgentChatAPI.send(
                "GET", path, query: [URLQueryItem(name: "teamId", value: teamId)], token: token, body: Optional<Int>.none
            )
            guard let reply = try? JSONDecoder().decode(ReplySwitch.self, from: data), reply.version == 1 else { return nil }
            return reply
        } catch NuphosAPI.Failure.http(404, _, _) {
            return nil
        }
    }

    static func save(_ enabled: Bool, token: String) async throws {
        let data = try await AgentChatAPI.send("PUT", path, token: token, body: Change(enabled: enabled), timeout: 12)
        guard let reply = try? JSONDecoder().decode(Change.self, from: data), reply.enabled == enabled else {
            throw NuphosAPI.Failure.invalidResponse
        }
    }

    static func customize(_ preferences: ReplyPreferences, token: String, teamId: String) async throws -> ReplySwitch {
        let data = try await AgentChatAPI.send(
            "PUT", path, token: token, body: Customize(teamId: teamId, preferences: preferences), timeout: 12
        )
        let reply = try JSONDecoder().decode(ReplySwitch.self, from: data)
        guard reply.version == 1, reply.preferences != nil else { throw NuphosAPI.Failure.invalidResponse }
        return reply
    }

    static func suggest(token: String, channelId: String, messageId: String) async throws -> [String] {
        // The server waits up to 20 s for the person's own AI.
        let data = try await AgentChatAPI.send("POST", path, token: token, body: Ask(channelId: channelId, messageId: messageId), timeout: 40)
        return try JSONDecoder().decode(ReplySuggestionsReply.self, from: data).options(for: messageId)
    }
}

/// Each account's switch, so the chat and Settings always agree.
@MainActor @Observable
final class ReplySwitches {
    static let shared = ReplySwitches()
    private struct Key: Hashable { let account: String; let teamId: String }
    private var switches: [Key: ReplySwitch] = [:]

    func of(_ account: String, teamId: String) -> ReplySwitch? {
        switches[Key(account: account, teamId: teamId)]
    }

    /// Reads it again; one that can't be read keeps what was last known.
    func load(account: String, token: String, teamId: String) async {
        let key = Key(account: account, teamId: teamId)
        let before = switches[key]
        do {
            let read = try await ReplySuggestionsAPI.read(token: token, teamId: teamId)
            guard !Task.isCancelled, switches[key] == before else { return }
            switches[key] = read
        } catch { return }
    }

    /// Changes only once the server confirms; false otherwise.
    func set(_ enabled: Bool, account: String, token: String) async -> Bool {
        guard (try? await ReplySuggestionsAPI.save(enabled, token: token)) != nil else { return false }
        for key in switches.keys where key.account == account { switches[key]?.enabled = enabled }
        return true
    }

    func customize(_ preferences: ReplyPreferences, account: String, token: String, teamId: String) async -> Bool {
        guard let saved = try? await ReplySuggestionsAPI.customize(preferences, token: token, teamId: teamId) else { return false }
        switches[Key(account: account, teamId: teamId)] = saved
        return true
    }
}
