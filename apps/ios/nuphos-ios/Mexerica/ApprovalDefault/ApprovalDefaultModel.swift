import Foundation
import Observation

/// One per signed-in store: what the server announced, the notice once, and every pick made anywhere (MEP-1429).
@MainActor
@Observable
final class ApprovalDefaultModel {
    private(set) var guarded = false
    var noticeDue = false
    /// The mode new conversations start in.
    private(set) var mode: PermissionMode
    @ObservationIgnored private let storage: ApprovalStorage
    @ObservationIgnored private let keys: ApprovalDefault.Keys
    @ObservationIgnored private let capabilities: () async throws -> Data

    init(storage: ApprovalStorage, keys: ApprovalDefault.Keys, capabilities: @escaping () async throws -> Data) {
        self.storage = storage
        self.keys = keys
        self.capabilities = capabilities
        mode = ApprovalDefault.resolve(storage, keys, guarded: false)
    }

    /// Asks the server; no answer counts as no check.
    func revalidate() async -> Bool {
        let answer = ApprovalDefault.offered(try? await capabilities())
        guarded = answer
        refresh()
        return answer
    }

    /// The first read for a store: the server, then the notice once.
    func load() async {
        _ = await revalidate()
        if ApprovalDefault.takeNotice(storage, keys, guarded: guarded) { noticeDue = true }
        refresh()
    }

    /// A pick from Settings or the home composer; it applies here even if it cannot be saved.
    func pick(_ picked: PermissionMode) {
        storage.set(picked.rawValue, forKey: keys.mode)
        mode = picked
    }

    func confirm() async -> PermissionMode {
        await ApprovalDefault.confirm(storage, keys) { await self.revalidate() }
    }

    private func refresh() {
        mode = ApprovalDefault.resolve(storage, keys, guarded: guarded)
    }
}
