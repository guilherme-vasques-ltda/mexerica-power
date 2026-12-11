// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
#if canImport(CryptoKit)
import CryptoKit
#else
import Crypto
#endif
import Foundation

/// This iPhone's vault device key (MEP-396): one X25519 pair per account, the
/// private half only in the Keychain (`Services/Keychain.swift`), the public
/// half registered through `POST /vault/devices`. Nothing here writes plain
/// text or the key to UserDefaults.
enum MexericaPrivateRoomDeviceKey {
    private static func account(for token: String) -> String {
        "mexerica.privateRoom.deviceKey.\(LaunchCache.accountKey(token))"
    }

    /// The stored private key for this account, or a fresh one kept in the
    /// Keychain on first use. The caller registers the public half; approval
    /// still happens on the existing Desktop vault screen — never silently.
    static func privateKey(token: String) throws -> Data {
        if let stored = Keychain.read(account(for: token)), let raw = Data(base64Encoded: stored), raw.count == 32 {
            return raw
        }
        let fresh = Curve25519.KeyAgreement.PrivateKey()
        let raw = fresh.privateKey.rawRepresentation
        try Keychain.write(raw.base64EncodedString(), for: account(for: token))
        return raw
    }

    static func publicKey(token: String) throws -> Data {
        try MexericaPrivateRoomCrypto.publicKey(fromPrivate: try privateKey(token: token))
    }

    /// The cached device record: `"<deviceId>|<base64 privateKey>"` in the
    /// Keychain, so a reinstall of the registration can find what it enrolled.
    static func deviceId(token: String) -> String? {
        Keychain.read("mexerica.privateRoom.deviceId.\(LaunchCache.accountKey(token))")
    }

    static func saveDeviceId(_ id: String, token: String) throws {
        try Keychain.write(id, for: "mexerica.privateRoom.deviceId.\(LaunchCache.accountKey(token))")
    }
}
