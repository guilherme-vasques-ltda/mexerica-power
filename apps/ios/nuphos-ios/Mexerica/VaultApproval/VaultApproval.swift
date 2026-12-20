import CryptoKit
import Foundation

/// The answer to a Vault device proof (MEP-539), byte for byte the server's `proofAnswer`
/// (`apps/backend/src/mexerica/vault-approval/proof.ts`): HMAC-SHA256 keyed by X25519 of this
/// device's private key and the challenge's ephemeral key, over length-prefixed fields.
enum VaultProof {
    private static let label = "mexerica-vault-proof-v1"

    static func answer(
        _ privateKey: Curve25519.KeyAgreement.PrivateKey, ephemeral: String, nonce: String,
        userId: String, challengeId: String, deviceId: String
    ) throws -> String {
        guard let ephemeral = Data(base64Encoded: ephemeral), let nonce = Data(base64Encoded: nonce) else {
            throw NuphosAPI.Failure.invalidResponse
        }
        let shared = try privateKey.sharedSecretFromKeyAgreement(with: .init(rawRepresentation: ephemeral))
        let key = shared.withUnsafeBytes { SymmetricKey(data: Data($0)) }
        var message = Data()
        for field in [Data(label.utf8), Data(userId.utf8), Data(challengeId.utf8), Data(deviceId.utf8), nonce] {
            withUnsafeBytes(of: UInt32(field.count).bigEndian) { message.append(contentsOf: $0) }
            message.append(field)
        }
        return Data(HMAC<SHA256>.authenticationCode(for: message, using: key)).base64EncodedString()
    }
}

/// The routes a Vault device proof uses (MEP-539); `VaultApprovalAPI` wires the real ones, tests fake them.
protocol VaultApprovalRoutes {
    func challenge(_ deviceId: String) async throws -> VaultApprovalAPI.Challenge
    func prove(challengeId: String, answer: String) async throws -> String
    func approve(_ deviceId: String) async throws
    /// Nil when the server answered 204 (no `vaultApproval`), else whether the device's session was ended.
    func remove(_ deviceId: String) async throws -> Bool?
}

/// The `/vault` routes the device proof adds (`apps/backend/src/mexerica/vault-approval/routes.ts`), and removal with its answer.
struct VaultApprovalAPI: VaultApprovalRoutes {
    struct Challenge: Decodable, Equatable {
        let challengeId: String
        let ephemeral: String
        let nonce: String
        var expiresAt: String?
    }

    let token: String

    func challenge(_ deviceId: String) async throws -> Challenge {
        try await ConnectorsAPI.send("POST", "vault/devices/\(deviceId)/challenge", token: token, body: ConnectorsAPI.Empty())
    }

    func prove(challengeId: String, answer: String) async throws -> String {
        struct Body: Encodable { let challengeId: String; let answer: String }
        struct Reply: Decodable { let deviceId: String }
        let reply: Reply = try await ConnectorsAPI.send(
            "POST", "vault/devices/proof", token: token, body: Body(challengeId: challengeId, answer: answer)
        )
        return reply.deviceId
    }

    func approve(_ deviceId: String) async throws {
        try await VaultAPI.approve(token: token, deviceId: deviceId)
    }

    func remove(_ deviceId: String) async throws -> Bool? {
        try Self.sessionEnded(try await ConnectorsAPI.raw("DELETE", "vault/devices/\(deviceId)", token: token, body: ConnectorsAPI.Empty?.none, timeout: 30))
    }

    /// A removal's answer: empty (204) from a server without `vaultApproval`, else `{ sessionEnded }`.
    static func sessionEnded(_ data: Data) throws -> Bool? {
        struct Reply: Decodable { let sessionEnded: Bool? }
        guard !data.isEmpty else { return nil }
        do { return try JSONDecoder().decode(Reply.self, from: data).sessionEnded } catch { throw NuphosAPI.Failure.invalidResponse }
    }
}

/// What a removal tells the person (MEP-539); `.old` is a server without `vaultApproval`, which keeps today's text.
enum VaultRemoval: Equatable {
    case old, thisDevice, sessionEnded, sessionKept

    init(sessionEnded: Bool?, itself: Bool) {
        switch (sessionEnded, itself) {
        case (nil, _): self = .old
        case (_, true): self = .thisDevice
        case (true?, false): self = .sessionEnded
        case (false?, false): self = .sessionKept
        }
    }

    func text(name: String) -> String? {
        switch self {
        case .old: nil
        case .thisDevice: String(localized: "This device left the Vault. You are still signed in to this account.")
        case .sessionEnded: String(localized: "\(name) left the Vault and its session was ended. If it was signed in some other way, end those sessions in Signed-in devices.")
        case .sessionKept: String(localized: "\(name) left the Vault, but its session was not ended. If it was lost or stolen, end its session in Signed-in devices.")
        }
    }
}

/// Approves and removes Vault devices (MEP-539). On a server that announces `vaultApproval: 2`, a
/// 403 `vault_approver_required` means this sign-in is not tied to an enrolled device: if this
/// iPhone is enrolled here, it proves it holds its key and tries once more. Elsewhere nothing
/// changes. A server error is thrown as it came, for the screen to show.
struct VaultApprover {
    static let approverRequired = "vault_approver_required"

    let routes: VaultApprovalRoutes
    let userId: String
    /// The server's `vaultApproval` from `/mexerica-vault/capabilities`, nil when absent.
    let approvalVersion: () async -> Int?
    /// This iPhone's device id when it is enrolled in the vault, else nil.
    let enrolledDevice: () -> String?
    /// This iPhone's private key; asks for Face ID, Touch ID or the passcode.
    let privateKey: () async throws -> Curve25519.KeyAgreement.PrivateKey

    func approve(_ deviceId: String) async throws {
        try await withProof { try await routes.approve(deviceId) }
    }

    func remove(_ deviceId: String) async throws -> VaultRemoval {
        let itself = deviceId == enrolledDevice()
        return VaultRemoval(sessionEnded: try await withProof { try await routes.remove(deviceId) }, itself: itself)
    }

    private func withProof<T>(_ action: () async throws -> T) async throws -> T {
        do {
            return try await action()
        } catch let refused as NuphosAPI.Failure {
            guard case .http(403, _, let code) = refused, code == Self.approverRequired, let mine = enrolledDevice(),
                  await approvalVersion() == 2 else { throw refused }
            let challenge = try await routes.challenge(mine)
            let answer = try VaultProof.answer(
                try await privateKey(), ephemeral: challenge.ephemeral, nonce: challenge.nonce,
                userId: userId, challengeId: challenge.challengeId, deviceId: mine
            )
            _ = try await routes.prove(challengeId: challenge.challengeId, answer: answer)
            return try await action()
        }
    }
}
