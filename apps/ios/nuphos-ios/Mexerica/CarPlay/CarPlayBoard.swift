import Foundation

/// The face a row shows: Berga's, a Bot's own Mexeriquinha on its tint, or the app's mark for work
/// no Bot started. Only which face, never a photo or a word.
nonisolated enum CarPlayFace: Equatable, Hashable, Sendable {
    case berga
    case bot(id: String, avatar: String?, background: String?)
    case app
}

/// The dot on a face: something waits on the person, or the Bot is at work.
nonisolated enum CarPlayMark: Equatable, Hashable, Sendable { case waiting, working }

/// Who a row of the other two tabs is about.
nonisolated struct CarPlayWho: Equatable, Sendable {
    let name: String
    let face: CarPlayFace
}

/// One conversation with something waiting on the person. Never what it asks.
nonisolated struct CarPlayWaiting: Equatable, Sendable {
    let teamId: String
    /// The conversation that asked, the one a call reads it from.
    let sessionId: String
    let kind: CarPlayAsk.Kind
    let who: CarPlayWho?
    let since: Date?
}

/// One conversation at work.
nonisolated struct CarPlayJob: Equatable, Sendable {
    let teamId: String
    /// The Bot to talk to about it, or the conversation itself when no Bot started it.
    let talksTo: String
    let who: CarPlayWho?
    let since: Date?
}

/// The three tabs, each within what the car lists.
nonisolated struct CarPlayBoard: Equatable, Sendable {
    var bots = CarPlayList()
    var waiting: [CarPlayRow] = []
    var jobs: [CarPlayRow] = []
    /// How many things wait and how many conversations work, also those past the car's limit.
    var waitingCount = 0
    var jobsCount = 0

    init() {}

    /// Approvals come before questions, the one that waits longest first; work is newest first.
    init(teamId: String?, berga: Int?, bots: [CarPlayBot], waiting: [CarPlayWaiting], jobs: [CarPlayJob],
         now: Date, limit: Int = CarPlayList.floor) {
        // The faces to tap are a row of their own over the list.
        self.bots = CarPlayList(teamId: teamId, berga: berga, bots: bots, limit: limit)
        guard let teamId, limit > 0 else { return }
        let asked = waiting.filter { $0.teamId == teamId }
            .sorted { ($0.kind.rank, $0.since ?? .distantFuture, $0.sessionId) < ($1.kind.rank, $1.since ?? .distantFuture, $1.sessionId) }
        let proposals = (berga ?? 0) > 0 ? self.bots.main : []
        waitingCount = asked.count + max(0, berga ?? 0)
        self.waiting = Array((asked.map { ask in
            CarPlayRow(target: .waiting(teamId: teamId, sessionId: ask.sessionId, kind: ask.kind), title: ask.who?.name ?? CarPlayWords.job,
                       detail: CarPlayWords.asked(ask.kind, since: ask.since, now: now), face: ask.who?.face ?? .app, mark: .waiting)
        } + proposals).prefix(limit))
        let working = jobs.filter { $0.teamId == teamId }.sorted { ($0.since ?? now, $0.talksTo) > ($1.since ?? now, $1.talksTo) }
        jobsCount = working.count
        self.jobs = working.prefix(limit).map { job in
            CarPlayRow(target: .bot(teamId: teamId, botId: job.talksTo), title: job.who?.name ?? CarPlayWords.job,
                       detail: CarPlayWords.working(since: job.since, now: now), face: job.who?.face ?? .app, mark: .working)
        }
    }
}

/// A call opened from a row of what waits: the voice reads the request, and only then is the person
/// asked. Moved by what the server says of the card, never by a clock or by what was heard here.
nonisolated struct CarPlayAsk: Equatable, Sendable {
    enum Kind: String, Equatable, Hashable, Sendable {
        case approval, question
        var rank: Int { self == .approval ? 0 : 1 }
    }

    /// The states of the voice screen in such a call; each kind uses at most five of them.
    enum Shown: String, Sendable { case connecting, reading, asking, deciding, approved, refused, answered }

    enum Button: Equatable, Sendable { case refuse, approve, later, end }

    enum End: Equatable, Sendable {
        /// Something was answered, or told: the call closes with nothing more to say.
        case done
        case nothingWaits
    }

    /// How long the voice has to be quiet after an answer before the call closes by itself.
    static let quietSeconds: TimeInterval = 3
    /// How long the server has to find what waits, once the call is live. It looks every two seconds.
    static let findSeconds: TimeInterval = 12

    let kind: Kind
    private(set) var shown = Shown.connecting
    /// The card being read, by the id the server gave it.
    private(set) var card: String?
    private(set) var end: End?
    private var liveAt: Date?
    /// When the last card was settled, with none after it yet.
    private var settledAt: Date?
    private var quietSince: Date?

    init(kind: Kind) { self.kind = kind }

    static func states(_ kind: Kind) -> [Shown] {
        switch kind {
        case .approval: [.connecting, .reading, .deciding, .approved, .refused]
        // Something else may wait before the question: its yes or no is asked in the same call.
        case .question: [.connecting, .reading, .asking, .deciding, .answered]
        }
    }

    /// Two at most, and a yes only where the server said that all of it was read out. `inCall` is a
    /// request read inside another call, which goes on after it.
    static func buttons(_ shown: Shown, _ kind: Kind, inCall: Bool = false) -> [Button] {
        switch shown {
        case .connecting where inCall: [.later]
        case .reading: kind == .approval ? [.refuse, .later] : [.later]
        case .deciding: [.refuse, .approve]
        case .asking: [.later]
        case .connecting, .approved, .refused, .answered: [.end]
        }
    }

    private static func isApproval(_ card: String) -> Bool { card.hasPrefix("card-") }

    /// What a button sends, or nil when nothing it could answer is being read.
    func answer(_ button: Button) -> (card: String, allow: Bool)? {
        guard let card, settledAt == nil, Self.isApproval(card) else { return nil }
        switch button {
        case .refuse: return (card, false)
        case .approve: return shown == .deciding ? (card, true) : nil
        case .later, .end: return nil
        }
    }

    mutating func live(at now: Date) { if liveAt == nil { liveAt = now } }

    /// The server began to read a card.
    mutating func reads(_ id: String) {
        guard end == nil else { return }
        // This screen has no state to ask a question in: the list has a row for it.
        if kind == .approval, !Self.isApproval(id) {
            end = card == nil ? .nothingWaits : .done
            return
        }
        card = id
        settledAt = nil
        shown = .reading
    }

    /// What became of a card. A state this app does not know changes nothing.
    mutating func became(_ state: String, of id: String, at now: Date) {
        guard end == nil else { return }
        if state == "screen" { return settle(nil, at: now) }
        guard id == card else { return }
        switch state {
        case "read": shown = Self.isApproval(id) ? .deciding : .asking
        case "allowed": settle(kind == .approval ? .approved : .answered, at: now)
        case "denied": settle(kind == .approval ? .refused : .answered, at: now)
        case "answered": settle(.answered, at: now)
        case "gone": settle(nil, at: now)
        default: break
        }
    }

    private mutating func settle(_ shown: Shown?, at now: Date) {
        if let shown { self.shown = shown }
        settledAt = now
        quietSince = nil
    }

    /// Seen a few times a second while the call is live: closes it once there is nothing left to hear.
    mutating func tick(speaking: Bool, at now: Date) {
        guard end == nil else { return }
        if speaking { quietSince = nil } else if quietSince == nil { quietSince = now }
        if let settledAt {
            // The voice has a moment to start saying what happened, and the server to find the next one.
            guard now.timeIntervalSince(settledAt) >= Self.quietSeconds + 1, let quietSince,
                  now.timeIntervalSince(quietSince) >= Self.quietSeconds else { return }
            end = .done
        } else if card == nil, let liveAt, now.timeIntervalSince(liveAt) >= Self.findSeconds {
            end = .nothingWaits
        }
    }
}

extension CarPlayWords {
    static var forYou: String { String(localized: "For you") }
    static var jobs: String { String(localized: "Tasks") }
    /// Work that no Bot started: its title is never shown.
    static var job: String { String(localized: "Task") }
    static var tapToTalk: String { String(localized: "Tap to talk") }
    static var yourBots: String { String(localized: "Your Bots") }
    static var approve: String { String(localized: "Approve") }
    static var refuse: String { String(localized: "Decline") }
    static var later: String { String(localized: "Later") }
    static var nothingWaits: String { String(localized: "Nothing is waiting for you") }
    static var nothingRuns: String { String(localized: "Nothing running now") }

    static func workingNow(_ count: Int) -> String {
        count == 1 ? String(localized: "1 working now") : String(localized: "\(count) working now")
    }

    static func asked(_ kind: CarPlayAsk.Kind, since: Date?, now: Date) -> String {
        let what = kind == .approval ? String(localized: "Asks for approval") : String(localized: "Asked a question")
        guard let age = age(since, now: now) else { return what }
        return "\(what) · \(age)"
    }

    static func working(since: Date?, now: Date) -> String {
        guard let since, let word = CarPlayWords.state(.working) else { return CarPlayWords.state(.working) ?? "" }
        return "\(word) · \(length(now.timeIntervalSince(since)))"
    }

    /// "3 min ago", or nil when it was just now or nobody knows.
    private static func age(_ since: Date?, now: Date) -> String? {
        guard let since, now.timeIntervalSince(since) >= 60 else { return nil }
        return String(localized: "\(length(now.timeIntervalSince(since))) ago")
    }

    private static func length(_ seconds: TimeInterval) -> String {
        let minutes = max(1, Int(seconds / 60))
        if minutes < 60 { return String(localized: "\(minutes) min") }
        return minutes < 48 * 60 ? String(localized: "\(minutes / 60) h") : String(localized: "\(minutes / 1440) days")
    }

    /// The voice screen's one line in a call that reads what waits.
    static func title(_ shown: CarPlayAsk.Shown, _ kind: CarPlayAsk.Kind, name: String) -> String {
        switch shown {
        case .connecting: CarPlayVoiceState.connecting.title
        case .reading: String(localized: "\(name) is reading it to you")
        case .asking: String(localized: "Your answer?")
        case .deciding: String(localized: "Approve? Say yes or no")
        case .approved: String(localized: "Approved")
        case .refused: String(localized: "Declined")
        case .answered: String(localized: "Answer sent")
        }
    }
}
