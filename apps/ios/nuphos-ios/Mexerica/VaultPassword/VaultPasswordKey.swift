import CryptoKit
import Foundation
import LocalAuthentication
import Security

/// The Vault key this iPhone opened with the Vault password (MEP-1017), kept as `VaultDeviceKey` keeps
/// this iPhone's own key: in the Keychain on this device only, outside backups, every read asking for
/// Face ID, Touch ID or the passcode. Its public half is kept apart, so the screen knows whether this
/// iPhone holds the Vault key without asking; the private half is only ever read to be used, and every
/// use checks that it yields the record's public half.
nonisolated enum VaultPasswordKey {
    private static let service = "ai.mexerica.ios.vault-password"

    private static func publicKeyAccount(_ userId: String) -> String { "vault-password-public-\(userId)" }

    private static func query(_ userId: String) -> [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: userId,
        ]
    }

    /// The kept Vault key's public half, read without asking.
    static func publicKey(for userId: String) -> String? { Keychain.read(publicKeyAccount(userId)) }

    /// Keeps `key`; its public half is derived here from the private half, never taken as given.
    static func save(_ key: Curve25519.KeyAgreement.PrivateKey, for userId: String) throws {
        var error: Unmanaged<CFError>?
        guard let access = SecAccessControlCreateWithFlags(
            nil, kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly, .userPresence, &error
        ) else { throw error!.takeRetainedValue() }
        delete(for: userId)
        let add = SecItemAdd(query(userId).merging([
            kSecValueData as String: key.rawRepresentation,
            kSecAttrAccessControl as String: access,
        ]) { $1 } as CFDictionary, nil)
        guard add == errSecSuccess else { throw VaultDeviceKey.Failure(add) }
        try Keychain.write(VaultPasswordCrypto.publicKey(of: key), for: publicKeyAccount(userId))
    }

    /// The kept Vault key, nil when none is kept. Asks the person to unlock with `reason`; blocks until
    /// they answer, so call it off the main actor.
    static func load(for userId: String, reason: String) throws -> VaultPasswordService.Kept? {
        guard let publicKey = publicKey(for: userId) else { return nil }
        let context = LAContext()
        context.localizedReason = reason
        var item: CFTypeRef?
        let status = SecItemCopyMatching(query(userId).merging([
            kSecReturnData as String: true,
            kSecUseAuthenticationContext as String: context,
        ]) { $1 } as CFDictionary, &item)
        if status == errSecItemNotFound { return nil }
        guard status == errSecSuccess, let data = item as? Data else { throw VaultDeviceKey.Failure(status) }
        return .init(publicKey: publicKey, privateKey: data)
    }

    static func delete(for userId: String) {
        SecItemDelete(query(userId) as CFDictionary)
        Keychain.delete(publicKeyAccount(userId))
    }
}
