import Foundation
import Observation

/// What the Vault screen keeps about the Vault password (MEP-1017): only whether the server offers it,
/// whether it is set and whether this iPhone holds the Vault key. Typed passwords stay in the view that
/// asked for them, and the Vault key's private half never lands here.
@MainActor
@Observable
final class VaultPasswordModel {
    private(set) var status = VaultPasswordService.Status()
    private(set) var busy = false
    var failure: String?

    @ObservationIgnored private var service: VaultPasswordService?
    @ObservationIgnored private var lastSync: Date?
    private static let syncEvery: TimeInterval = 15 * 60

    func attach(_ service: VaultPasswordService) {
        if self.service == nil { self.service = service }
    }

    func load() async {
        guard let service else { return }
        status = (try? await service.status()) ?? status
    }

    /// On open, and again after a while: a pass with nothing to do reads no key.
    func syncOnOpen() async {
        guard let service, status.unlockedHere, Date().timeIntervalSince(lastSync ?? .distantPast) > Self.syncEvery else { return }
        lastSync = Date()
        try? await service.sync()
        await load()
    }

    /// Types the password: joins the Vault, or trusts the Vault key on an iPhone already in it.
    func unlock(_ secret: String) async -> Bool {
        await run { try await $0.unlock(secret) }
    }

    func create(_ kind: VaultPasswordCrypto.Kind, secret: String, fresh: Bool) async -> Bool {
        await run { try await $0.create(kind, secret: secret, fresh: fresh) }
    }

    func newRecoveryKey() -> String { VaultPasswordCrypto.newRecoveryKey() }

    private func run(_ work: (VaultPasswordService) async throws -> Bool) async -> Bool {
        guard let service, !busy else { return false }
        busy = true
        failure = nil
        defer { busy = false }
        do {
            // A pass that did not go through leaves the next one due.
            lastSync = try await work(service) ? Date() : nil
            await load()
            return true
        } catch VaultDeviceKey.Failure.cancelled {
            return false
        } catch {
            failure = Self.message(error)
            return false
        }
    }

    /// The copy for a failure; the server's own code where the app has copy for it.
    static func message(_ error: Error) -> String {
        if error is VaultPasswordCrypto.OutOfRange {
            return String(localized: "This Vault password uses settings this app does not accept. Nothing was changed.")
        }
        return error.localizedDescription
    }
}
