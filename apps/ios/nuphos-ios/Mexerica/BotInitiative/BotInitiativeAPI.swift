import Foundation

/// The routes under `/mexerica-initiative`, with the app's own sign-in.
struct BotInitiativeAPI: BotInitiativeServer {
    let token: String
    let botId: String

    private var path: String { "mexerica-initiative/bots/\(botId)" }

    func read() async throws -> BotInitiative? {
        do {
            return try await WorkspaceAPI.request(path, token: token) as BotInitiative
        } catch AgentChatAPI.Conflict.other(_, _, let status) where status == 404 {
            return nil
        }
    }

    /// The phone's zone goes along: the quiet hours and the day's count follow it.
    func save(enabled: Bool) async throws -> BotInitiative {
        try await WorkspaceAPI.request(path, token: token, method: "PUT",
            body: .object(["enabled": .bool(enabled), "timeZone": .string(ClockPreference.shared.zone)]))
    }
}
