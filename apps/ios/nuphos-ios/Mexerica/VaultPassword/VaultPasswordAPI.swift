import CryptoKit
import Foundation

/// The server's Vault password record (MEP-1017), as `GET /mexerica-vault/password` answers it.
struct VaultPasswordRecord: Codable, Equatable, Sendable {
    struct Endorsement: Codable, Equatable, Sendable {
        let deviceId: String
        let mac: String
    }

    let id: String
    var version = 1
    let kind: VaultPasswordCrypto.Kind
    let kdf: VaultPasswordCrypto.Kdf
    let salt: String
    let publicKey: String
    let sealed: String
    let endorsements: [Endorsement]

    func binding(userId: String) -> VaultPasswordCrypto.Binding {
        .init(userId: userId, kind: kind, kdf: kdf, salt: salt, publicKey: publicKey)
    }
}

/// What `PUT /mexerica-vault/password` writes; `previous` is sent as null for the first one.
struct VaultPasswordWrite: Encodable, Equatable, Sendable {
    let kind: VaultPasswordCrypto.Kind
    let kdf: VaultPasswordCrypto.Kdf
    let salt: String
    let publicKey: String
    let sealed: String
    let previous: String?
    let endorsements: [VaultPasswordRecord.Endorsement]
    /// What a new Vault key takes over from the old one; not sent otherwise, as an older server refuses it.
    var taken: VaultPasswordOldWraps?

    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(kind, forKey: .kind)
        try c.encode(kdf, forKey: .kdf)
        try c.encode(salt, forKey: .salt)
        try c.encode(publicKey, forKey: .publicKey)
        try c.encode(sealed, forKey: .sealed)
        try c.encode(previous, forKey: .previous)
        try c.encode(endorsements, forKey: .endorsements)
        try c.encodeIfPresent(taken?.wraps, forKey: .wraps)
        try c.encodeIfPresent(taken?.unopened, forKey: .unopened)
    }

    enum CodingKeys: String, CodingKey { case kind, kdf, salt, publicKey, sealed, previous, endorsements, wraps, unopened }
}

/// The old Vault key's wraps, as they go with a new one.
struct VaultPasswordOldWraps: Equatable, Sendable {
    struct Ref: Encodable, Equatable, Sendable {
        let target: String
        let ref: String
        let revision: String
    }

    var wraps: [VaultPasswordWrap] = []
    /// The ones the old key does not open.
    var unopened: [Ref] = []
}

/// An item or entry key wrapped for the Vault key.
struct VaultPasswordWrap: Codable, Equatable, Sendable {
    let target: String
    let ref: String
    let revision: String
    let wrapped: String
    var stale: Bool?

    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(target, forKey: .target)
        try c.encode(ref, forKey: .ref)
        try c.encode(revision, forKey: .revision)
        try c.encode(wrapped, forKey: .wrapped)
    }

    enum CodingKeys: String, CodingKey { case target, ref, revision, wrapped, stale }
}

/// The Vault password routes as the service uses them; `VaultPasswordAPI` wires the real ones, tests fake them.
protocol VaultPasswordRoutes: Sendable {
    /// Whether the server announces `vaultPassword: 1`; absent, the app keeps approval by another device only.
    func available() async -> Bool
    /// Whether the server takes the old wraps in the same write as a new Vault key.
    func takesWraps() async -> Bool
    func record() async throws -> VaultPasswordRecord?
    func put(_ write: VaultPasswordWrite) async throws -> VaultPasswordRecord
    func endorse(publicKey: String, deviceId: String, mac: String) async throws
    func challenge(_ deviceId: String) async throws -> VaultApprovalAPI.Challenge
    func enroll(challengeId: String, answer: String, endorsement: String) async throws
    func wraps() async throws -> [VaultPasswordWrap]
    func putWraps(publicKey: String, wraps: [VaultPasswordWrap]) async throws
}

/// `/mexerica-vault/password` (`apps/backend/src/mexerica/vault-password/routes.ts`). A write the server
/// refuses with `vault_password_holder_required` until this sign-in is tied to this iPhone proves this
/// iPhone's own device key once (`/holder/challenge`, `/holder/proof`) and is asked again, exactly once.
struct VaultPasswordAPI: VaultPasswordRoutes {
    nonisolated static let holderRequired = "vault_password_holder_required"
    nonisolated static let base = "mexerica-vault/password"

    /// One call: method, path under `base` ("" for the base), JSON body; answers the response body.
    typealias Call = @Sendable (_ method: String, _ path: String, _ body: (any Encodable & Sendable)?) async throws -> Data

    let call: Call
    let capabilities: @Sendable () async -> Data?
    let userId: String
    /// This iPhone's device id and its own private key, for the holder proof.
    let device: @Sendable () async throws -> (deviceId: String, privateKey: Curve25519.KeyAgreement.PrivateKey)

    private struct Body: Encodable {
        let value: any Encodable
        func encode(to encoder: Encoder) throws { try value.encode(to: encoder) }
    }

    static func live(token: String, userId: String,
                     device: @escaping @Sendable () async throws -> (deviceId: String, privateKey: Curve25519.KeyAgreement.PrivateKey)) -> VaultPasswordAPI {
        VaultPasswordAPI(
            call: { method, path, body in
                try await ConnectorsAPI.raw(method, base + path, token: token, body: body.map { Body(value: $0) })
            },
            capabilities: { try? await ConnectorsAPI.raw("GET", "mexerica-vault/capabilities", token: token, body: ConnectorsAPI.Empty?.none) },
            userId: userId, device: device
        )
    }

    private func json<T: Decodable>(_ method: String, _ path: String, _ body: (any Encodable & Sendable)? = nil) async throws -> T {
        let data = try await call(method, path, body)
        do { return try JSONDecoder().decode(T.self, from: data) } catch { throw NuphosAPI.Failure.invalidResponse }
    }

    /// Ties this sign-in to this iPhone by answering a challenge with its own device key.
    private func proveHolder() async throws {
        struct Ask: Encodable, Sendable { let deviceId: String }
        struct Answer: Encodable, Sendable { let challengeId: String; let answer: String }
        let mine = try await device()
        let challenge: VaultApprovalAPI.Challenge = try await json("POST", "/holder/challenge", Ask(deviceId: mine.deviceId))
        let answer = try VaultProof.answer(
            mine.privateKey, ephemeral: challenge.ephemeral, nonce: challenge.nonce,
            userId: userId, challengeId: challenge.challengeId, deviceId: mine.deviceId
        )
        _ = try await call("POST", "/holder/proof", Answer(challengeId: challenge.challengeId, answer: answer))
    }

    private func asHolder<T>(_ act: () async throws -> T) async throws -> T {
        do {
            return try await act()
        } catch let refused as NuphosAPI.Failure {
            guard case .http(_, _, let code) = refused, code == Self.holderRequired else { throw refused }
            try await proveHolder()
            return try await act()
        }
    }

    private struct Offered: Decodable {
        let vaultPassword: Int?
        let vaultPasswordWraps: Int?
    }

    private func offered() async -> Offered? {
        guard let data = await capabilities() else { return nil }
        return try? JSONDecoder().decode(Offered.self, from: data)
    }

    func available() async -> Bool { await offered()?.vaultPassword == 1 }

    func takesWraps() async -> Bool { await offered()?.vaultPasswordWraps == 1 }

    func record() async throws -> VaultPasswordRecord? {
        struct Reply: Decodable { let password: VaultPasswordRecord? }
        let reply: Reply = try await json("GET", "")
        return reply.password
    }

    func put(_ write: VaultPasswordWrite) async throws -> VaultPasswordRecord {
        struct Reply: Decodable { let password: VaultPasswordRecord }
        let data = try await asHolder { try await call("PUT", "", write) }
        do { return try JSONDecoder().decode(Reply.self, from: data).password } catch { throw NuphosAPI.Failure.invalidResponse }
    }

    func endorse(publicKey: String, deviceId: String, mac: String) async throws {
        struct Body: Encodable, Sendable { let publicKey: String; let deviceId: String; let mac: String }
        try await asHolder { _ = try await call("POST", "/endorsements", Body(publicKey: publicKey, deviceId: deviceId, mac: mac)) }
    }

    func challenge(_ deviceId: String) async throws -> VaultApprovalAPI.Challenge {
        struct Body: Encodable, Sendable { let deviceId: String }
        return try await json("POST", "/challenge", Body(deviceId: deviceId))
    }

    func enroll(challengeId: String, answer: String, endorsement: String) async throws {
        struct Body: Encodable, Sendable { let challengeId: String; let answer: String; let endorsement: String }
        _ = try await call("POST", "/enroll", Body(challengeId: challengeId, answer: answer, endorsement: endorsement))
    }

    func wraps() async throws -> [VaultPasswordWrap] {
        struct Reply: Decodable { let wraps: [VaultPasswordWrap] }
        let reply: Reply = try await json("GET", "/wraps")
        return reply.wraps
    }

    /// In batches of 200, as the server takes them; a refused batch (a conflict) stops here and the next sync tries again.
    func putWraps(publicKey: String, wraps: [VaultPasswordWrap]) async throws {
        struct Body: Encodable, Sendable { let publicKey: String; let wraps: [VaultPasswordWrap] }
        for at in stride(from: 0, to: wraps.count, by: 200) {
            let batch = Array(wraps[at..<min(at + 200, wraps.count)])
            try await asHolder { _ = try await call("PUT", "/wraps", Body(publicKey: publicKey, wraps: batch)) }
        }
    }
}
