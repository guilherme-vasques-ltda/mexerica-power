import Foundation
import CoreFoundation

enum BergaAction: String, Sendable { case pause, resume, stop }

struct BergaRequest: Identifiable, Equatable, Sendable {
    enum State: String, Sendable { case running, pausing, paused }
    let id: String
    let title: String
    let state: State
    let revision: Int
    let done, total, pending, starting, running, waiting, uncertain: Int

    func allows(_ action: BergaAction) -> Bool {
        switch action {
        case .pause: state == .running && pending > 0
        case .resume: state != .running
        case .stop: true
        }
    }
}

/// A proposal from Berga that waits on the person: a new specialist, or a handoff between Bots.
struct BergaProposal: Equatable, Identifiable, Sendable {
    let id: String
    /// The Bot suggested, or the one the handoff goes to.
    let name: String
    /// What it would do, or what the handoff asks.
    let role: String
    let handoff: Bool
    let originSessionId: String?
}

/// Work that needs the person (an open question), and the conversation that shows it.
struct BergaAttention: Equatable, Identifiable, Sendable {
    let id: String
    let title: String
    let sessionId: String
    var pagedItem = false
}

/// What the Bots list shows of Berga: the proposals to answer and the work that needs the person.
struct BergaWaiting: Equatable, Sendable {
    var proposals: [BergaProposal] = []
    var attention: [BergaAttention] = []
    var requests: [BergaRequest] = []
    var nextCursor: String?
    var activity: BergaActivity?
    var hasMore: Bool { nextCursor != nil }
    var hasContent: Bool { count > 0 || !requests.isEmpty }

    var hasDetails: Bool { hasContent || activity?.counts != nil }

    func appending(_ page: BergaWaiting) throws -> BergaWaiting {
        guard page.nextCursor != nextCursor else { throw BergaContract.Invalid() }
        var result = page
        let current = Set(page.attention.map(\.id))
        let tasks = attention.filter { $0.pagedItem && !current.contains($0.id) }
        result.attention = tasks + page.attention
        return result
    }

    /// The count Desktop's Berga row shows: proposals, plus work and requests that need the person.
    var count: Int { proposals.count + attention.count }

    static let none = BergaWaiting()
}

/// The tower returns the person's recent delegations independently of its paged team feed.
/// Count each step only here. A proposal, a team job and a job mentioned by two pages are not extra steps.
struct BergaActivity: Equatable, Sendable {
    enum Phase: Equatable { case loading, needsComputer, responding, starting, working, waiting, paused, idle, unknown }

    struct Step: Identifiable, Equatable, Sendable {
        enum State: String, Sendable {
            case pending, starting, running, waiting, ready, done, blocked, failed, stopped, skipped, paused, unknown
        }
        let id: Int
        let total: Int
        let title: String
        let bot: String?
        let sessionId: String?
        let state: State
    }

    struct Work: Identifiable, Equatable, Sendable {
        let id: String
        let title: String
        let steps: [Step]
        let open: Bool
    }

    struct Counts: Equatable, Sendable {
        var running = 0
        var pending = 0
        var completed = 0
        var stopped = 0
        var failed = 0
        var uncertain = 0

        mutating func add(_ state: Step.State) {
            switch state {
            case .running, .starting: running += 1
            case .pending, .paused, .waiting, .blocked: pending += 1
            // As in dispatch-store.isSatisfied, a ready report finishes the step.
            case .ready, .done: completed += 1
            case .failed: failed += 1
            case .stopped, .skipped: stopped += 1
            case .unknown: uncertain += 1
            }
        }
    }

    private(set) var chatId: String?
    private(set) var responding: Bool?
    /// False for a server from before the tower reported the chat.
    private(set) var reportsChat = false
    private(set) var work: [Work] = []
    private(set) var counts: Counts?
    private(set) var current: Step?

    init(_ json: [String: Any]) {
        reportsChat = json["chat"] != nil
        if let chat = json["chat"] as? [String: Any], let id = Self.id(chat["sessionId"]) {
            chatId = id
            responding = Self.boolean(chat["responding"])
        } else if json["chat"] is NSNull {
            // The server confirmed that this person has not started a chat yet.
            responding = false
        }
        guard let requests = json["requests"] as? [[String: Any]] else { return }
        var names: [String: String] = [:]
        for bot in json["bots"] as? [[String: Any]] ?? [] {
            if let id = Self.id(bot["botId"]) { names[id] = bot["name"] as? String }
        }

        var seen = Set<String>()
        var totals = Counts()
        for raw in requests {
            guard let id = Self.id(raw["id"]), let steps = raw["steps"] as? [[String: Any]], !steps.isEmpty else {
                totals.uncertain += 1
                continue
            }
            guard seen.insert(id).inserted else { continue }
            let status = raw["status"] as? String ?? ""
            let open = ["running", "working", "attention"].contains(status)
            let pause = raw["pause"] as? [String: Any]
            let paused = pause?["state"] as? String == "paused"
            let uncertain = (pause?["uncertainCount"] as? Int ?? 0) > 0
            let parsed = steps.enumerated().map { index, step in
                var state = Step.State(rawValue: step["status"] as? String ?? "") ?? .unknown
                if step["status"] as? String == "attention" { state = .waiting }
                if state == .starting && uncertain { state = .unknown }
                if state == .running && Self.boolean(step["usageHeld"]) == true { state = .waiting }
                if state == .pending && paused { state = .paused }
                if !open && [.pending, .running, .starting, .waiting].contains(state) { state = .unknown }
                let entry = Step(id: index, total: steps.count, title: step["title"] as? String ?? "",
                                 bot: Self.id(step["botId"]).flatMap { names[$0] },
                                 sessionId: Self.id(step["sessionId"]), state: state)
                totals.add(state)
                return entry
            }
            work.append(Work(id: id, title: raw["title"] as? String ?? "", steps: parsed, open: open))
        }
        counts = totals
        let active = work.filter(\.open).flatMap(\.steps)
        current = active.first { $0.state == .running || $0.state == .starting }
            ?? active.first { $0.state == .waiting || $0.state == .pending }
            ?? active.first { $0.state == .paused }
    }

    private static func id(_ value: Any?) -> String? {
        guard let value = value as? String, BergaContract.validId(value), value != ".", value != ".." else { return nil }
        return value
    }

    private static func boolean(_ value: Any?) -> Bool? {
        guard let number = value as? NSNumber, CFGetTypeID(number) == CFBooleanGetTypeID() else { return nil }
        return number.boolValue
    }
}

extension MexericaBergaStore {
    func phase(responding: Bool) -> BergaActivity.Phase {
        if responding { return .responding }
        if lastReadFailed { return .unknown }
        if needsComputer { return .needsComputer }
        guard let activity = waiting.activity else { return .loading }
        if activity.responding == true { return .responding }
        switch activity.current?.state {
        case .running: return .working
        case .starting: return .starting
        case .paused: return .paused
        case .pending, .waiting: return .waiting
        default:
            guard activity.responding == false, let counts = activity.counts, counts.uncertain == 0 else { return .unknown }
            return .idle
        }
    }

    /// The server answered and nothing is in doubt; it only predates reporting replies.
    /// There is no state to show then, neither idle nor "to confirm".
    var stateUnreported: Bool {
        guard phase(responding: false) == .unknown, !lastReadFailed,
              let activity = waiting.activity, !activity.reportsChat else { return false }
        return activity.counts?.uncertain == 0
    }

    func refreshSeconds(responding: Bool) -> Int {
        guard enabled else { return 30 }
        if lastReadFailed { return 15 }
        if responding || waiting.activity?.responding == true || waiting.activity?.current != nil { return 5 }
        return requestsOpen ? 10 : 20
    }
}
