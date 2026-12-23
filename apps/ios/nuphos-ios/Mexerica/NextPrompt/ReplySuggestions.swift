import Foundation

/// Whether an AI the person connected can write suggestions.
enum ReplyAI: String, Decodable, Sendable { case ready, unsupported, missing }

struct ReplySwitch: Decodable, Equatable, Sendable {
    let version: Int
    var enabled: Bool
    let ai: ReplyAI
}

/// What the person may answer to the Bot's newest message (MEP-1770).
struct ReplyOffer: Equatable, Sendable {
    let messageId: String
    let options: [String]
}

struct ReplySuggestionsReply: Decodable, Sendable {
    let version: Int
    let messageId: String
    let suggestions: [String]

    /// At most three, and only for the message that was asked about.
    func options(for id: String) -> [String] {
        guard version == 1, messageId == id else { return [] }
        return Array(suggestions.map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty }.prefix(3))
    }
}

/// One chat's side of it: which message is asked about, when, and what came back.
struct ReplyAsks: Sendable {
    /// A chat just opened waits this long before asking, so passing by asks for nothing.
    /// The server itself waits for the Bot to settle.
    static let settle: TimeInterval = 0.6
    /// Opening an old chat asks for nothing.
    static let fresh: TimeInterval = 24 * 60 * 60

    private var opened: (at: Date, newest: String?)?
    private var answers: [String: [String]] = [:]

    /// The Bot's newest message, when it is the last thing said and recent.
    static func answerable(id: String, fromBot: Bool, sentAt: Date?, now: Date = .now) -> String? {
        guard fromBot, let sentAt, now.timeIntervalSince(sentAt) < fresh else { return nil }
        return id
    }

    mutating func open(newest: String?, now: Date = .now) {
        if opened == nil { opened = (now, newest) }
    }

    /// How long to wait before asking about `id`; nil when it was asked about.
    func wait(for id: String, now: Date = .now) -> TimeInterval? {
        guard let opened, answers[id] == nil else { return nil }
        return id == opened.newest ? max(0, Self.settle - now.timeIntervalSince(opened.at)) : 0
    }

    mutating func answered(_ id: String, with options: [String]) { answers[id] = options }

    /// While the Bot is still working they are written, so they are ready when it finishes, and never shown.
    func offer(for id: String?, working: Bool) -> ReplyOffer? {
        guard !working, let id, let options = answers[id], !options.isEmpty else { return nil }
        return ReplyOffer(messageId: id, options: options)
    }
}
