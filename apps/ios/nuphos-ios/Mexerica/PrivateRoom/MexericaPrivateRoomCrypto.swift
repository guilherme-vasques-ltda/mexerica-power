// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
#if canImport(CryptoKit)
import CryptoKit
#else
import Crypto
#endif
import Foundation

/// HPKE base mode (RFC 9180) from the platform library — CryptoKit on Apple
/// platforms, swift-crypto elsewhere; the same audited implementation, never
/// a hand-rolled key schedule (MEP-396, fase 1 piloto, rodada Safe 2).
/// DHKEM X25519, HKDF-SHA256, AES-256-GCM, one-shot: a wrap is the HPKE
/// Sender's encapsulated key plus its single ciphertext. Two parameter
/// sets, both through the same library calls:
/// - vault items (legacy): `info` is the vault wrap label and the item
///   name is the AAD — byte for byte what Desktop and the CLI write
///   (`apps/desktop/electron/vault/crypto.ts`), kept for the vault vector.
/// - private rooms (canonical v3): `info` is the wrap label plus ":" plus
///   the client-minted roomId uuid, and the AAD is empty; the roomId binds
///   the wrap through `info` alone, so another roomId cannot open it.
/// Packet seal/open stays plain AES-256-GCM under the room key, as in the
/// vault item format: `nonce(12) + ciphertext+tag`, AAD =
/// `"nuphos-vault/v1 item:" + roomId`, raw UTF-8 plaintext.
enum MexericaPrivateRoomCrypto {
    enum Failure: Error {
        case badKey
        case badPacket
        case openFailed
    }

    static let wrapInfo = Data("nuphos-vault/v1 item-key".utf8)
    static let itemAADPrefix = "nuphos-vault/v1 item:"

    /// DHKEM(X25519, HKDF-SHA256), HKDF-SHA256, AES-256-GCM — the vault suite.
    static let ciphersuite = HPKE.Ciphersuite(kem: .Curve25519_HKDF_SHA256, kdf: .HKDF_SHA256, aead: .AES_GCM_256)

    // MARK: - HPKE wrap / unwrap (library base mode, single shot)

    private static func hpkeWrap(itemKey: Data, info: Data, aad: Data, toPublicKey: Data) throws -> String {
        guard toPublicKey.count == 32, itemKey.count == 32 else { throw Failure.badKey }
        let recipient = try Curve25519.KeyAgreement.PublicKey(rawRepresentation: toPublicKey)
        var sender = try HPKE.Sender(recipientKey: recipient, ciphersuite: ciphersuite, info: info)
        let sealed = try sender.seal(itemKey, authenticating: aad)
        return (sender.encapsulatedKey + sealed).base64EncodedString()
    }

    private static func hpkeUnwrap(_ wrapped: String, info: Data, aad: Data, privateKey: Data) throws -> Data {
        guard let bytes = Data(base64Encoded: wrapped), bytes.count > 32 + 16, privateKey.count == 32 else { throw Failure.badPacket }
        let mine: Curve25519.KeyAgreement.PrivateKey
        do {
            mine = try Curve25519.KeyAgreement.PrivateKey(rawRepresentation: privateKey)
        } catch {
            throw Failure.badKey
        }
        var recipient = try HPKE.Recipient(
            privateKey: mine, ciphersuite: ciphersuite, info: info,
            encapsulatedKey: Data(bytes.prefix(32)))
        do {
            return try recipient.open(Data(bytes.suffix(bytes.count - 32)), authenticating: aad)
        } catch {
            throw Failure.openFailed
        }
    }

    /// Vault item wrap (legacy format): `info` is the vault wrap label and
    /// the item name is the AAD. Output is `encapsulatedKey(32) +
    /// ciphertext+tag` in base64, as the vault stores it.
    static func wrap(itemKey: Data, name: String, toPublicKey: Data) throws -> String {
        try hpkeWrap(itemKey: itemKey, info: wrapInfo, aad: Data(name.utf8), toPublicKey: toPublicKey)
    }

    static func unwrap(_ wrapped: String, name: String, privateKey: Data) throws -> Data {
        try hpkeUnwrap(wrapped, info: wrapInfo, aad: Data(name.utf8), privateKey: privateKey)
    }

    /// Private-room wrap (canonical v3): `info` is the wrap label plus ":"
    /// plus the roomId, and the AAD is empty.
    static func wrapRoom(itemKey: Data, roomId: String, toPublicKey: Data) throws -> String {
        try hpkeWrap(itemKey: itemKey, info: roomInfo(roomId), aad: Data(), toPublicKey: toPublicKey)
    }

    static func unwrapRoom(_ wrapped: String, roomId: String, privateKey: Data) throws -> Data {
        try hpkeUnwrap(wrapped, info: roomInfo(roomId), aad: Data(), privateKey: privateKey)
    }

    private static func roomInfo(_ roomId: String) -> Data {
        Data("nuphos-vault/v1 item-key:\(roomId)".utf8)
    }

    // MARK: - Packet seal / open (vault item AES-256-GCM)

    /// Seals a value under the item key: `nonce(12) + ciphertext+tag` in base64.
    static func seal(itemKey: Data, name: String, value: Data) throws -> String {
        guard itemKey.count == 32 else { throw Failure.badKey }
        let nonce = AES.GCM.Nonce()
        let sealed = try AES.GCM.seal(value, using: SymmetricKey(data: itemKey), nonce: nonce, authenticating: Data((itemAADPrefix + name).utf8))
        return (Data(nonce) + sealed.ciphertext + sealed.tag).base64EncodedString()
    }

    static func open(itemKey: Data, name: String, ciphertext: String) throws -> Data {
        guard let bytes = Data(base64Encoded: ciphertext), bytes.count > 12 + 16, itemKey.count == 32 else { throw Failure.badPacket }
        let box = try AES.GCM.SealedBox(
            nonce: AES.GCM.Nonce(data: Data(bytes.prefix(12))),
            ciphertext: Data(bytes.dropFirst(12).dropLast(16)),
            tag: Data(bytes.suffix(16)))
        do {
            return try AES.GCM.open(box, using: SymmetricKey(data: itemKey), authenticating: Data((itemAADPrefix + name).utf8))
        } catch {
            throw Failure.openFailed
        }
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
