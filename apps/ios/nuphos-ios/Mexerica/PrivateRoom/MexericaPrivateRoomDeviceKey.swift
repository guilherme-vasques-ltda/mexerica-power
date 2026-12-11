// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
#if canImport(CryptoKit)
import CryptoKit
#else
import Crypto
#endif
import Foundation

/// This iPhone's vault device key (MEP-396): the vault stores the X25519
/// private key's seed — 32 random bytes generated once, kept only in the
/// Keychain (`Services/Keychain.swift`) — and the key pair is rebuilt from
/// that seed on every use. Nothing here writes plain text or the seed to
/// UserDefaults. The public half is registered through `POST /vault/devices`;
/// approval still happens on the existing Desktop vault screen.
enum MexericaPrivateRoomDeviceKey {
    private static func account(for token: String) -> String {
        "mexerica.privateRoom.deviceKey.\(LaunchCache.accountKey(token))"
    }

    /// The device private key for this account, rebuilt from the stored seed,
    /// or a fresh seed generated and kept in the Keychain on first use.
    static func privateKey(token: String) throws -> Data {
        if let stored = Keychain.read(account(for: token)), let seed = Data(base64Encoded: stored), seed.count == 32 {
            // A stored value that does not rebuild a key is not a seed: fall
            // through and replace it rather than fail soft into a wrong key.
            if (try? Curve25519.KeyAgreement.PrivateKey(rawRepresentation: seed)) != nil {
                return seed
            }
        }
        let seed = SymmetricKey(size: .bits256).withUnsafeBytes { Data($0) }
        _ = try Curve25519.KeyAgreement.PrivateKey(rawRepresentation: seed)
        try Keychain.write(seed.base64EncodedString(), for: account(for: token))
        return seed
    }

    static func publicKey(token: String) throws -> Data {
        try MexericaPrivateRoomCrypto.publicKey(fromPrivate: try privateKey(token: token))
    }

    static func deviceId(token: String) -> String? {
        Keychain.read("mexerica.privateRoom.deviceId.\(LaunchCache.accountKey(token))")
    }

    static func saveDeviceId(_ id: String, token: String) throws {
        try Keychain.write(id, for: "mexerica.privateRoom.deviceId.\(LaunchCache.accountKey(token))")
    }

    // MARK: - Pinned bot-computer vault device (Safe r2)

    /// The host vault device this iPhone trusts for private rooms: device id
    /// plus the fingerprint of its public key, pinned in the Keychain on the
    /// first visible confirmation (see MexericaPrivateRoomView). Stored as
    /// `"<deviceId>|<fingerprint>"`; ids and fingerprints carry no `|`.
    struct PinnedHost: Equatable {
        let deviceId: String
        let fingerprint: String
    }

    private static func pinAccount(for token: String) -> String {
        "mexerica.privateRoom.pinnedHost.\(LaunchCache.accountKey(token))"
    }

    static func pinnedHost(token: String) -> PinnedHost? {
        guard let stored = Keychain.read(pinAccount(for: token)) else { return nil }
        let parts = stored.split(separator: "|", omittingEmptySubsequences: false)
        guard parts.count == 2, !parts[0].isEmpty, !parts[1].isEmpty else { return nil }
        return PinnedHost(deviceId: String(parts[0]), fingerprint: String(parts[1]))
    }

    static func pinHost(token: String, deviceId: String, fingerprint: String) throws {
        try Keychain.write("\(deviceId)|\(fingerprint)", for: pinAccount(for: token))
    }
}
