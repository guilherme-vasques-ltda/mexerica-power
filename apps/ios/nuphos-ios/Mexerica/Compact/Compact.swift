import Foundation
import Observation

/// `/compact` is an action of the app in every chat, never a message, as on Desktop (MEP-1981): the
/// server compacts the AI session behind the chat, and only what it confirms is shown as done.
enum CompactCommand: Equatable {
    /// The command and nothing else.
    case alone
    /// Starts with it but carries more, which would be lost.
    case mixed

    static func read(_ text: String, files: Int = 0) -> CompactCommand? {
        let said = text.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard said.split(whereSeparator: \.isWhitespace).first == "/compact" else { return nil }
        return said == "/compact" && files == 0 ? .alone : .mixed
    }
}

/// What one AI session answered; `title` names its Bot in a group.
struct CompactOutcome: Decodable, Equatable {
    var title: String?
    var result: String

    static func decode(_ data: Data) throws -> [CompactOutcome] {
        struct Answer: Decodable { let results: [CompactOutcome] }
        return try JSONDecoder().decode(Answer.self, from: data).results
    }

    var succeeded: Bool { ["compacted", "renewed", "nothing"].contains(result) }

    var text: String {
        switch result {
        case "compacted": String(localized: "Conversation compacted. Your messages are unchanged.")
        case "renewed": String(localized: "This AI cannot compact, so it started a new session with the recent messages. Older details left its memory.")
        case "nothing": String(localized: "There is nothing to compact yet.")
        case "busy": String(localized: "The AI is busy or waiting for you. Try again when it finishes.")
        case "offline": String(localized: "The AI is offline. Try again when it is back.")
        case "unconfirmed": String(localized: "The AI did not confirm the compaction.")
        default: String(localized: "Could not compact the conversation. Try again.")
        }
    }
}

/// Why the server did not take the request.
struct CompactRefused: Error {
    let code: String?

    var text: String {
        switch code {
        case "conversation_not_found": String(localized: "There is nothing to compact yet.")
        case "compaction_no_session": String(localized: "No AI answers in this chat.")
        case "compaction_not_owner": String(localized: "Only the owner can compact this conversation.")
        // A server from before this route.
        case "route_not_found": String(localized: "Update the server to compact conversations.")
        default: String(localized: "Could not compact the conversation. Try again.")
        }
    }
}

/// The notices of `/compact`, by chat, so a compaction that outlives its screen still answers there.
@MainActor @Observable
final class Compactor {
    struct Notice: Equatable, Identifiable {
        let id = UUID()
        let lines: [String]
        var isError = false
        var running = false
    }

    static let shared = Compactor()
    /// The key of a chat still to start.
    static let newChat = ""

    private(set) var notices: [String: Notice] = [:]

    /// Runs the command, or says why not; true when the composer may clear.
    @discardableResult
    func run(_ command: CompactCommand, chat: String?, ask: @escaping () async throws -> [CompactOutcome]) -> Bool {
        let key = chat ?? Self.newChat
        guard notices[key]?.running != true else { return command == .alone }
        guard command == .alone else {
            notices[key] = Notice(lines: [String(localized: "Send /compact alone, without text or files.")])
            return false
        }
        guard chat != nil else {
            notices[key] = Notice(lines: [String(localized: "There is nothing to compact yet.")])
            return true
        }
        notices[key] = Notice(lines: [String(localized: "Compacting the conversation…")], running: true)
        Task { notices[key] = await Self.answer(ask) }
        return true
    }

    /// A finished notice goes; a running one stays until the server answers.
    func dismiss(_ id: Notice.ID, chat: String?) {
        let key = chat ?? Self.newChat
        if let notice = notices[key], notice.id == id, !notice.running { notices[key] = nil }
    }

    private static func answer(_ ask: () async throws -> [CompactOutcome]) async -> Notice {
        do {
            let outcomes = try await ask()
            guard !outcomes.isEmpty else { throw CompactRefused(code: nil) }
            return Notice(lines: outcomes.map { outcome in
                guard outcomes.count > 1, let title = outcome.title else { return outcome.text }
                return "\(title): \(outcome.text)"
            }, isError: outcomes.contains { !$0.succeeded })
        } catch let refused as CompactRefused {
            return Notice(lines: [refused.text], isError: refused.code != "conversation_not_found")
        } catch is URLError {
            return Notice(lines: [String(localized: "Check your connection and try again.")], isError: true)
        } catch {
            return Notice(lines: [CompactRefused(code: nil).text], isError: true)
        }
    }
}
