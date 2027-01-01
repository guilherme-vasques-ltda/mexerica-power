import Foundation
import Observation

/// A refusal, or a connection that failed (`status` 0), from the server or the file store.
struct DeliveryFailure: Error, Equatable {
    let status: Int
    var code: String?
    /// The request never left this device.
    var neverLeft = false

    static let lost = DeliveryFailure(status: 0)

    init(status: Int, code: String? = nil, neverLeft: Bool = false) {
        self.status = status
        self.code = code
        self.neverLeft = neverLeft
    }

    init(_ error: Error) {
        switch error {
        case let failure as DeliveryFailure: self = failure
        case let error as URLError: self.init(status: 0, neverLeft: Self.unsent.contains(error.code))
        case is CocoaError: self.init(status: 400, code: "file_unreadable")
        default: self = .lost
        }
    }

    private static let unsent: Set<URLError.Code> = [
        .notConnectedToInternet, .cannotFindHost, .cannotConnectToHost, .dnsLookupFailed, .dataNotAllowed, .internationalRoamingOff,
    ]

    /// Whether the same request may work later without its person sending it again: new Terms are accepted on their own screen.
    var passing: Bool { status == 0 || status >= 500 || [408, 425, 429].contains(status) || ["send_in_progress", "legal_consent_required"].contains(code) }
    var mayHaveArrived: Bool { !neverLeft && (status == 0 || status >= 500 || code == "send_in_progress") }
    /// The server stopped offering this since it was last asked.
    var unavailable: Bool { code == "send_once_unavailable" || code == "resumable_upload_disabled" }
}

/// Delivers what the outbox holds (MEP-725): in order within each conversation, one at a time,
/// again with the same id until the server says it took the message. One that only its person can
/// send again stays, and does not hold the ones behind it.
@Observable
final class OfflineSender {
    struct Ports {
        /// Whether the server takes each message once however many times it arrives.
        var available: () async -> Bool
        /// Sends the files, and answers with what the message says of them.
        var upload: (KeptSend, Progress) async throws -> JSONValue
        /// Returns once the server has the message.
        var post: (KeptSend, JSONValue) async throws -> Void
        var online: () -> Bool
        var failure: (Error) -> DeliveryFailure = { DeliveryFailure($0) }
        var delivered: (KeptSend) -> Void = { _ in }
        var now: () -> Date = { .now }
        var sleep: (TimeInterval) async -> Void = { try? await Task.sleep(nanoseconds: UInt64($0 * 1_000_000_000)) }
    }

    static let tooOld: TimeInterval = 24 * 60 * 60

    let outbox: OfflineOutbox
    /// Only the open team's messages go out by themselves.
    var team: String?
    /// False once the server says it cannot take them: they stay, and only Cancel works.
    var available = true
    private(set) var progress: [String: Progress] = [:]
    /// Messages a chat is sending itself right now; their copies wait for how that ends.
    private(set) var live: Set<String> = []

    @ObservationIgnored private let ports: Ports
    @ObservationIgnored private var workers: [String: Task<Void, Never>] = [:]
    @ObservationIgnored private var waits: [String: Task<Void, Never>] = [:]
    @ObservationIgnored private var jobs: [String: Task<Void, Error>] = [:]
    @ObservationIgnored private var asked: Set<String> = []

    init(outbox: OfflineOutbox, ports: Ports) {
        self.outbox = outbox
        self.ports = ports
    }

    /// What the strip shows of a conversation, or of the conversations not started yet.
    func shown(team: String, session: String?) -> [KeptSend] {
        outbox.items.filter { send in
            !live.contains(send.id) && send.teamId == team && (session.map { $0 == send.sessionId } ?? send.isFirst)
        }
    }

    func needsPerson(_ send: KeptSend) -> Bool { !available || send.state == .failed || isOld(send) }

    /// A new message goes behind what still waits to leave by itself.
    func waits(in session: String) -> Bool {
        outbox.waiting(in: session).contains { !live.contains($0.id) && !needsPerson($0) }
    }

    private func isOld(_ send: KeptSend) -> Bool { ports.now().timeIntervalSince(send.keptAt) > Self.tooOld }

    // MARK: - A send the chat makes itself

    func keep(_ send: KeptSend, files: [(name: String, source: OfflineOutbox.Source)]) throws {
        try outbox.keep(send, files: files)
        live.insert(send.id)
    }

    /// The server has it: the copy goes, and what waits behind it no longer starts the conversation.
    func accepted(_ id: String) {
        live.remove(id)
        guard let send = outbox[id] else { return }
        outbox.remove(id)
        for next in outbox.waiting(in: send.sessionId) { outbox.update(next.id) { $0.creation = nil } }
    }

    /// The chat could not confirm it: from here on it leaves by itself.
    func release(_ id: String, state: KeptSend.State = .offline) {
        guard live.remove(id) != nil, let send = outbox.update(id, { $0.state = state }) else { return }
        work(on: send.sessionId)
    }

    /// The chat took the message back, or the server refused it and the chat says why.
    func discard(_ id: String) {
        guard live.remove(id) != nil else { return }
        outbox.remove(id)
    }

    // MARK: - What its person does

    func cancel(_ id: String) {
        outbox.remove(id)
        jobs[id]?.cancel()
    }

    func tryNow(_ id: String) {
        guard let send = outbox.update(id, { send in
            if send.state == .failed { send.state = .offline }
            send.keptAt = ports.now()
        }) else { return }
        asked.insert(id)
        work(on: send.sessionId)
    }

    // MARK: - Delivery

    func kick() {
        for session in Set(outbox.items.filter { $0.teamId == team }.map(\.sessionId)) { work(on: session) }
    }

    /// Stops everything without touching what is kept.
    func halt() {
        (Array(workers.values) + Array(waits.values)).forEach { $0.cancel() }
        jobs.values.forEach { $0.cancel() }
        workers = [:]; waits = [:]; jobs = [:]; progress = [:]; live = []; asked = []
        team = nil
    }

    func settled() async {
        while let worker = workers.values.first { await worker.value }
    }

    private func work(on session: String) {
        guard workers[session] == nil else { waits[session]?.cancel(); return }
        workers[session] = Task { [weak self] in await self?.drain(session) }
    }

    private enum Outcome { case next, later, stop }

    private func drain(_ session: String) async {
        var tries = 0
        while !Task.isCancelled, let send = outbox.waiting(in: session).first(where: { $0.state != .failed }), !live.contains(send.id) {
            let wanted = asked.remove(send.id) != nil
            guard wanted || send.teamId == team && ports.online() else { break }
            let outcome = await deliver(send)
            guard !Task.isCancelled else { return }
            if outcome == .stop { break }
            if outcome == .next { tries = 0; continue }
            let pause = min(60, 2 * pow(2, Double(min(tries, 5))))
            let sleep = ports.sleep
            let wait = Task { await sleep(pause) }
            waits[session] = wait
            await wait.value
            guard !Task.isCancelled else { return }
            waits[session] = nil
            tries = wait.isCancelled ? 0 : tries + 1
        }
        if !Task.isCancelled { workers[session] = nil }
    }

    private func deliver(_ send: KeptSend) async -> Outcome {
        guard !isOld(send) else { return refuse(send) }
        available = await ports.available()
        guard available else { return .stop }
        let job = Task { try await self.attempt(send) }
        jobs[send.id] = job
        let result = await withTaskCancellationHandler { await job.result } onCancel: { job.cancel() }
        guard !Task.isCancelled else { return .stop }
        jobs[send.id] = nil
        progress[send.id] = nil
        guard case .failure(let error) = result, outbox[send.id] != nil else { return .next }
        let failure = ports.failure(error)
        if failure.unavailable { available = false; return .stop }
        // A signed-out account waits for the sign-in, which starts this again.
        if failure.status == 401 { return .stop }
        return failure.passing ? .later : refuse(send)
    }

    private func attempt(_ send: KeptSend) async throws {
        var attachment: JSONValue?
        if !send.files.isEmpty {
            let progress = Progress(totalUnitCount: 0)
            self.progress[send.id] = progress
            attachment = try await ports.upload(send, progress)
        }
        try Task.checkCancellation()
        // Written before it goes: the app may close before the answer comes.
        guard let current = outbox.update(send.id, { $0.state = .unconfirmed }) else { return }
        do {
            try await ports.post(current, current.body(attachment: attachment))
        } catch {
            if !Task.isCancelled, !ports.failure(error).mayHaveArrived { outbox.update(send.id) { $0.state = send.state } }
            throw error
        }
        try Task.checkCancellation()
        accepted(send.id)
        ports.delivered(current)
    }

    private func refuse(_ send: KeptSend) -> Outcome {
        outbox.update(send.id) { $0.state = .failed }
        return .next
    }
}
