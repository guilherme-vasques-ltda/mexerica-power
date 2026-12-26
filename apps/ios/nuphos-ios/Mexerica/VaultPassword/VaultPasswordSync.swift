import CryptoKit
import Foundation

/// Keeps the Vault key's reach whole on an iPhone that holds it (MEP-1017), as Desktop's
/// `electron/mexerica/vault-password/sync.ts`. It trusts the devices the Vault key endorses, takes into
/// this iPhone the items and entries it reads only through the Vault key, and wraps for the Vault key
/// what this iPhone reads and the Vault key does not reach yet. The same item or entry key is wrapped
/// again; nothing is decrypted beyond its key, and an entry this iPhone takes in is sealed again as is.
struct VaultPasswordSync {
    struct Entry: Equatable, Sendable {
        let id: String
        let revision: Int
        let summary: String
        var body = ""
        let keys: [VaultAPI.Key]
        var rekey = false
    }

    struct Own {
        let deviceId: String
        let privateKey: Curve25519.KeyAgreement.PrivateKey
    }

    struct Result: Equatable {
        let healed: Int
        let wrapped: Int
    }

    /// The Vault routes a pass reads and writes; live ones in `VaultPasswordLive`, fakes in tests.
    struct Routes {
        let items: () async throws -> [VaultAPI.Summary]
        let item: (String) async throws -> VaultAPI.Item
        /// Writes an item with its keys, `seen` as read; answers its new `updatedAt`.
        let putItem: (_ name: String, _ ciphertext: String, _ keys: [VaultAPI.Key], _ seen: String) async throws -> String
        let entries: () async throws -> [Entry]
        let entry: (String) async throws -> Entry
        /// Writes an entry at `revision` as read; answers its new revision.
        let putEntry: (_ id: String, _ summary: String, _ body: String, _ keys: [VaultAPI.Key], _ revision: Int, _ files: [String]) async throws -> Int
    }

    let routes: Routes

    /// Trusts here each enrolled device the Vault key endorses: the server cannot forge one. The MAC is
    /// checked with the id and public key of the device list, never the record's; this iPhone and
    /// computers are skipped. Answers how many it trusted.
    @discardableResult
    static func trustEndorsed(
        _ record: VaultPasswordRecord, vaultKey: Curve25519.KeyAgreement.PrivateKey, userId: String, ownId: String,
        listed: [VaultAPI.Device], isTrusted: (VaultAPI.Device) -> Bool, trust: (_ print: String, _ deviceId: String) -> Void
    ) -> Int {
        var added = 0
        for endorsement in record.endorsements {
            guard let device = listed.first(where: { $0.id == endorsement.deviceId && $0.state == .enrolled }),
                  device.id != ownId, device.computer != true, !isTrusted(device),
                  VaultPasswordCrypto.endorsementMatches(
                      vaultKey, mac: endorsement.mac, userId: userId, deviceId: device.id, devicePublicKey: device.publicKey
                  ) else { continue }
            trust(VaultFormat.fingerprint(Data(base64Encoded: device.publicKey) ?? Data()), device.id)
            added += 1
        }
        return added
    }

    /// What a new Vault key takes over from the old one: each wrap the old key opens, wrapped again for
    /// the new one at the revision it had, so a stale one stays stale; and the ones it does not open,
    /// which reach nothing under any key.
    static func rewrap(
        _ known: [VaultPasswordWrap], userId: String, oldKey: Curve25519.KeyAgreement.PrivateKey, to publicKey: Data
    ) throws -> VaultPasswordOldWraps {
        var out = VaultPasswordOldWraps()
        for one in known {
            let bound = EntrySeal.Bound(userId: userId, id: one.ref)
            let item = one.target == "item"
            guard let key = try? item
                ? VaultFormat.unwrap(one.wrapped, name: one.ref, with: oldKey)
                : EntrySeal.unwrapKey(one.wrapped, bound: bound, with: oldKey) else {
                out.unopened.append(.init(target: one.target, ref: one.ref, revision: one.revision))
                continue
            }
            out.wraps.append(.init(
                target: one.target, ref: one.ref, revision: one.revision,
                wrapped: item
                    ? try VaultFormat.wrap(key, name: one.ref, to: publicKey)
                    : try EntrySeal.wrapKey(key, bound: bound, to: publicKey)
            ))
        }
        return out
    }

    /// Whether this iPhone does not read some item or entry of `wraps`, or cannot tell.
    func someUnread(ownId: String, wraps: [VaultPasswordWrap]) async throws -> Bool {
        var read: Set<String> = []
        for one in try await routes.items() where one.deviceIds.contains(ownId) { read.insert("item:\(one.name)") }
        for one in (try? await routes.entries()) ?? [] where one.keys.contains(where: { $0.deviceId == ownId }) {
            read.insert("entry:\(one.id)")
        }
        return wraps.contains { !read.contains("\($0.target):\($0.ref)") }
    }

    /// Whether a pass would take in or wrap anything, judged from the lists alone: no key is read.
    func pending(ownId: String, known: [VaultPasswordWrap]) async throws -> Bool {
        var index: [String: VaultPasswordWrap] = [:]
        for wrap in known where wrap.stale != true { index["\(wrap.target):\(wrap.ref)"] = wrap }
        for summary in try await routes.items() {
            let held = index["item:\(summary.name)"]
            if summary.deviceIds.contains(ownId) ? held?.revision != summary.updatedAt : held != nil { return true }
        }
        for summary in (try? await routes.entries()) ?? [] where !summary.rekey {
            let held = index["entry:\(summary.id)"]
            let mine = summary.keys.contains { $0.deviceId == ownId }
            if mine ? held?.revision != String(summary.revision) : held != nil { return true }
        }
        return false
    }

    /// One pass; `putWraps` throwing (a conflict) stops it, and the next sync takes it again.
    func run(
        userId: String, own: Own, vault: Curve25519.KeyAgreement.PrivateKey, known: [VaultPasswordWrap],
        putWraps: ([VaultPasswordWrap]) async throws -> Void
    ) async throws -> Result {
        var index: [String: VaultPasswordWrap] = [:]
        for wrap in known { index["\(wrap.target):\(wrap.ref)"] = wrap }
        let fromItems = try await items(own: own, vault: vault, known: index)
        let fromEntries = await entries(userId: userId, own: own, vault: vault, known: index)
        let wraps = fromItems.out + fromEntries.out
        if !wraps.isEmpty { try await putWraps(wraps) }
        return Result(healed: fromItems.healed + fromEntries.healed, wrapped: wraps.count)
    }

    private func items(
        own: Own, vault: Curve25519.KeyAgreement.PrivateKey, known: [String: VaultPasswordWrap]
    ) async throws -> (out: [VaultPasswordWrap], healed: Int) {
        var out: [VaultPasswordWrap] = []
        var healed = 0
        let ownPublic = own.privateKey.publicKey.rawRepresentation
        let vaultPublic = vault.publicKey.rawRepresentation
        for summary in try await routes.items() {
            let name = summary.name
            let held = known["item:\(name)"].flatMap { $0.stale == true ? nil : $0 }
            let mine = summary.deviceIds.contains(own.deviceId)
            if mine, held?.revision == summary.updatedAt { continue }
            if !mine, held == nil { continue }
            do {
                let item = try await routes.item(name)
                let ownKey = item.keys.first { $0.deviceId == own.deviceId }
                let itemKey: Data
                var revision = item.updatedAt
                if let ownKey {
                    itemKey = try VaultFormat.unwrap(ownKey.wrapped, name: name, with: own.privateKey)
                } else if let held {
                    itemKey = try VaultFormat.unwrap(held.wrapped, name: name, with: vault)
                    let keys = item.keys + [VaultAPI.Key(deviceId: own.deviceId, wrapped: try VaultFormat.wrap(itemKey, name: name, to: ownPublic))]
                    revision = try await routes.putItem(name, item.ciphertext, keys, item.updatedAt)
                    healed += 1
                } else { continue }
                out.append(.init(target: "item", ref: name, revision: revision, wrapped: try VaultFormat.wrap(itemKey, name: name, to: vaultPublic)))
            } catch {
                // Changed or unreadable meanwhile: the next pass takes it again.
            }
        }
        return (out, healed)
    }

    private func entries(
        userId: String, own: Own, vault: Curve25519.KeyAgreement.PrivateKey, known: [String: VaultPasswordWrap]
    ) async -> (out: [VaultPasswordWrap], healed: Int) {
        var out: [VaultPasswordWrap] = []
        var healed = 0
        let listed = (try? await routes.entries()) ?? []
        let ownPublic = own.privateKey.publicKey.rawRepresentation
        let vaultPublic = vault.publicKey.rawRepresentation
        for summary in listed {
            // One a departed device held waits for a new key (rotateLeft), never this same one again.
            if summary.rekey { continue }
            let held = known["entry:\(summary.id)"].flatMap { $0.stale == true ? nil : $0 }
            let ownKey = summary.keys.first { $0.deviceId == own.deviceId }
            if ownKey != nil ? held?.revision == String(summary.revision) : held == nil { continue }
            let bound = EntrySeal.Bound(userId: userId, id: summary.id)
            do {
                if let ownKey {
                    let key = try EntrySeal.unwrapKey(ownKey.wrapped, bound: bound, with: own.privateKey)
                    out.append(.init(target: "entry", ref: summary.id, revision: String(summary.revision),
                                     wrapped: try EntrySeal.wrapKey(key, bound: bound, to: vaultPublic)))
                    continue
                }
                guard let held else { continue }
                let entry = try await routes.entry(summary.id)
                guard entry.id == summary.id else { continue }
                let key = try EntrySeal.unwrapKey(held.wrapped, bound: bound, with: vault)
                let next = entry.revision + 1
                func reseal(_ purpose: String, _ sealed: String) throws -> String {
                    let plain = try EntrySeal.openPart(key, purpose: purpose, bound: bound, revision: entry.revision, sealed: sealed)
                    return try EntrySeal.sealPart(key, purpose: purpose, bound: bound, revision: next, plain: plain)
                }
                let body = try EntrySeal.openPart(key, purpose: "body", bound: bound, revision: entry.revision, sealed: entry.body)
                let file = ((try? JSONSerialization.jsonObject(with: body)) as? [String: Any])
                    .flatMap { $0["file"] as? [String: Any] }.flatMap { $0["object"] as? String }
                let saved = try await routes.putEntry(
                    summary.id, try reseal("summary", entry.summary), try reseal("body", entry.body),
                    entry.keys + [VaultAPI.Key(deviceId: own.deviceId, wrapped: try EntrySeal.wrapKey(key, bound: bound, to: ownPublic))],
                    entry.revision, file.map { [$0] } ?? []
                )
                healed += 1
                out.append(.init(target: "entry", ref: summary.id, revision: String(saved),
                                 wrapped: try EntrySeal.wrapKey(key, bound: bound, to: vaultPublic)))
            } catch {
                // Changed or unreadable meanwhile: the next pass takes it again.
            }
        }
        return (out, healed)
    }
}
