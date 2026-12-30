import Foundation
import Observation

/// One process's unsent photo drafts. Neither image data nor picker handles go to disk.
@MainActor @Observable
final class DraftPhotos {
    static let shared = DraftPhotos()

    struct Scope: Hashable {
        let identity: String
        let team: String
        let conversation: String
        fileprivate let generation: UUID
    }

    enum State: Equatable {
        case preparing, unreadable, tooLarge, ready(Data)
    }

    typealias Loader = @MainActor () async -> Data?

    struct Photo: Identifiable {
        let id: UUID
        let name: String
        fileprivate(set) var state: State
        fileprivate var load: Loader?
    }

    private let perConversation: Int
    private let totalCount: Int
    private let totalBytes: Int
    private let photoBytes: Int
    private var generation = UUID()
    private var drafts: [Scope: [Photo]] = [:]
    /// Only one original is read and decoded at a time, including across conversations.
    @ObservationIgnored private var reading: (id: UUID, task: Task<Void, Never>)?

    init(perConversation: Int = 6, totalCount: Int = 24, totalBytes: Int = 48 * 1024 * 1024, photoBytes: Int = 20_000_000) {
        self.perConversation = perConversation
        self.totalCount = totalCount
        self.totalBytes = totalBytes
        self.photoBytes = photoBytes
    }

    func scope(identity: String, team: String, conversation: String) -> Scope {
        Scope(identity: identity, team: team, conversation: conversation, generation: generation)
    }

    func isCurrent(_ scope: Scope) -> Bool { scope.generation == generation }

    func photos(in scope: Scope) -> [Photo] { drafts[scope] ?? [] }

    /// A failed or pending photo still occupies its slot until it is removed.
    func remaining(in scope: Scope) -> Int {
        guard isCurrent(scope), bytesUsed < totalBytes else { return 0 }
        return min(perConversation - photos(in: scope).count, totalCount - drafts.values.reduce(0) { $0 + $1.count })
    }

    @discardableResult
    func importPhotos(_ loaders: [Loader], in scope: Scope) -> Bool {
        let accepted = loaders.prefix(remaining(in: scope))
        guard !accepted.isEmpty else { return loaders.isEmpty }
        drafts[scope, default: []] += accepted.map {
            Photo(id: UUID(), name: "Photo", state: .preparing, load: $0)
        }
        readNext()
        return accepted.count == loaders.count
    }

    /// Used for a camera capture or a photo returned by the existing send-retry path.
    @discardableResult
    func keep(_ data: Data, name: String, id: UUID = UUID(), in scope: Scope) -> Bool {
        if photos(in: scope).contains(where: { $0.id == id }) { return true }
        guard remaining(in: scope) > 0, fits(data) else { return false }
        drafts[scope, default: []].append(Photo(id: id, name: name, state: .ready(data)))
        return true
    }

    func retry(_ id: UUID, in scope: Scope) {
        guard let index = drafts[scope]?.firstIndex(where: { $0.id == id && $0.state != .preparing && $0.load != nil }) else { return }
        drafts[scope]?[index].state = .preparing
        readNext()
    }

    func remove(_ id: UUID, in scope: Scope) {
        guard drafts[scope]?.contains(where: { $0.id == id }) == true else { return }
        drafts[scope]?.removeAll { $0.id == id }
        if drafts[scope]?.isEmpty == true { drafts[scope] = nil }
        if reading?.id == id { reading?.task.cancel() }
    }

    func discard(_ scope: Scope) {
        guard let removed = drafts.removeValue(forKey: scope) else { return }
        if removed.contains(where: { $0.id == reading?.id }) { reading?.task.cancel() }
    }

    func clear() {
        generation = UUID()
        drafts.removeAll()
        reading?.task.cancel()
    }

    /// Consume the exact photo set that was prepared. A second composer or a late
    /// completion cannot send the same photos again or skip one that is still loading.
    func consume(_ ids: [UUID], in scope: Scope) -> Bool {
        let photos = photos(in: scope)
        guard isCurrent(scope), photos.map(\.id) == ids, photos.allSatisfy({
            if case .ready = $0.state { return true }
            return false
        }) else { return false }
        drafts[scope] = nil
        return true
    }

    private var bytesUsed: Int {
        drafts.values.joined().reduce(0) { total, photo in
            if case .ready(let data) = photo.state { return total + data.count }
            return total
        }
    }

    private func fits(_ data: Data) -> Bool { data.count <= photoBytes && data.count <= totalBytes - bytesUsed }

    private func readNext() {
        guard reading == nil else { return }
        for (scope, photos) in drafts {
            guard let photo = photos.first(where: { $0.state == .preparing }), let load = photo.load else { continue }
            let id = photo.id
            reading = (id, Task { [weak self] in
                let data = Task.isCancelled ? nil : await load()
                self?.finishReading(id, in: scope, data: data)
            })
            return
        }
    }

    private func finishReading(_ id: UUID, in scope: Scope, data: Data?) {
        reading = nil
        if let index = drafts[scope]?.firstIndex(where: { $0.id == id }) {
            if let data, fits(data) {
                drafts[scope]?[index].state = .ready(data)
                drafts[scope]?[index].load = nil
            } else {
                drafts[scope]?[index].state = data == nil ? .unreadable : .tooLarge
            }
        }
        readNext()
    }
}
