import Foundation
import Observation

/// What a rewind set aside after `messageId` and can bring back (MEP-1551).
struct ConversationRewind: Decodable, Equatable, Sendable, Identifiable {
    let id: String
    let messageId: String
    var at: String?
    let hidden: Int

    var date: Date? {
        guard let at else { return nil }
        let precise = Date.ISO8601FormatStyle(includingFractionalSeconds: true)
        return (try? precise.parse(at)) ?? (try? Date.ISO8601FormatStyle().parse(at))
    }
}

enum RewindChange: Equatable, Sendable {
    case to(messageId: String)
    case undo(rewindId: String)

    var isUndo: Bool { if case .undo = self { return true }; return false }

    /// What follows the conversation's address, and the id the server takes there.
    var request: (path: String, field: String, id: String) {
        switch self {
        case .to(let id): ("rewind", "messageId", id)
        case .undo(let id): ("rewind/undo", "rewindId", id)
        }
    }
}

/// The server refused the change; `code` is its reason, nil when it never answered.
struct RewindRefused: Error {
    let code: String?

    /// Desktop's words for the same refusals.
    var reason: String {
        switch code {
        case "decision_pending":
            String(localized: "Answer the open request first.")
        case "conversation_busy", "runtime_moving":
            String(localized: "Something is still running or waiting in this conversation. Wait for it to end, or stop it.")
        case "rewind_mixed":
            String(localized: "After this reply, the Bot was also doing other work at the same time (another chat, an automation, another Bot or another person), so the two cannot be separated. Try a later reply.")
        case "rewind_inside_reply":
            String(localized: "The Bot kept working after this message. Rewind to its last message of that answer.")
        case "rewind_changed", "rewind_not_found", "message_not_found":
            String(localized: "The conversation changed. Try again.")
        default:
            String(localized: "Check your connection and try again.")
        }
    }
}

/// Rewinding one conversation: whether its viewer may, what is set aside, and the change being asked or made.
@Observable
final class Rewinder {
    struct Refusal: Equatable {
        let change: RewindChange
        let reason: String
    }

    /// The owner's 1:1 chat with a Bot, whose words also say what happens to group chats (MEP-1787).
    let chat: Bool
    private var allowed = false
    private var cuts: [ConversationRewind] = []
    /// Waiting for the viewer to confirm.
    var asking: RewindChange?
    /// Confirmed and on its way.
    private(set) var running: RewindChange?
    var refusal: Refusal?

    @ObservationIgnored private let lastMessageId: () -> String?
    @ObservationIgnored private let working: () -> Bool
    @ObservationIgnored private let send: (RewindChange) async throws -> Void
    @ObservationIgnored private let reread: () async -> Void

    init(chat: Bool, lastMessageId: @escaping () -> String?, working: @escaping () -> Bool,
         send: @escaping (RewindChange) async throws -> Void, reread: @escaping () async -> Void) {
        self.chat = chat
        self.lastMessageId = lastMessageId
        self.working = working
        self.send = send
        self.reread = reread
    }

    /// The server refuses while a reply is on its way.
    var busy: Bool { running != nil || working() }

    /// Whether `rewinds` is not what the last read said: something was set aside or brought back since.
    func differs(from rewinds: [ConversationRewind]?) -> Bool { cuts.map(\.id) != (rewinds ?? []).map(\.id) }

    /// Takes what a read says. True when something was set aside or brought back since the last one.
    @discardableResult
    func follow(canRewind: Bool?, readOnly: Bool?, rewinds: [ConversationRewind]?) -> Bool {
        let moved = differs(from: rewinds)
        let may = canRewind == true && readOnly != true
        if allowed != may { allowed = may }
        if cuts != rewinds ?? [] { cuts = rewinds ?? [] }
        return moved
    }

    /// Nothing comes after the last message, so it has nothing to rewind.
    func offers(_ messageId: String) -> Bool { allowed && lastMessageId() != messageId }

    func after(_ messageId: String) -> [ConversationRewind] { allowed ? cuts.filter { $0.messageId == messageId } : [] }

    func ask(_ messageId: String) {
        if offers(messageId), !busy { asking = .to(messageId: messageId) }
    }

    /// Only what was said since is worth a question: it is set aside in place of what returns.
    /// Returns the change to make at once.
    func undo(_ rewind: ConversationRewind) -> RewindChange? {
        guard allowed, !busy else { return nil }
        let change = RewindChange.undo(rewindId: rewind.id)
        if lastMessageId() == rewind.messageId { return change }
        asking = change
        return nil
    }

    /// Makes the change, then reads the conversation again whatever the server answered.
    func run(_ change: RewindChange) async {
        guard running == nil else { return }
        asking = nil
        running = change
        defer { running = nil }
        do {
            try await send(change)
        } catch {
            refusal = Refusal(change: change, reason: ((error as? RewindRefused) ?? RewindRefused(code: nil)).reason)
        }
        await reread()
    }
}
