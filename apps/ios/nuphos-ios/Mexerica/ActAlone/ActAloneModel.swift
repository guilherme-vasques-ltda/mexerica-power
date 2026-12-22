import Foundation
import Observation

/// `changed`: something else changed it since, so nothing was touched. `gone`: no longer kept.
enum ActionState: Sendable { case done, undone, changed, gone }

@MainActor protocol ActAloneSource {
    func offered() async throws -> Bool
    func settings() async throws -> AloneSettings
    func turnOff(_ off: Bool) async throws -> AloneSettings
    func askFirst(_ kind: AloneKind, _ ask: Bool) async throws -> AloneSettings
    func state(_ id: String) async throws -> ActionState
    func undo(_ id: String) async throws -> ActionState
    func changes(since: Date, cursor: String?) async throws -> AlonePage
}

/// One action's undo, shared by the chat line and the changes list.
@MainActor @Observable final class UndoModel {
    enum Phase { case loading, done, busy, undone, changed, failed, gone }
    enum Asking { case offered, busy, saved, failed }

    private(set) var phase = Phase.loading
    /// Set once the person undoes it here: the moment to ask first about that kind.
    private(set) var asking: Asking?
    @ObservationIgnored private let id: String
    @ObservationIgnored private let kind: AloneKind
    @ObservationIgnored private let source: any ActAloneSource

    init(id: String, kind: AloneKind, source: any ActAloneSource) {
        self.id = id
        self.kind = kind
        self.source = source
    }

    /// The server's list already says it can be undone, so there is nothing to read.
    func offer() {
        if phase == .loading { phase = .done }
    }

    /// Reads whether it can still be undone; without an answer the line stands without a button.
    func load() async {
        guard phase == .loading, let read = try? await source.state(id), phase == .loading else { return }
        phase = Self.phase(read)
    }

    /// True when it was undone, so the caller reads again what changed.
    func undo() async -> Bool {
        guard phase == .done || phase == .failed else { return false }
        phase = .busy
        phase = (try? await source.undo(id)).map(Self.phase) ?? .failed
        if phase == .undone { asking = .offered }
        return phase == .undone
    }

    func askFirst() async {
        guard asking == .offered || asking == .failed else { return }
        asking = .busy
        asking = (try? await source.askFirst(kind, true)) == nil ? .failed : .saved
    }

    private static func phase(_ state: ActionState) -> Phase {
        switch state {
        case .done: .done
        case .undone: .undone
        case .changed: .changed
        case .gone: .gone
        }
    }
}

/// The person's choices: everything off, or asking first by kind. Changes only once the server confirms.
@MainActor @Observable final class AloneSettingsModel {
    private(set) var offered = false
    private(set) var settings: AloneSettings?
    private(set) var loadFailed = false
    private(set) var saving = false
    private(set) var saveFailed = false
    @ObservationIgnored private let source: any ActAloneSource

    init(source: any ActAloneSource) { self.source = source }

    func load() async {
        if !offered { offered = (try? await source.offered()) == true }
        guard offered else { return }
        loadFailed = false
        if let read = try? await source.settings() { settings = read } else { loadFailed = settings == nil }
    }

    func turnOff(_ off: Bool) async { await save { try await self.source.turnOff(off) } }

    func askFirst(_ kind: AloneKind, _ ask: Bool) async { await save { try await self.source.askFirst(kind, ask) } }

    private func save(_ change: () async throws -> AloneSettings) async {
        guard !saving else { return }
        saving = true
        saveFailed = false
        if let saved = try? await change() { settings = saved } else { saveFailed = true }
        saving = false
    }
}

/// What was changed in the last 30 days, newest first.
@MainActor @Observable final class AloneChangesModel {
    static let days = 30
    private(set) var entries: [AloneEntry]?
    private(set) var loading = false
    private(set) var failed = false
    private var cursor: String?
    var hasMore: Bool { entries != nil && cursor != nil }
    @ObservationIgnored private var since: Date?
    @ObservationIgnored private let source: any ActAloneSource
    @ObservationIgnored private let now: () -> Date

    init(source: any ActAloneSource, now: @escaping () -> Date = Date.init) {
        self.source = source
        self.now = now
    }

    func load() async {
        guard !loading else { return }
        loading = true
        failed = false
        let from = since ?? now().addingTimeInterval(-Double(Self.days) * 86_400)
        since = from
        if let page = try? await source.changes(since: from, cursor: cursor) {
            let known = Set((entries ?? []).map(\.id))
            entries = (entries ?? []) + page.entries.filter { !known.contains($0.id) }
            cursor = page.nextCursor
        } else {
            failed = true
        }
        loading = false
    }
}
