import CryptoKit
import Foundation

/// The Vault password's cryptography (MEP-1017), byte for byte the server's client-contract.json
/// (`apps/backend/src/mexerica/vault-password`) and Desktop's `electron/mexerica/vault-password/crypto.ts`.
/// The password derives a key with Argon2id on this iPhone; that key seals the Vault key's private
/// half with AES-256-GCM, bound to the person, the settings, the salt and the public half. The server
/// keeps the seal and can open nothing.
nonisolated enum VaultPasswordCrypto {
    enum Kind: String, Codable, Equatable, Sendable { case password, generated }

    struct Kdf: Codable, Equatable, Sendable {
        var name = "argon2id"
        var memoryKiB: Int
        var iterations: Int
        var parallelism: Int
    }

    struct Limits: Equatable {
        let minMemoryKiB: Int
        let maxMemoryKiB: Int
        let minIterations: Int
        let maxIterations: Int
        let maxParallelism: Int
    }

    struct OutOfRange: Error {}

    struct Binding: Equatable {
        let userId: String
        let kind: Kind
        let kdf: Kdf
        let salt: String
        let publicKey: String
    }

    static let defaultKdf = Kdf(memoryKiB: 65_536, iterations: 3, parallelism: 1)
    /// What this app derives with at most: a server asking for more is refused before anything is derived.
    static let limits = Limits(minMemoryKiB: 19_456, maxMemoryKiB: 262_144, minIterations: 2, maxIterations: 10, maxParallelism: 4)
    static let minPasswordLength = 12
    static let generatedLength = 24

    private static let sealLabel = "mexerica-vault-password-v1"
    private static let endorseLabel = "mexerica-vault-endorse-v1"
    private static let alphabet = Array("ABCDEFGHIJKLMNOPQRSTUVWXYZ234567")

    private static func field(_ value: String) -> Data {
        let bytes = Data(value.utf8)
        return withUnsafeBytes(of: UInt32(bytes.count).bigEndian) { Data($0) } + bytes
    }

    static func normalize(_ kind: Kind, _ secret: String) -> String {
        switch kind {
        case .password: secret.precomposedStringWithCanonicalMapping
        case .generated: String(secret.uppercased().filter { alphabet.contains($0) })
        }
    }

    /// A key the app makes for the person: 24 characters, about 120 bits, in groups of four.
    static func newRecoveryKey(random: (Int) -> [UInt8] = { count in (0..<count).map { _ in UInt8.random(in: .min ... .max) } }) -> String {
        let chars = random(generatedLength).map { alphabet[Int($0 % 32)] }
        return stride(from: 0, to: generatedLength, by: 4).map { String(chars[$0..<$0 + 4]) }.joined(separator: "-")
    }

    static func check(_ kdf: Kdf) throws {
        guard kdf.name == "argon2id",
              (limits.minMemoryKiB...limits.maxMemoryKiB).contains(kdf.memoryKiB),
              (limits.minIterations...limits.maxIterations).contains(kdf.iterations),
              (1...limits.maxParallelism).contains(kdf.parallelism) else { throw OutOfRange() }
    }

    /// Argon2id over the normalized secret; settings past the limits are refused first.
    static func deriveKey(_ kind: Kind, _ secret: String, salt: Data, kdf: Kdf) throws -> Data {
        try check(kdf)
        return try Argon2id.hash(
            password: Data(normalize(kind, secret).utf8), salt: salt,
            iterations: kdf.iterations, memoryKiB: kdf.memoryKiB, parallelism: kdf.parallelism
        )
    }

    /// The same, off the caller's actor: 64 MiB of Argon2id must not hold the screen.
    @concurrent
    static func deriveKeyInBackground(_ kind: Kind, _ secret: String, salt: Data, kdf: Kdf) async throws -> Data {
        try deriveKey(kind, secret, salt: salt, kdf: kdf)
    }

    static func aad(_ at: Binding) -> Data {
        let settings = "argon2id:m=\(at.kdf.memoryKiB),t=\(at.kdf.iterations),p=\(at.kdf.parallelism)"
        return [sealLabel, at.userId, at.kind.rawValue, settings, at.salt, at.publicKey].reduce(into: Data()) { $0.append(field($1)) }
    }

    /// `nonce` is for tests.
    static func seal(_ derived: Data, privateKey: Curve25519.KeyAgreement.PrivateKey, at: Binding, nonce: Data? = nil) throws -> String {
        let box = try AES.GCM.seal(
            privateKey.rawRepresentation, using: SymmetricKey(data: derived),
            nonce: nonce.map { try AES.GCM.Nonce(data: $0) } ?? AES.GCM.Nonce(), authenticating: aad(at)
        )
        guard let combined = box.combined else { throw OutOfRange() }
        return combined.base64EncodedString()
    }

    /// The Vault key's private half, or nil when this secret does not open the seal or the key inside is not the bound public half's.
    static func open(_ derived: Data, sealed: String, at: Binding) -> Curve25519.KeyAgreement.PrivateKey? {
        guard let bytes = Data(base64Encoded: sealed), bytes.count == 60,
              let box = try? AES.GCM.SealedBox(combined: bytes),
              let plain = try? AES.GCM.open(box, using: SymmetricKey(data: derived), authenticating: aad(at)),
              let key = try? Curve25519.KeyAgreement.PrivateKey(rawRepresentation: plain) else { return nil }
        return publicKey(of: key) == at.publicKey ? key : nil
    }

    static func publicKey(of key: Curve25519.KeyAgreement.PrivateKey) -> String {
        key.publicKey.rawRepresentation.base64EncodedString()
    }

    private static func endorseKey(_ vaultKey: Curve25519.KeyAgreement.PrivateKey) -> SymmetricKey {
        HKDF<SHA256>.deriveKey(
            inputKeyMaterial: SymmetricKey(data: vaultKey.rawRepresentation), salt: Data(),
            info: Data(endorseLabel.utf8), outputByteCount: 32
        )
    }

    private static func endorseMessage(userId: String, deviceId: String, devicePublicKey: String) -> Data {
        [endorseLabel, userId, deviceId, devicePublicKey].reduce(into: Data()) { $0.append(field($1)) }
    }

    /// A device endorsed with the Vault key: only a holder of that key makes or checks one.
    static func endorsement(_ vaultKey: Curve25519.KeyAgreement.PrivateKey, userId: String, deviceId: String, devicePublicKey: String) -> String {
        Data(HMAC<SHA256>.authenticationCode(
            for: endorseMessage(userId: userId, deviceId: deviceId, devicePublicKey: devicePublicKey), using: endorseKey(vaultKey)
        )).base64EncodedString()
    }

    /// Compared in constant time.
    static func endorsementMatches(
        _ vaultKey: Curve25519.KeyAgreement.PrivateKey, mac: String, userId: String, deviceId: String, devicePublicKey: String
    ) -> Bool {
        guard let given = Data(base64Encoded: mac), given.count == 32 else { return false }
        return HMAC<SHA256>.isValidAuthenticationCode(
            given, authenticating: endorseMessage(userId: userId, deviceId: deviceId, devicePublicKey: devicePublicKey),
            using: endorseKey(vaultKey)
        )
    }
}
