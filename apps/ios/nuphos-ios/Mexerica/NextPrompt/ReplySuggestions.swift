import Foundation

/// Whether an AI the person connected can write suggestions.
enum ReplyAI: String, Decodable, Sendable { case ready, unsupported, missing }

struct ReplySelection: Codable, Hashable, Sendable {
    let runtimeId: String
    let model: String
}

struct ReplyModel: Decodable, Equatable, Sendable {
    let runtimeId: String
    let model: String
    let label: String

    var selection: ReplySelection { ReplySelection(runtimeId: runtimeId, model: model) }
}

/// Explicit picks stay pinned even if the same model happened to answer this turn.
enum ReplyDecision: Codable, Hashable, Sendable {
    case off, chat, model(ReplySelection)

    private enum Keys: String, CodingKey { case mode, runtimeId, model }
    private enum Mode: String, Codable { case off, chat, model }

    var selection: ReplySelection? {
        if case .model(let pick) = self { return pick }
        return nil
    }

    init(from decoder: Decoder) throws {
        let values = try decoder.container(keyedBy: Keys.self)
        switch try values.decode(Mode.self, forKey: .mode) {
        case .off: self = .off
        case .chat: self = .chat
        case .model: self = .model(try ReplySelection(from: decoder))
        }
    }

    func encode(to encoder: Encoder) throws {
        var values = encoder.container(keyedBy: Keys.self)
        switch self {
        case .off: try values.encode(Mode.off, forKey: .mode)
        case .chat: try values.encode(Mode.chat, forKey: .mode)
        case .model(let pick):
            try values.encode(Mode.model, forKey: .mode)
            try values.encode(pick.runtimeId, forKey: .runtimeId)
            try values.encode(pick.model, forKey: .model)
        }
    }
}

struct ReplyPreferences: Codable, Equatable, Sendable {
    static let limit = 2_000
    var selection: ReplySelection?
    var prompt: String
    var personalize: Bool
    // Nil identifies the old server, which rejects unknown fields.
    var decision: ReplyDecision?

    enum Change {
        case model(ReplySelection?)
        case decision(ReplyDecision)
        case style(Bool)
        case instructions(String)
    }

    /// Always use the last saved values for the other fields. A draft is private until Save.
    func changing(_ change: Change) -> Self {
        var next = self
        switch change {
        case .model(let value): next.selection = value
        case .decision(let value): next.decision = value
        case .style(let value): next.personalize = value
        case .instructions(let value): next.prompt = value
        }
        return next
    }

    // An explicit null clears the previous choice when switching back to Automatic.
    func encode(to encoder: Encoder) throws {
        var values = encoder.container(keyedBy: CodingKeys.self)
        try values.encode(selection, forKey: .selection)
        try values.encode(prompt, forKey: .prompt)
        try values.encode(personalize, forKey: .personalize)
        try values.encodeIfPresent(decision, forKey: .decision)
    }
}

struct ReplySwitch: Decodable, Equatable, Sendable {
    let version: Int
    var enabled: Bool
    let ai: ReplyAI
    let models: [ReplyModel]?
    let decisionModels: [ReplyModel]?
    let preferences: ReplyPreferences?
    let revision: String?

    var decisionOptions: [ReplyModel] {
        var seen = Set<ReplySelection>()
        return ((models ?? []) + (decisionModels ?? [])).filter { seen.insert($0.selection).inserted }
    }
}

struct ReplyScope: Equatable, Sendable {
    let account: String
    let teamId: String
    let channelId: String
    let revision: String?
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
    private var dismissed: Set<String> = []
    private var scope: ReplyScope?

    /// The Bot's newest message, when it is the last thing said and recent.
    static func answerable(id: String, fromBot: Bool, sentAt: Date?, now: Date = .now) -> String? {
        guard fromBot, let sentAt, now.timeIntervalSince(sentAt) < fresh else { return nil }
        return id
    }

    mutating func open(newest: String?, scope: ReplyScope? = nil, now: Date = .now) {
        if self.scope != scope {
            // Preferences may change in this chat. Invalidate generated text, but don't ask
            // the person's AI again for a reply they already used or dismissed.
            if self.scope?.account != scope?.account || self.scope?.teamId != scope?.teamId ||
                self.scope?.channelId != scope?.channelId {
                dismissed.removeAll()
            }
            opened = nil
            answers.removeAll()
            self.scope = scope
        }
        if opened == nil { opened = (now, newest) }
    }

    /// How long to wait before asking about `id`; nil when it was asked about.
    func wait(for id: String, now: Date = .now) -> TimeInterval? {
        guard let opened, answers[id] == nil, !dismissed.contains(id) else { return nil }
        return id == opened.newest ? max(0, Self.settle - now.timeIntervalSince(opened.at)) : 0
    }

    mutating func answered(_ id: String, with options: [String]) { answers[id] = options }

    mutating func dismiss(_ id: String) {
        dismissed.insert(id)
        answers[id] = nil
    }

    /// A new turn can start before the previous draft is invalidated.
    func offer(for id: String?, working: Bool, scope: ReplyScope? = nil) -> ReplyOffer? {
        guard self.scope == scope, !working, let id, !dismissed.contains(id),
              let options = answers[id], !options.isEmpty else { return nil }
        return ReplyOffer(messageId: id, options: options)
    }
}
