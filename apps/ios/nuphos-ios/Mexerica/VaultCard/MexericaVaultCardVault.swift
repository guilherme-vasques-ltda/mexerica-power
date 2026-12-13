import CryptoKit
import Foundation

/// What the Vault card reads and writes: device keys and item names, then one item sealed on this
/// phone with the Vault's own format. Only ciphertext and wrapped keys leave the phone.
enum MexericaVaultCardVault {
    struct Failure: LocalizedError {
        let errorDescription: String?
    }

    static let noComputer = String(localized: "Turn on the Vault on the computer this Bot runs on, in the Desktop app's Settings › Vault, then try again.")

    /// Where a save of `name` goes now: read again before every save, as the Desktop does.
    static func target(token: String, name: String, runtimeId: String?) async throws -> MexericaVaultCard.Target? {
        struct Reply: Decodable { let devices: [MexericaVaultCard.Device] }
        async let devices: Reply = ConnectorsAPI.send("GET", "vault/devices", token: token, body: ConnectorsAPI.Empty?.none)
        async let items = VaultAPI.items(token: token)
        let names = try await items.map { MexericaVaultCard.Item(name: $0.name, updatedAt: $0.updatedAt, deviceIds: $0.deviceIds) }
        return MexericaVaultCard.target(name: name, devices: try await devices.devices, items: names, runtimeId: runtimeId)
    }

    /// Seals `value` under a new item key wrapped for the target's devices, and stores it. The phone
    /// itself needs no Vault key: it only wraps for the devices that will open it.
    static func save(token: String, name: String, value: String, runtimeId: String?) async throws {
        let plain = Data(value.utf8)
        guard plain.count <= VaultFormat.maxValue else {
            throw Failure(errorDescription: String(localized: "A Vault item holds at most 64 KiB."))
        }
        guard VaultFormat.validName(name), let target = try await target(token: token, name: name, runtimeId: runtimeId) else {
            throw Failure(errorDescription: noComputer)
        }
        let itemKey = SymmetricKey(size: .bits256).withUnsafeBytes { Data($0) }
        let keys = try target.devices.map { device in
            guard let publicKey = Data(base64Encoded: device.publicKey) else { throw VaultFormat.Invalid() }
            return VaultAPI.Key(deviceId: device.id, wrapped: try VaultFormat.wrap(itemKey, name: name, to: publicKey))
        }
        try await VaultAPI.put(
            token: token, name: name, ciphertext: VaultFormat.seal(plain, name: name, with: itemKey), keys: keys, seen: target.updatedAt)
    }
}
