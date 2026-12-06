import Foundation
import Observation

/// The owner's choice of the bot's transcription and translation tools (MEP-191), both off until turned on.
struct BotTools: Equatable, Sendable {
    var transcription = false
    var translation = false

    /// The transcription offer announces `botTools: 1`; any other answer, or none, hides the card.
    static func offered(_ data: Data) -> Bool {
        let root = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
        let offer = root?["transcription"] as? [String: Any]
        return offer?["version"] as? Int == 1 && offer?["botTools"] as? Int == 1
    }

    static func parse(_ data: Data) -> BotTools? {
        guard let root = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
              let tools = root["tools"] as? [String: Any],
              let transcription = tools["transcription"] as? Bool, let translation = tools["translation"] as? Bool else { return nil }
        return BotTools(transcription: transcription, translation: translation)
    }

    /// The PUT body: always both values, nothing else.
    var body: [String: Bool] { ["transcription": transcription, "translation": translation] }
}

protocol BotToolsServer {
    /// Whether the server offers bot tools at all; an older server says no.
    func offered() async -> Bool
    /// Nil on a 404: not this person's bot, or the tools are off on this server.
    func tools() async throws -> BotTools?
    func save(_ tools: BotTools) async throws -> BotTools
    func message(for error: Error) -> String
}

@Observable
final class BotToolsModel {
    /// Nil hides the card.
    private(set) var tools: BotTools?
    private(set) var busy = false
    private(set) var error: String?
    @ObservationIgnored private let server: BotToolsServer

    init(server: BotToolsServer) { self.server = server }

    func load() async {
        guard await server.offered() else { tools = nil; return }
        tools = try? await server.tools()
    }

    func set(_ change: (inout BotTools) -> Void) async {
        guard var next = tools, !busy else { return }
        change(&next)
        let before = tools
        tools = next
        busy = true
        error = nil
        defer { busy = false }
        do { tools = try await server.save(next) } catch is CancellationError {
            tools = before
        } catch {
            tools = before
            self.error = server.message(for: error)
        }
    }
}
