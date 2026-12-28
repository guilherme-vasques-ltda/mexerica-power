import CryptoKit
import Foundation

/// The Vault password service wired to this iPhone (MEP-1017): the server routes, the Keychain, and the
/// devices this iPhone compared (`VaultTrust`).
extension VaultPasswordService {
    static func live(token: String, userId: String, trust: VaultTrust) -> VaultPasswordService {
        let reason = String(localized: "Unlock your Vault to use the Vault password.")
        let own: @Sendable () async throws -> (deviceId: String, privateKey: Curve25519.KeyAgreement.PrivateKey) = {
            guard let meta = VaultDeviceKey.meta(for: userId) else { throw Failure.notInVault }
            let key = try await Task.detached {
                try VaultDeviceKey.load(for: userId, reason: reason)
            }.value
            return (meta.deviceId, key)
        }
        let sync = VaultPasswordSync(routes: .live(token: token))
        return VaultPasswordService(Deps(
            routes: VaultPasswordAPI.live(token: token, userId: userId, device: own),
            userId: userId,
            devices: { try await VaultAPI.devices(token: token) },
            own: { VaultDeviceKey.meta(for: userId) == nil ? nil : try await own() },
            ownId: { VaultDeviceKey.meta(for: userId)?.deviceId },
            keptPublicKey: { VaultPasswordKey.publicKey(for: userId) },
            loadKey: {
                try await Task.detached {
                    try VaultPasswordKey.load(for: userId, reason: reason)
                }.value
            },
            saveKey: { try VaultPasswordKey.save(Curve25519.KeyAgreement.PrivateKey(rawRepresentation: $0.privateKey), for: userId) },
            forgetKey: { VaultPasswordKey.delete(for: userId) },
            isTrusted: { device in VaultDeviceKey.meta(for: userId).map { trust.isConfirmed(device, me: $0) } ?? false },
            trust: { trust.trust($0, deviceId: $1) },
            sync: { own, vault, known, putWraps in try await sync.run(userId: userId, own: own, vault: vault, known: known, putWraps: putWraps) },
            pending: { try await sync.pending(ownId: $0, known: $1) },
            someUnread: { try await sync.someUnread(ownId: $0, wraps: $1) }
        ))
    }
}

extension VaultPasswordSync.Routes {
    static func live(token: String) -> Self {
        let entries = EntryAPI(token: token)
        return .init(
            items: { try await VaultAPI.items(token: token) },
            item: { try await VaultAPI.item(token: token, name: $0) },
            putItem: { name, ciphertext, keys, seen in
                struct Body: Encodable { let ciphertext: String; let keys: [VaultAPI.Key]; let updatedAt: String }
                struct Reply: Decodable { struct Item: Decodable { let updatedAt: String }; let item: Item }
                let reply: Reply = try await ConnectorsAPI.send(
                    "PUT", "vault/items/\(name)", token: token, body: Body(ciphertext: ciphertext, keys: keys, updatedAt: seen)
                )
                return reply.item.updatedAt
            },
            entries: {
                try await entries.list().map {
                    VaultPasswordSync.Entry(id: $0.id, revision: $0.revision, summary: $0.summary, keys: $0.keys, rekey: $0.rekey == true)
                }
            },
            entry: {
                let stored = try await entries.get($0)
                return .init(id: stored.id, revision: stored.revision, summary: stored.summary, body: stored.body, keys: stored.keys,
                             rekey: stored.rekey == true)
            },
            putEntry: { id, summary, body, keys, revision, files in
                try await entries.put(id, summary: summary, body: body, keys: keys, revision: revision, files: files).revision
            }
        )
    }
}
