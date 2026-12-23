import Foundation
import Observation

/// How the open pauses are read and answered; `TurnPauseAPI` asks the server, the tests stand in for it.
struct TurnPauseClient {
    var capabilities: () async -> TurnPauseCapabilities
    /// Nil when the read said nothing, such as offline: what shows stays.
    var read: () async -> [TurnPause]?
    var answer: (_ pause: TurnPause, _ action: TurnPauseAction, _ target: String?) async -> TurnPauseResult
}

/// The open pauses of one conversation or chat. The server alone says which there are: nothing is
/// kept on the device, so opening the screen again shows the same cards.
@Observable
final class TurnPauses {
    /// How long a read holds while the screen stays open and nothing happens.
    static let sessionLifetime: TimeInterval = 60
    static let chatLifetime: TimeInterval = 12

    /// What an answer led to: inside its card, or in its place once the card is gone.
    struct Outcome: Equatable {
        let pauseId: String
        let text: String
        let failed: Bool
    }

    private(set) var capabilities = TurnPauseCapabilities.off
    private(set) var items: [TurnPause] = []
    /// The answers on their way, by pause.
    private(set) var working: [String: TurnPauseAction] = [:]
    private(set) var outcome: Outcome?

    /// The outcome of a pause that has no card anymore.
    var note: Outcome? { outcome.flatMap { outcome in items.contains { $0.id == outcome.pauseId } ? nil : outcome } }

    @ObservationIgnored private let client: TurnPauseClient
    /// A chat's pauses need a server that lists them.
    @ObservationIgnored private let inChat: Bool
    @ObservationIgnored private var readAt: Date?
    @ObservationIgnored private var reading: Task<Void, Never>?
    @ObservationIgnored private var readAgain = false
    /// Bumped around each answer: a read that began before it tells of a pause since answered.
    @ObservationIgnored private var revision = 0

    init(client: TurnPauseClient, inChat: Bool) {
        self.client = client
        self.inChat = inChat
    }

    func canReassign(_ pause: TurnPause) -> Bool { capabilities.reassigns && !pause.candidates.isEmpty }

    /// Reads the pauses now. One read runs at a time; asked meanwhile, it runs once more, so
    /// what shows after this returns is never older than the call.
    func read() async {
        if let reading {
            readAgain = true
            return await reading.value
        }
        let task = Task {
            repeat {
                readAgain = false
                await readOnce()
            } while readAgain
            reading = nil
        }
        reading = task
        await task.value
    }

    /// The open screen's own tick.
    func read(olderThan lifetime: TimeInterval, now: Date = .now) async {
        guard reading == nil, readAt.map({ now.timeIntervalSince($0) >= lifetime }) ?? true else { return }
        await read()
    }

    private func readOnce() async {
        readAt = .now
        let started = revision
        let announced = await client.capabilities()
        if announced != capabilities { capabilities = announced }
        guard announced.offersCard, !inChat || announced.chats else {
            if !items.isEmpty { items = [] }
            return
        }
        // While an answer is on its way its card stays put; the read that follows it tells the rest.
        guard let read = await client.read(), started == revision, working.isEmpty else { return }
        if read != items { items = read }
    }

    /// The live frame only says when to read again.
    func hear(_ frame: JSONValue) {
        guard frame["guard"]?.stringValue == "paused" else { return }
        Task { await read() }
    }

    /// Answers a pause once: a second tap while the first is on its way does nothing.
    func answer(_ pause: TurnPause, _ action: TurnPauseAction, to target: TurnPause.Candidate? = nil) async {
        guard working[pause.id] == nil else { return }
        working[pause.id] = action
        outcome = nil
        revision += 1
        let result = await client.answer(pause, action, target?.sessionId)
        revision += 1
        if result.closes { items.removeAll { $0.id == pause.id } }
        outcome = Self.text(of: result, action, target).map { Outcome(pauseId: pause.id, text: $0, failed: result != .done) }
        working[pause.id] = nil
        await read()
    }

    func dismiss(_ note: Outcome) {
        if outcome == note { outcome = nil }
    }

    private static func text(of result: TurnPauseResult, _ action: TurnPauseAction, _ target: TurnPause.Candidate?) -> String? {
        if let failure = result.failure { return failure }
        switch action {
        case .continue: return nil
        case .cancel: return String(localized: "The task was cancelled.")
        case .reassign: return target.map { String(localized: "The task went to \($0.title).") }
        }
    }
}
