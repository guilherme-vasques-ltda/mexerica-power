import CryptoKit
import Foundation
import Observation

/// Where this iPhone keeps its Vault key, as starting the Vault again sees it.
protocol RestartKeys {
    /// Drops this iPhone's earlier Vault key and the devices it trusted.
    func forgetOld()
    /// Keeps `key` for `deviceId` where this iPhone keeps its Vault key.
    func keep(deviceId: String, key: Curve25519.KeyAgreement.PrivateKey) throws
}

/// Starting the Vault again from this iPhone (MEP-731), as Desktop and the CLI do: the person accepts what it
/// means, proves who they are with a fresh challenge, and this iPhone makes a new X25519 key, sends only its
/// public half, and keeps the private half where the Vault key lives. The earlier key and trust are dropped
/// only after the server answered 201; a failure before that leaves this iPhone as it was.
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

    /// Makes the new key and sends its public half; this iPhone keeps it only once the server said 201.
    func finish() async throws {
        guard case .ready(let receipt) = stage else { return }
        let key = Curve25519.KeyAgreement.PrivateKey()
        let restarted: VaultRestart.Restarted
        do {
            restarted = try await routes.restart(
                receipt: receipt, name: deviceName, publicKey: key.publicKey.rawRepresentation.base64EncodedString(), endOtherSessions: endOtherSessions
            )
        } catch {
            if case NuphosAPI.Failure.http(_, _, let code?) = error, Self.startOver.contains(code) { stage = .method }
            throw error
        }
        keys.forgetOld()
        pendingKey = key
        stage = .keeping(generation: restarted.generation, sessionsEnded: restarted.sessionsEnded, deviceId: restarted.device.id)
        try keep()
    }

    /// Keeps the new key; called again if keeping it failed the first time.
    func keep() throws {
        guard case .keeping(let generation, let sessionsEnded, let deviceId) = stage, let key = pendingKey else { return }
        try keys.keep(deviceId: deviceId, key: key)
        pendingKey = nil
        stage = .done(generation: generation, sessionsEnded: sessionsEnded)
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
struct PhoneRestartKeys: RestartKeys {
    let userId: String
    let trust: VaultTrust

    func forgetOld() {
        VaultDeviceKey.delete(for: userId)
        trust.forgetAll()
    }

    func keep(deviceId: String, key: Curve25519.KeyAgreement.PrivateKey) throws {
        try VaultDeviceKey.save(key, deviceId: deviceId, for: userId)
    }
}
