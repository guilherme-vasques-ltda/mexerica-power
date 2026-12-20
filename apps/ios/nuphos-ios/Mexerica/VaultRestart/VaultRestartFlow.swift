import CryptoKit
import Foundation
import Observation

/// Where this iPhone keeps its Vault key, as starting the Vault again sees it.
protocol RestartKeys {
    /// Drops the devices this iPhone trusted; `keep` already replaced the earlier key.
    func forgetOld()
    /// Keeps `key` for `deviceId` where this iPhone keeps its Vault key, in place of the earlier one.
    func keep(deviceId: String, key: Curve25519.KeyAgreement.PrivateKey) throws
    /// Holds the new key apart from the Vault key until the server confirms it; the Vault key stays as it is.
    func hold(_ key: Curve25519.KeyAgreement.PrivateKey) throws
    /// The public half of the held key, base64, or nil when none is held.
    func held() -> String?
    /// The held key, after unlocking; nil when the person did not unlock or it cannot be read.
    func heldKey() async -> Curve25519.KeyAgreement.PrivateKey?
    func dropHeld()
}

/// Starting the Vault again from this iPhone (MEP-731), as Desktop and the CLI do: the person accepts what it
/// means, proves who they are with a fresh challenge, and this iPhone makes a new X25519 key, sends only its
/// public half, and keeps the private half where the Vault key lives. The new key is held apart before it is
/// sent; the earlier key and trust are replaced only after the server answered 201. A refusal drops the held
/// key; an answer that never came keeps it, and `reconcile` finds it later in the server's devices.
@MainActor
@Observable
final class VaultRestartFlow {
    enum Stage: Equatable {
        case warning
        case method
        case proving(challengeId: String, steps: [String], browserUrl: String?, emailSent: Bool)
        case ready(receipt: String)
        /// The server started the Vault again, but this iPhone has yet to keep its new key.
        case keeping(generation: Int, sessionsEnded: Int, deviceId: String)
        case done(generation: Int, sessionsEnded: Int)

        var step: String? {
            if case .proving(_, let steps, _, _) = self { return steps.first }
            return nil
        }
    }

    static let methods = ["password", "google", "apple", "oidc"]
    static let password = "password"
    static let social = "social"
    static let emailCode = "email_code"
    static let mfa = "mfa"
    /// The challenge or its receipt is spent or expired: the person starts the proof again.
    static let startOver: Set<String> = ["vault_restart_challenge_invalid", "vault_restart_proof_invalid"]

    struct NotNow: Error {}

    private(set) var stage = Stage.warning
    /// Off only when the person unticks it: the other sessions end by default.
    var endOtherSessions = true

    @ObservationIgnored private let routes: VaultRestartRoutes
    @ObservationIgnored private let keys: RestartKeys
    @ObservationIgnored private let deviceName: String
    @ObservationIgnored private var pendingKey: Curve25519.KeyAgreement.PrivateKey?

    init(routes: VaultRestartRoutes, keys: RestartKeys, deviceName: String) {
        self.routes = routes
        self.keys = keys
        self.deviceName = deviceName
    }

    func accept() {
        if stage == .warning { stage = .method }
    }

    /// Back to choosing how to prove it, after a refused method or an expired challenge.
    func chooseAgain() {
        switch stage {
        case .proving, .ready: stage = .method
        default: break
        }
    }

    func choose(_ method: String) async throws {
        guard stage == .method, Self.methods.contains(method) else { throw NotNow() }
        let challenge = try await routes.challenge(method: method)
        stage = settled(challenge.challengeId, challenge.steps, challenge.browserUrl, emailSent: false)
    }

    func answer(password: String? = nil, mfaCode: String? = nil, emailCode: String? = nil) async throws {
        guard case .proving(let id, _, let url, let sent) = stage else { return }
        let proving = stage
        let answer = try await over(proving) { try await routes.answer(challengeId: id, password: password, mfaCode: mfaCode, emailCode: emailCode) }
        if answer.steps.isEmpty, let receipt = answer.receipt {
            stage = .ready(receipt: receipt)
        } else {
            stage = settled(id, answer.steps, url, emailSent: sent && answer.steps.contains(Self.emailCode))
        }
    }

    /// Back from the browser: an answer without fields says which steps are left.
    func returnedFromBrowser() async throws { try await answer() }

    func sendEmailCode() async throws {
        guard case .proving(let id, let steps, let url, _) = stage else { return }
        try await over(stage) { try await routes.sendEmailCode(challengeId: id) }
        stage = .proving(challengeId: id, steps: steps, browserUrl: url, emailSent: true)
    }

    /// Makes the new key, holds it apart and sends its public half; it becomes the Vault key only once the server said 201.
    func finish() async throws {
        guard case .ready(let receipt) = stage else { return }
        let key = Curve25519.KeyAgreement.PrivateKey()
        let restarted: VaultRestart.Restarted
        do {
            try keys.hold(key)
            restarted = try await routes.restart(
                receipt: receipt, name: deviceName, publicKey: key.publicKey.rawRepresentation.base64EncodedString(), endOtherSessions: endOtherSessions
            )
        } catch {
            if Self.refused(error) { keys.dropHeld() }
            if case NuphosAPI.Failure.http(_, _, let code?) = error, Self.startOver.contains(code) { stage = .method }
            throw error
        }
        pendingKey = key
        stage = .keeping(generation: restarted.generation, sessionsEnded: restarted.sessionsEnded, deviceId: restarted.device.id)
        try keep()
    }

    /// Keeps the new key; called again if keeping it failed the first time.
    func keep() throws {
        guard case .keeping(let generation, let sessionsEnded, let deviceId) = stage, let key = pendingKey else { return }
        try Self.promote(keys, deviceId: deviceId, key: key)
        pendingKey = nil
        stage = .done(generation: generation, sessionsEnded: sessionsEnded)
    }

    /// A held key whose answer never came, found in the server's devices by its exact public key.
    func reconcile() async throws -> Bool { try await Self.reconcile(routes: routes, keys: keys) }

    /// The server answered and refused: the key it was sent is not in the Vault. A gateway's 502 or 504 names
    /// no code of the server's own, so the restart may have happened behind it: the held key stays.
    static func refused(_ error: Error) -> Bool {
        guard let failure = error as? NuphosAPI.Failure else { return false }
        switch failure {
        case .invalidResponse: return false
        case .http(_, _, let code): return code != nil
        default: return true
        }
    }

    private static func promote(_ keys: RestartKeys, deviceId: String, key: Curve25519.KeyAgreement.PrivateKey) throws {
        try keys.keep(deviceId: deviceId, key: key)
        keys.dropHeld()
        keys.forgetOld()
    }

    /// With a held key and a server that announces starting again, the device enrolled with exactly that public key
    /// becomes this iPhone's; never by name or order. Without one, the held key stays until a new start replaces it.
    static func reconcile(routes: VaultRestartRoutes, keys: RestartKeys) async throws -> Bool {
        guard let publicKey = keys.held(), await routes.announced() else { return false }
        let devices = try await routes.devices()
        guard let device = devices.first(where: { $0.state == "enrolled" && $0.publicKey == publicKey }),
              let key = await keys.heldKey(), key.publicKey.rawRepresentation.base64EncodedString() == publicKey else { return false }
        try promote(keys, deviceId: device.id, key: key)
        return true
    }

    private func settled(_ id: String, _ steps: [String], _ url: String?, emailSent: Bool) -> Stage {
        steps.isEmpty ? .method : .proving(challengeId: id, steps: steps, browserUrl: url, emailSent: emailSent)
    }

    private func over<T>(_ proving: Stage, _ call: () async throws -> T) async throws -> T {
        do { return try await call() } catch {
            if case NuphosAPI.Failure.http(_, _, let code?) = error, Self.startOver.contains(code), stage == proving { stage = .method }
            throw error
        }
    }
}

/// This iPhone's Vault key in the Keychain (`VaultDeviceKey`) and the devices it trusted (`VaultTrust`).
/// The key held while starting again is kept the same way, under its own account, so holding it leaves the
/// Vault key as it is.
struct PhoneRestartKeys: RestartKeys {
    let userId: String
    let trust: VaultTrust
    /// The server this restart is for: a key held for one is never used to finish a restart on another.
    var server: String = NuphosAPI.baseURL.absoluteString

    private var heldAccount: String { Self.heldAccount(userId: userId, server: server) }

    /// The Keychain account the held key is kept under: one per person and per server.
    static func heldAccount(userId: String, server: String) -> String {
        var trimmed = server.lowercased()
        while trimmed.hasSuffix("/") { trimmed.removeLast() }
        let digest = SHA256.hash(data: Data(trimmed.utf8)).prefix(8).map { String(format: "%02x", $0) }.joined()
        return "\(userId)-restart-\(digest)"
    }

    func forgetOld() {
        trust.forgetAll()
    }

    /// Saving replaces the earlier Vault key.
    func keep(deviceId: String, key: Curve25519.KeyAgreement.PrivateKey) throws {
        try VaultDeviceKey.save(key, deviceId: deviceId, for: userId)
        VaultPasswordKey.delete(for: userId)
    }

    func hold(_ key: Curve25519.KeyAgreement.PrivateKey) throws {
        try VaultDeviceKey.save(key, deviceId: "restart", for: heldAccount)
    }

    func held() -> String? { VaultDeviceKey.meta(for: heldAccount)?.publicKey.base64EncodedString() }

    func heldKey() async -> Curve25519.KeyAgreement.PrivateKey? {
        let account = heldAccount
        return try? await Task.detached {
            try VaultDeviceKey.load(for: account, reason: String(localized: "Unlock your Vault to confirm this device."))
        }.value
    }

    func dropHeld() { VaultDeviceKey.delete(for: heldAccount) }
}
