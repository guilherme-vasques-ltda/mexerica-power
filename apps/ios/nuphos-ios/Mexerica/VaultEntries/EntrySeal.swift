import CryptoKit
import Foundation

/// How a typed Vault entry is sealed (MEP-561), byte for byte Desktop's
/// `apps/desktop/electron/mexerica/vault-entries/seal.ts`; VaultEntriesTests checks its
/// `seal-vectors.json`. One random key per saved revision, wrapped per device with HPKE base mode
/// under its own info and bound to person and id; HKDF subkeys for the summary and the body, each
/// sealed with AES-256-GCM bound to purpose, person, id and revision. A document's file is sealed
/// under a key of its own, bound to person and object id.
nonisolated enum EntrySeal {
    struct Invalid: Error {}

    struct Bound: Equatable {
        let userId: String
        let id: String
    }

    private static let suite = HPKE.Ciphersuite(kem: .Curve25519_HKDF_SHA256, kdf: .HKDF_SHA256, aead: .AES_GCM_256)
    private static let entryKeyInfo = Data("mexerica-vault/v2 entry-key".utf8)

    static func newKey() -> Data { SymmetricKey(size: .bits256).withUnsafeBytes { Data($0) } }

    private static func joined(_ parts: [String]) -> Data { Data(parts.joined(separator: "\u{0}").utf8) }

    private static func subkey(_ entryKey: Data, _ purpose: String) -> SymmetricKey {
        HKDF<SHA256>.deriveKey(inputKeyMaterial: SymmetricKey(data: entryKey), salt: Data(),
                               info: Data("mexerica-vault/v2 \(purpose)".utf8), outputByteCount: 32)
    }

    private static func partAAD(_ purpose: String, _ bound: Bound, _ revision: Int) -> Data {
        joined(["mexerica-vault/v2", purpose, bound.userId, bound.id, String(revision)])
    }

    /// `nonce` is for tests.
    static func sealPart(_ entryKey: Data, purpose: String, bound: Bound, revision: Int, plain: Data, nonce: Data? = nil) throws -> String {
        let box = try AES.GCM.seal(plain, using: subkey(entryKey, purpose), nonce: nonce.map { try AES.GCM.Nonce(data: $0) } ?? AES.GCM.Nonce(),
                                   authenticating: partAAD(purpose, bound, revision))
        guard let combined = box.combined else { throw Invalid() }
        return combined.base64EncodedString()
    }

    static func openPart(_ entryKey: Data, purpose: String, bound: Bound, revision: Int, sealed: String) throws -> Data {
        guard let bytes = Data(base64Encoded: sealed), bytes.count >= 28 else { throw Invalid() }
        return try AES.GCM.open(AES.GCM.SealedBox(combined: bytes), using: subkey(entryKey, purpose),
                                authenticating: partAAD(purpose, bound, revision))
    }

    private static func fileAAD(_ userId: String, _ object: String) -> Data { joined(["mexerica-vault/v2", "file", userId, object]) }

    static func sealFile(_ fileKey: Data, userId: String, object: String, plain: Data, nonce: Data? = nil) throws -> Data {
        let box = try AES.GCM.seal(plain, using: SymmetricKey(data: fileKey), nonce: nonce.map { try AES.GCM.Nonce(data: $0) } ?? AES.GCM.Nonce(),
                                   authenticating: fileAAD(userId, object))
        guard let combined = box.combined else { throw Invalid() }
        return combined
    }

    static func openFile(_ fileKey: Data, userId: String, object: String, sealed: Data) throws -> Data {
        guard sealed.count >= 28 else { throw Invalid() }
        return try AES.GCM.open(AES.GCM.SealedBox(combined: sealed), using: SymmetricKey(data: fileKey), authenticating: fileAAD(userId, object))
    }

    private static func wrapAAD(_ bound: Bound) -> Data { joined([bound.userId, bound.id]) }

    static func wrapKey(_ entryKey: Data, bound: Bound, to publicKey: Data) throws -> String {
        var sender = try HPKE.Sender(recipientKey: Curve25519.KeyAgreement.PublicKey(rawRepresentation: publicKey),
                                     ciphersuite: suite, info: entryKeyInfo)
        let sealed = try sender.seal(entryKey, authenticating: wrapAAD(bound))
        return (sender.encapsulatedKey + sealed).base64EncodedString()
    }

    static func unwrapKey(_ wrapped: String, bound: Bound, with privateKey: Curve25519.KeyAgreement.PrivateKey) throws -> Data {
        guard let bytes = Data(base64Encoded: wrapped), bytes.count > 32 else { throw Invalid() }
        var recipient = try HPKE.Recipient(privateKey: privateKey, ciphersuite: suite, info: entryKeyInfo, encapsulatedKey: bytes.prefix(32))
        return try recipient.open(bytes.dropFirst(32), authenticating: wrapAAD(bound))
    }
}
