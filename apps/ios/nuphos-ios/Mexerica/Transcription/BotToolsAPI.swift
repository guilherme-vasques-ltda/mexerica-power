import Foundation

/// The bot's tools under `/agent/mexerica-transcription`, sent the way the other transcription routes are.
struct BotToolsAPI: BotToolsServer {
    let token: String
    let botId: String

    private var path: String { "agent/mexerica-transcription/bots/\(botId)/tools" }

    func offer() async -> BotTools.Offer? {
        guard let answer = try? await VoiceAPI.send("GET", "agent/mexerica-transcription/capabilities", token: token),
              (200..<300).contains(answer.1) else { return nil }
        return BotTools.offer(answer.0)
    }

    func tools() async throws -> BotTools? {
        do {
            return BotTools.parse(try await VoiceAPI.checked("GET", path, token: token))
        } catch let refused as VoiceAPI.Refused where refused.status == 404 {
            return nil
        }
    }

    func save(_ tools: BotTools) async throws -> BotTools {
        let body = try JSONSerialization.data(withJSONObject: tools.body)
        guard let saved = BotTools.parse(try await VoiceAPI.checked("PUT", path, token: token, body: body)) else {
            throw NuphosAPI.Failure.invalidResponse
        }
        return saved
    }

    func message(for error: Error) -> String { TranscriptionAPI.message(for: error) }
}
