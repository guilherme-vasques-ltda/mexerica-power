import Foundation
import Observation

@Observable
@MainActor
final class NoticeSilenceModel {
    enum Failure { case load, save }

    typealias Send = (_ choice: NoticeSilence.Choice?) async throws -> JSONValue?

    /// Nil until the server answers; an older one has no such route and the row stays hidden.
    private(set) var silence: NoticeSilence?
    private(set) var failure: Failure?
    private(set) var saving = false
    private var generation = 0

    func load(now: Date = .now, send: Send) async {
        generation += 1
        let mine = generation
        silence = nil
        failure = nil
        do {
            let answer = NoticeSilence.parse(try await send(nil)).active(at: now)
            if mine == generation { silence = answer }
        } catch is MissingRoute {
        } catch {
            if mine == generation, !Task.isCancelled { failure = .load }
        }
    }

    /// What is in force after the change, or nil when it was not saved and the previous one stays.
    func choose(_ choice: NoticeSilence.Choice, now: Date = .now, send: Send) async -> NoticeSilence? {
        guard !saving else { return nil }
        let mine = generation
        saving = true
        failure = nil
        defer { saving = false }
        do {
            let answer = NoticeSilence.parse(try await send(choice)).active(at: now)
            guard mine == generation else { return nil }
            silence = answer
            return answer
        } catch {
            if mine == generation { failure = .save }
            return nil
        }
    }

    func refresh(now: Date = .now) { silence = silence?.active(at: now) }

    struct MissingRoute: Error {}
}
