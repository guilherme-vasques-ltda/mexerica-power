import Foundation
import Observation

/// Messages read before the ones a session keeps, for display only: what the app writes back never includes them.
struct EarlierMessages<Message: Identifiable & Equatable>: Equatable where Message.ID == String {
    var first = 0
    var messages: [Message] = []

    /// Whether these run up to `base`, the position of the session's first message, with no gap.
    func reaches(_ base: Int) -> Bool { !messages.isEmpty && base > first && base <= first + messages.count }

    func shown(_ tail: [Message], base: Int) -> [Message] {
        guard reaches(base) else { return tail }
        let ids = Set(tail.map(\.id))
        return messages.prefix(base - first).filter { !ids.contains($0.id) } + tail
    }

    /// Keeps what the session shows now, so messages it lets go as new ones arrive stay in place.
    func following(_ tail: [Message], base: Int) -> Self {
        reaches(base) ? Self(first: first, messages: Array(messages.prefix(base - first)) + tail) : Self()
    }
}

enum Reached { case found, gone, failed }

/// Reads back from a session's first message until a message is there.
@Observable
final class EarlierTranscript<Message: Identifiable & Equatable> where Message.ID == String {
    typealias Page = (_ before: Int, _ limit: Int) async throws -> (messages: [Message], first: Int)

    private(set) var kept = EarlierMessages<Message>()
    @ObservationIgnored private let page: Page
    /// Between looks for a message newer than what the session holds.
    @ObservationIgnored private let pause: () async -> Void

    init(page: @escaping Page, pause: @escaping () async -> Void = { try? await Task.sleep(for: .milliseconds(500)) }) {
        self.page = page
        self.pause = pause
    }

    func follow(_ tail: [Message], base: Int) {
        guard !kept.messages.isEmpty else { return }
        let next = kept.following(tail, base: base)
        if next != kept { kept = next }
    }

    /// Nil when cancelled.
    func reach(_ target: MessageTarget, tail: () -> [Message], base: () -> Int) async -> Reached? {
        let limit = 500, context = 20
        var waits = 10
        while !Task.isCancelled {
            follow(tail(), base: base())
            if kept.shown(tail(), base: base()).contains(where: { $0.id == target.messageId }) { return .found }
            let first = kept.reaches(base()) ? kept.first : base()
            if target.index >= first {
                // The session may still be reading its newest messages.
                guard waits > 0 else { return .gone }
                waits -= 1
                await pause()
                continue
            }
            guard first > 0 else { return .gone }
            let read: (messages: [Message], first: Int)
            do { read = try await page(first, min(first - target.index + context, limit)) }
            catch { return Task.isCancelled ? nil : .failed }
            guard !Task.isCancelled else { return nil }
            guard !read.messages.isEmpty, read.first < first else { return .gone }
            follow(tail(), base: base())
            // The conversation moved on while this page was read: ask again from where it starts now.
            let start = kept.reaches(base()) ? kept.first : base()
            guard start == first else { continue }
            kept = EarlierMessages(first: read.first, messages: read.messages + (kept.reaches(base()) ? kept.messages : tail()))
        }
        return nil
    }
}
