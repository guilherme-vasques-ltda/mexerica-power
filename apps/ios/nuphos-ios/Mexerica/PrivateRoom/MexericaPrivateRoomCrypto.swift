// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
#if canImport(CryptoKit)
import CryptoKit
#else
import Crypto
#endif
import Foundation

/// HPKE base mode (RFC 9180) with the vault's exact format, so this iPhone opens
/// what Desktop and the CLI wrapped and sealed (MEP-396, fase 1 piloto).
/// DHKEM X25519, HKDF-SHA256, AES-256-GCM; the item name is the wrap AAD and
/// `"nuphos-vault/v1 item:" + name` is the sealed-packet AAD. Byte for byte
/// `apps/desktop/electron/vault/crypto.ts` (`apps/cli/src/vault.rs`).
enum MexericaPrivateRoomCrypto {
    enum Failure: Error {
        case badKey
        case badPacket
        case openFailed
    }

    static let wrapInfo = Data("nuphos-vault/v1 item-key".utf8)
    static let itemAADPrefix = "nuphos-vault/v1 item:"

    private static let kemSuite = Data("KEM\u{00}\u{20}".utf8)
    private static let hpkeSuite = Data("HPKE\u{00}\u{20}\u{00}\u{01}\u{00}\u{02}".utf8)
    private static let version = Data("HPKE-v1".utf8)

    // MARK: - HKDF labeled extract/expand (RFC 9180 §5.2, one block each)

    private static func hmacSHA256(key: Data, data: Data) -> Data {
        var h = HMAC<SHA256>(key: SymmetricKey(data: key))
        h.update(data: data)
        return Data(h.finalize())
    }

    private static func labeledExtract(suite: Data, salt: Data, label: String, ikm: Data) -> Data {
        let key = salt.isEmpty ? Data(repeating: 0, count: 32) : salt
        var labeled = Data()
        labeled.append(version)
        labeled.append(suite)
        labeled.append(Data(label.utf8))
        labeled.append(ikm)
        return hmacSHA256(key: key, data: labeled)
    }

    private static func labeledExpand(suite: Data, prk: Data, label: String, info: Data, length: Int) -> Data {
        var block = Data([UInt8(length >> 8), UInt8(length & 0xff)])
        block.append(version)
        block.append(suite)
        block.append(Data(label.utf8))
        block.append(info)
        block.append(0x01)
        return Data(hmacSHA256(key: prk, data: block).prefix(length))
    }

    private static func keySchedule(dh: Data, enc: Data, recipient: Data) -> (key: Data, nonce: Data) {
        let empty = Data()
        let eaePrk = labeledExtract(suite: kemSuite, salt: empty, label: "eae_prk", ikm: dh)
        let shared = labeledExpand(suite: kemSuite, prk: eaePrk, label: "shared_secret", info: enc + recipient, length: 32)
        var context = Data([0])
        context.append(labeledExtract(suite: hpkeSuite, salt: empty, label: "psk_id_hash", ikm: empty))
        context.append(labeledExtract(suite: hpkeSuite, salt: empty, label: "info_hash", ikm: wrapInfo))
        let secret = labeledExtract(suite: hpkeSuite, salt: shared, label: "secret", ikm: empty)
        return (
            labeledExpand(suite: hpkeSuite, prk: secret, label: "key", info: context, length: 32),
            labeledExpand(suite: hpkeSuite, prk: secret, label: "base_nonce", info: context, length: 12)
        )
    }

    // MARK: - AES-256-GCM helpers

    private static func gcmSeal(key: Data, nonce: Data, aad: Data, plain: Data) throws -> Data {
        let sealed = try AES.GCM.seal(plain, using: SymmetricKey(data: key), nonce: AES.GCM.Nonce(data: nonce), authenticating: aad)
        return sealed.ciphertext + sealed.tag
    }

    private static func gcmOpen(key: Data, nonce: Data, aad: Data, sealed: Data) throws -> Data {
        guard sealed.count >= 16 else { throw Failure.badPacket }
        let split = sealed.count - 16
        let box = try AES.GCM.SealedBox(nonce: AES.GCM.Nonce(data: nonce), ciphertext: sealed.prefix(split), tag: sealed.suffix(16))
        do {
            return try AES.GCM.open(box, using: SymmetricKey(data: key), authenticating: aad)
        } catch {
            throw Failure.openFailed
        }
    }

    // MARK: - Vault item wrap / seal

    /// Wraps an item key for one device; the item name is bound as associated data.
    /// Output is `enc(32) + ciphertext+tag` in base64, as the vault stores it.
    static func wrap(itemKey: Data, name: String, toPublicKey: Data) throws -> String {
        guard toPublicKey.count == 32, itemKey.count == 32 else { throw Failure.badKey }
        let recipient = try Curve25519.KeyAgreement.PublicKey(rawRepresentation: toPublicKey)
        let ephemeral = Curve25519.KeyAgreement.PrivateKey()
        let dh: Data
        do {
            dh = try ephemeral.sharedSecretFromKeyAgreement(with: recipient).withUnsafeBytes { Data($0) }
        } catch {
            throw Failure.openFailed
        }
        let enc = ephemeral.publicKey.rawRepresentation
        let schedule = keySchedule(dh: dh, enc: enc, recipient: toPublicKey)
        let sealed = try gcmSeal(key: schedule.key, nonce: schedule.nonce, aad: Data(name.utf8), plain: itemKey)
        return (enc + sealed).base64EncodedString()
    }

    static func unwrap(_ wrapped: String, name: String, privateKey: Data) throws -> Data {
        guard let bytes = Data(base64Encoded: wrapped), bytes.count > 32 + 16, privateKey.count == 32 else { throw Failure.badPacket }
        let enc = Data(bytes.prefix(32))
        let mine: Curve25519.KeyAgreement.PrivateKey
        do {
            mine = try Curve25519.KeyAgreement.PrivateKey(rawRepresentation: privateKey)
        } catch {
            throw Failure.badKey
        }
        let sender = try Curve25519.KeyAgreement.PublicKey(rawRepresentation: enc)
        let dh: Data
        do {
            dh = try mine.sharedSecretFromKeyAgreement(with: sender).withUnsafeBytes { Data($0) }
        } catch {
            throw Failure.openFailed
        }
        let schedule = keySchedule(dh: dh, enc: enc, recipient: mine.publicKey.rawRepresentation)
        return try gcmOpen(key: schedule.key, nonce: schedule.nonce, aad: Data(name.utf8), sealed: Data(bytes.suffix(bytes.count - 32)))
    }

    /// Seals a value under the item key: `nonce(12) + ciphertext+tag` in base64.
    static func seal(itemKey: Data, name: String, value: Data) throws -> String {
        guard itemKey.count == 32 else { throw Failure.badKey }
        let nonce = AES.GCM.Nonce()
        let sealed = try AES.GCM.seal(value, using: SymmetricKey(data: itemKey), nonce: nonce, authenticating: Data((itemAADPrefix + name).utf8))
        return (Data(nonce) + sealed.ciphertext + sealed.tag).base64EncodedString()
    }

    static func open(itemKey: Data, name: String, ciphertext: String) throws -> Data {
        guard let bytes = Data(base64Encoded: ciphertext), bytes.count > 12, itemKey.count == 32 else { throw Failure.badPacket }
        return try gcmOpen(
            key: itemKey,
            nonce: Data(bytes.prefix(12)),
            aad: Data((itemAADPrefix + name).utf8),
            sealed: Data(bytes.suffix(bytes.count - 12))
        )
    }

    // MARK: - Device key

    static func publicKey(fromPrivate privateKey: Data) throws -> Data {
        guard privateKey.count == 32 else { throw Failure.badKey }
        let key = try Curve25519.KeyAgreement.PrivateKey(rawRepresentation: privateKey)
        return key.publicKey.rawRepresentation
    }

    /// A fresh room key: 32 random bytes, kept only in memory by the caller.
    static func newRoomKey() -> Data {
        let key = SymmetricKey(size: .bits256)
        return key.withUnsafeBytes { Data($0) }
    }

    /// What a person compares on both screens before approving a device.
    static func fingerprint(publicKey: Data) -> String {
        let hex = Data(SHA256.hash(data: publicKey)).map { String(format: "%02X", $0) }.joined()
        return [0, 4, 8, 12, 16].map { hex.dropFirst($0).prefix(4) }.joined(separator: "-")
    }
}
