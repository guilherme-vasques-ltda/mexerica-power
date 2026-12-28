import Foundation
import CoreFoundation
import Observation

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
    var hasMore: Bool { nextCursor != nil }
    var hasContent: Bool { count > 0 || !requests.isEmpty }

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

/// The wire shapes of `/teams/:teamId/berga` the phone reads (MEP-657), as Desktop's `contract.ts`
/// parses them: a row without its id is dropped, never guessed, and an unknown field is ignored.
enum BergaContract {
    struct Invalid: Error {}

    /// Berga shows only on a server that announces version 1; an older one announces nothing.
    static func supported(_ data: Data?) -> Bool {
        struct Wire: Decodable {
            let berga: Int?
            private enum CodingKeys: String, CodingKey { case berga }
            init(from decoder: Decoder) throws {
                berga = try? decoder.container(keyedBy: CodingKeys.self).decodeIfPresent(Int.self, forKey: .berga)
            }
        }
        guard let data, let wire = try? JSONDecoder().decode(Wire.self, from: data) else { return false }
        return wire.berga == 1
    }

    static func validId(_ value: String) -> Bool {
        (1...128).contains(value.count) && value.unicodeScalars.allSatisfy {
            CharacterSet.alphanumerics.contains($0) && $0.isASCII || "_.:-".unicodeScalars.contains($0)
        }
    }

    private static func text(_ raw: [String: Any], _ key: String) -> String? {
        (raw[key] as? String).flatMap { $0.isEmpty ? nil : $0 }
    }

    private static func rows(_ value: Any?) -> [[String: Any]] { (value as? [Any])?.compactMap { $0 as? [String: Any] } ?? [] }

    private static func count(_ raw: Any?) -> Int? {
        guard let number = raw as? NSNumber, CFGetTypeID(number) != CFBooleanGetTypeID(),
              let n = Int(exactly: number.doubleValue), (0...9_007_199_254_740_991).contains(n) else { return nil }
        return n
    }

    static func supportsPause(_ data: Data) -> Bool {
        guard let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return false }
        return supported(data) && count(json["requestPause"]) == 1
    }

    private static func request(_ raw: [String: Any]) -> BergaRequest? {
        guard let id = text(raw, "id"), validId(id), id != ".", id != "..", raw["status"] as? String == "running",
              let canStop = raw["canStop"] as? NSNumber, CFGetTypeID(canStop) == CFBooleanGetTypeID(), canStop.boolValue,
              let p = raw["pause"] as? [String: Any], text(p, "id") == id,
              let state = BergaRequest.State(rawValue: text(p, "state") ?? ""),
              let revision = count(p["revision"]), let pending = count(p["pendingCount"]),
              let starting = count(p["startingCount"]), let running = count(p["runningCount"]),
              let waiting = count(p["waitingCount"]), let uncertain = count(p["uncertainCount"]) else { return nil }
        let steps = rows(raw["steps"])
        let done = steps.filter { ["ready", "done"].contains(text($0, "status") ?? "") }.count
        let live = starting + running + waiting + uncertain
        guard !steps.isEmpty, done + live + pending <= steps.count,
              state != .paused || live == 0, state != .pausing || live > 0 else { return nil }
        return BergaRequest(id: id, title: text(raw, "title") ?? "", state: state, revision: revision,
                            done: done, total: steps.count, pending: pending, starting: starting,
                            running: running, waiting: waiting, uncertain: uncertain)
    }

    static func waiting(_ data: Data, allowPause: Bool = false) throws -> BergaWaiting {
        guard let json = try JSONSerialization.jsonObject(with: data) as? [String: Any], json["items"] is [Any] else { throw Invalid() }
        let proposals = rows(json["proposals"]).compactMap { raw -> BergaProposal? in
            guard let id = text(raw, "id"), validId(id) else { return nil }
            return BergaProposal(id: id, name: text(raw, "name") ?? "", role: text(raw, "role") ?? "",
                                 handoff: raw["kind"] as? String == "handoff", originSessionId: text(raw, "originSessionId"))
        }
        let requests = rows(json["requests"])
        // A Task that is a request's step is counted once, with its request, as Desktop's tower does.
        let steps = Set(requests.flatMap { rows($0["steps"]).compactMap { text($0, "sessionId") } })
        let items = rows(json["items"]).compactMap { raw -> BergaAttention? in
            guard let sessionId = text(raw, "sessionId"), raw["status"] as? String == attention, !steps.contains(sessionId) else { return nil }
            return BergaAttention(id: "task:\(sessionId)", title: text(raw, "title") ?? "", sessionId: sessionId, pagedItem: true)
        }
        let waitingRequests = requests.compactMap { raw -> BergaAttention? in
            guard let id = text(raw, "id"), raw["status"] as? String == attention else { return nil }
            let requestSteps = rows(raw["steps"])
            // The step that asks, else the first one with a conversation, else where the request began.
            guard let open = requestSteps.first(where: { $0["status"] as? String == attention }).flatMap({ text($0, "sessionId") })
                ?? requestSteps.lazy.compactMap({ text($0, "sessionId") }).first
                ?? text(raw, "originSessionId") else { return nil }
            return BergaAttention(id: "request:\(id)", title: text(raw, "title") ?? "", sessionId: open)
        }
        let interruptedSteps = requests.flatMap { rows($0["steps"]) }.compactMap { raw -> BergaAttention? in
            guard let canOpen = raw["canOpenInterruptedTask"] as? NSNumber,
                  CFGetTypeID(canOpen) == CFBooleanGetTypeID(), canOpen.boolValue,
                  let sessionId = text(raw, "sessionId"), validId(sessionId), sessionId != ".", sessionId != ".." else { return nil }
            return BergaAttention(id: "task:\(sessionId)", title: text(raw, "title") ?? "", sessionId: sessionId)
        }
        let controlled = allowPause && count(json["requestPause"]) == 1 ? requests.compactMap(request) : []
        var seen = Set<String>()
        let unique = (items + waitingRequests + interruptedSteps).filter { seen.insert($0.id).inserted }
        return BergaWaiting(proposals: proposals, attention: unique, requests: controlled, nextCursor: text(json, "nextCursor"))
    }

    static func sessionId(_ data: Data) -> String? {
        (try? JSONSerialization.jsonObject(with: data) as? [String: Any]).flatMap { text($0, "sessionId") }
    }

    private static let attention = "attention"
}

/// What the store asks of the server; the app's transport, or a test's fake.
protocol BergaSource: Sendable {
    func checkSupport() async throws -> Bool
    func waiting(cursor: String?) async throws -> BergaWaiting
    /// The person's private Berga conversation, made on the first open.
    func openChat(locale: String) async throws -> String
    func answer(_ proposalId: String, accept: Bool) async throws
    func change(_ request: BergaRequest, action: BergaAction) async throws -> Bool
}

enum BergaSourceError: Error, Equatable {
    /// 409: no computer can run Berga yet.
    case needsComputer
    /// 403 or 404: this server or account has no Berga.
    case unavailable
}

/// Berga on the Bots list for the selected team: whether the server offers it, what waits on the
/// person, and opening the conversation or answering a proposal. A team change starts over, so an
/// answer from before the switch never lands on what is shown.
@MainActor @Observable
final class MexericaBergaStore {
    enum Failure: Equatable {
        case needsComputer
        case open(String)
        case answer(String)
        case noSlot, change
    }

    enum Notice: Equatable { case handoffApproved, botCreated }

    private(set) var enabled = false
    private(set) var waiting = BergaWaiting.none
    private(set) var lastReadFailed = false
    private(set) var needsComputer = false
    private(set) var opening = false
    private(set) var chatId: String?
    /// The proposal being answered, so its buttons wait.
    private(set) var answering: String?
    private(set) var changing = false
    @ObservationIgnored private var generation = 0
    var requestsOpen = false
    /// A new specialist asks a confirmation first, as on Desktop.
    var confirming: BergaProposal?
    var failure: Failure?
    var notice: Notice?

    @ObservationIgnored private var source: (any BergaSource)?
    @ObservationIgnored private var scope = ""

    /// Uses `source` for `scope` (person and team); a different scope forgets what was shown.
    func use(_ source: (any BergaSource)?, scope: String) {
        guard scope != self.scope else { return }
        self.scope = scope
        self.source = source
        generation += 1
        changing = false
        enabled = false
        waiting = .none
        lastReadFailed = false
        needsComputer = false
        opening = false
        chatId = nil
        answering = nil
        requestsOpen = false
        confirming = nil
        failure = nil
        notice = nil
    }

    /// Asks whether the server offers Berga until it does, then reads what waits; a failed read keeps what is shown.
    func refresh() async {
        guard !changing else { return }
        await readWaiting()
    }

    func loadMore() async {
        guard enabled, !changing, let cursor = waiting.nextCursor else { return }
        await readWaiting(cursor: cursor)
    }

    private func readWaiting(cursor: String? = nil) async {
        guard let source else { return }
        generation += 1
        let readGeneration = generation
        do {
            if !enabled {
                let supported = try await source.checkSupport()
                guard readGeneration == generation else { return }
                lastReadFailed = false
                enabled = supported
                guard enabled else { return }
            }
            let read = try await source.waiting(cursor: cursor)
            guard readGeneration == generation else { return }
            waiting = cursor == nil ? read : try waiting.appending(read)
            lastReadFailed = false
        } catch BergaSourceError.unavailable {
            guard readGeneration == generation else { return }
            enabled = false
            waiting = .none
            lastReadFailed = false
        } catch {
            guard readGeneration == generation else { return }
            waiting.requests = []
            lastReadFailed = true
        }
        if !waiting.hasContent { requestsOpen = false }
    }

    func change(_ request: BergaRequest, action: BergaAction) async {
        guard let source, enabled, !changing, waiting.requests.contains(request), request.allows(action) else { return }
        generation += 1
        let writeGeneration = generation
        changing = true
        do {
            let available = try await source.change(request, action: action)
            guard writeGeneration == generation else { return }
            if !available { failure = .noSlot }
        } catch {
            guard writeGeneration == generation else { return }
            failure = .change
        }
        let current = scope
        await readWaiting()
        if current == scope { changing = false }
    }

    /// The conversation's id, or nil with `failure` set.
    func open(locale: String) async -> String? {
        guard let source, !opening else { return nil }
        let asked = scope
        opening = true
        defer { if asked == scope { opening = false } }
        do {
            let sessionId = try await source.openChat(locale: locale)
            guard asked == scope else { return nil }
            needsComputer = false
            chatId = sessionId
            return sessionId
        } catch BergaSourceError.needsComputer {
            guard asked == scope else { return nil }
            needsComputer = true
            failure = .needsComputer
        } catch {
            guard asked == scope else { return nil }
            failure = .open(error.localizedDescription)
        }
        return nil
    }

    func answer(_ proposal: BergaProposal, accept: Bool) async {
        guard let source, answering == nil else { return }
        let asked = scope
        answering = proposal.id
        confirming = nil
        do {
            try await source.answer(proposal.id, accept: accept)
            guard asked == scope else { return }
            waiting.proposals.removeAll { $0.id == proposal.id }
            if accept { notice = proposal.handoff ? .handoffApproved : .botCreated }
        } catch {
            guard asked == scope else { return }
            failure = .answer(error.localizedDescription)
        }
        answering = nil
        await refresh()
    }
}
