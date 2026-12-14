import CryptoKit
import Foundation

/// What the Vault card reads and writes: device keys and item names, then one item sealed on this
/// phone with the Vault's own format. Only ciphertext and wrapped keys leave the phone.
enum MexericaVaultCardVault {
    struct Failure: LocalizedError {
        let errorDescription: String?
    }

    static let noComputer = String(localized: "Turn on the Vault on the computer this Bot runs on, in the Desktop app's Settings › Vault, then try again.")

    static func confirmFirst(_ device: String) -> String {
        String(localized: "To save it, open the Vault on this iPhone and confirm \(device) there, then try again.")
    }

    /// Where a save of `name` goes now, read again before every save as the Desktop does, and the device to
    /// confirm on this iPhone first when it would go to no one (MEP-658).
    struct Lookup {
        let target: MexericaVaultCard.Target?
        let unconfirmed: String?
    }

    static func target(token: String, userId: String?, name: String, runtimeId: String?, queue: Bool = false) async throws -> Lookup {
        struct Reply: Decodable { let devices: [MexericaVaultCard.Device] }
        async let devices: Reply = ConnectorsAPI.send("GET", "vault/devices", token: token, body: ConnectorsAPI.Empty?.none)
        async let items = VaultAPI.items(token: token)
        let names = try await items.map { MexericaVaultCard.Item(name: $0.name, updatedAt: $0.updatedAt, deviceIds: $0.deviceIds) }
        guard let raw = MexericaVaultCard.target(name: name, devices: try await devices.devices, items: names, runtimeId: runtimeId) else {
            return Lookup(target: nil, unconfirmed: nil)
        }
        let (meta, trust) = local(userId)
        let usable = try confirmed(raw, me: meta, trust: trust, name: name, queue: queue)
        return Lookup(target: usable, unconfirmed: usable == nil ? raw.devices.first?.name : nil)
    }

    /// This iPhone's Vault key and what it confirmed. A simulator's UI test, which has no Keychain, hands in
    /// both as `NUPHOS_PREVIEW_VAULT_TRUST` (`deviceId`, `publicKey`, and the confirmed `trusted` `{id, publicKey}`).
    private static func local(_ userId: String?) -> (VaultDeviceKey.Meta?, VaultTrust) {
        #if DEBUG && targetEnvironment(simulator)
        if let text = ProcessInfo.processInfo.environment["NUPHOS_PREVIEW_VAULT_TRUST"],
           let seeded = try? JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any],
           let deviceId = seeded["deviceId"] as? String, let key = (seeded["publicKey"] as? String).flatMap({ Data(base64Encoded: $0) }) {
            let trust = VaultTrust(userId: "preview", defaults: UserDefaults(suiteName: "preview-vault-trust-\(UUID().uuidString)")!)
            for pair in seeded["trusted"] as? [[String: String]] ?? [] {
                if let id = pair["id"], let key = pair["publicKey"] { trust.trust(VaultTrust.print(of: key), deviceId: id) }
            }
            return (VaultDeviceKey.Meta(deviceId: deviceId, publicKey: key), trust)
        }
        #endif
        return (userId.flatMap { VaultDeviceKey.meta(for: $0) }, VaultTrust(userId: userId ?? ""))
    }

    /// `target` cut to the devices confirmed on this iPhone, as the Vault page saves: nil when none is, or when
    /// this iPhone is not in the Vault, so nothing is sealed for a key nobody compared here. A device of an
    /// item left out waits, and gets the value once it is confirmed in the Vault.
    static func confirmed(
        _ target: MexericaVaultCard.Target, me: VaultDeviceKey.Meta?, trust: VaultTrust, name: String, queue: Bool
    ) throws -> MexericaVaultCard.Target? {
        guard let me else { return nil }
        let listed = target.devices.map { VaultAPI.Device(id: $0.id, name: $0.name, publicKey: $0.publicKey, state: .enrolled, computer: nil) }
        // Only a save queues the value for the devices left out; reading the card leaves no trace.
        let picked = queue ? try trust.confirmed(listed, me: me, ref: "item:\(name)") : try trust.confirmedOnly(listed, me: me)
        let ids = Set(picked.map(\.id))
        let devices = target.devices.filter { ids.contains($0.id) }
        return devices.isEmpty ? nil : MexericaVaultCard.Target(devices: devices, updatedAt: target.updatedAt)
    }

    /// Seals `value` under a new item key wrapped for the target's devices, and stores it. The phone
    /// wraps only for devices it confirmed, so it must be in the Vault itself (MEP-658).
    static func save(token: String, userId: String?, name: String, value: String, runtimeId: String?) async throws {
        let plain = Data(value.utf8)
        guard plain.count <= VaultFormat.maxValue else {
            throw Failure(errorDescription: String(localized: "A Vault item holds at most 64 KiB."))
        }
        guard VaultFormat.validName(name) else { throw Failure(errorDescription: noComputer) }
        let lookup = try await target(token: token, userId: userId, name: name, runtimeId: runtimeId, queue: true)
        guard let target = lookup.target else {
            throw Failure(errorDescription: lookup.unconfirmed.map(confirmFirst) ?? noComputer)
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
