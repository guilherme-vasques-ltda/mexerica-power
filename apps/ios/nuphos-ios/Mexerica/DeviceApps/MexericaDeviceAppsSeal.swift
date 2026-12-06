#if canImport(CryptoKit)
import CryptoKit
#else
import Crypto
#endif
import Foundation

/// The location's answer, sealed to the key the server made for that one call (MEP-194). It goes
/// back through whichever server replica the iPhone reaches and over its Redis pub/sub, so only the
/// replica that asked can read it. X25519 with a key of this answer's own, HKDF-SHA256 with the
/// call's id as salt, and AES-256-GCM; the server's side is device-apps/seal.ts.
enum MexericaDeviceAppsSeal {
    static let info = Data("mexerica-device-apps-seal-v1".utf8)

    /// `["sealed": ["key": ..., "box": ...]]` for the server's key, in base64; nil when it is not one.
    static func seal(_ data: [String: Any], key: String, call id: String) -> [String: Any]? {
        guard let raw = Data(base64Encoded: key), raw.count == 32,
              let server = try? Curve25519.KeyAgreement.PublicKey(rawRepresentation: raw),
              let plain = try? JSONSerialization.data(withJSONObject: data)
        else { return nil }
        let mine = Curve25519.KeyAgreement.PrivateKey()
        guard let shared = try? mine.sharedSecretFromKeyAgreement(with: server) else { return nil }
        let symmetric = shared.hkdfDerivedSymmetricKey(
            using: SHA256.self, salt: Data(id.utf8), sharedInfo: info, outputByteCount: 32)
        guard let box = try? AES.GCM.seal(plain, using: symmetric).combined else { return nil }
        return ["sealed": ["key": mine.publicKey.rawRepresentation.base64EncodedString(), "box": box.base64EncodedString()]]
    }
}
