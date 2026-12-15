import CryptoKit
import Foundation

/// The Vault devices this iPhone checked itself (MEP-658, MEP-697), as Desktop's `electron/mexerica/vault-trust.ts`.
/// A new item key is wrapped only for this iPhone and the devices whose fingerprint the person compared
/// here, at approval or with "Confirm"; a device the server lists that nobody compared here is left out,
/// and gets what it missed once it is confirmed.
final class VaultTrust {
    struct WrongOwnKey: LocalizedError {
        var errorDescription: String? { String(localized: "The server lists this device with a key it does not hold.") }
    }

    struct KeyChanged: LocalizedError {
        var errorDescription: String? { String(localized: "That device’s key changed since you compared it. Nothing was confirmed.") }
    }

    /// The Vault routes a hand-over uses.
    struct Routes {
        let devices: () async throws -> [VaultAPI.Device]
        let item: (String) async throws -> VaultAPI.Item
        let put: (_ name: String, _ ciphertext: String, _ keys: [VaultAPI.Key], _ seen: String?) async throws -> Void

        static func live(token: String) -> Routes {
            Routes(
                devices: { try await VaultAPI.devices(token: token) },
                item: { try await VaultAPI.item(token: token, name: $0) },
                put: { try await VaultAPI.put(token: token, name: $0, ciphertext: $1, keys: $2, seen: $3) }
            )
        }
    }

    private let defaults: UserDefaults
    private let trustedKey: String
    private let waitingKey: String
    private let boundKey: String

    init(userId: String, defaults: UserDefaults = .standard) {
        self.defaults = defaults
        trustedKey = "mexerica.vaultTrust.\(userId).trusted"
        waitingKey = "mexerica.vaultTrust.\(userId).waiting"
        boundKey = "mexerica.vaultTrust.\(userId).bound"
    }

    static func print(of publicKey: String) -> String { VaultFormat.fingerprint(Data(base64Encoded: publicKey) ?? Data()) }

    private var trusted: Set<String> {
        get { Set(defaults.stringArray(forKey: trustedKey) ?? []) }
        set { defaults.set(newValue.sorted(), forKey: trustedKey) }
    }

    /// `deviceId\tfingerprint` for each comparison made here, so a removal drops what was compared.
    private var bound: Set<String> {
        get { Set(defaults.stringArray(forKey: boundKey) ?? []) }
        set { defaults.set(newValue.sorted(), forKey: boundKey) }
    }

    private var waiting: Set<String> {
        get { Set(defaults.stringArray(forKey: waitingKey) ?? []) }
        set { defaults.set(newValue.sorted(), forKey: waitingKey) }
    }

    /// This iPhone, or a device whose id and fingerprint were compared here: the same key under another id is not.
    func isConfirmed(_ device: VaultAPI.Device, me: VaultDeviceKey.Meta) -> Bool {
        device.id == me.deviceId || bound.contains("\(device.id)\t\(Self.print(of: device.publicKey))")
    }

    func trust(_ print: String, deviceId: String) {
        trusted.insert(print)
        bound.insert("\(deviceId)\t\(print)")
    }

    /// Forgets the compared devices a complete list of this vault (`listed`, read whole) no longer has, and what
    /// they waited for: removed on another device, they are not trusted if they come back. Only this iPhone's
    /// record changes, never an item or entry. A list without this iPhone enrolled is not this vault's and
    /// changes nothing; an offline device is still listed, so it keeps its trust.
    func forgetAbsent(_ listed: [VaultAPI.Device], me: VaultDeviceKey.Meta) {
        guard listed.contains(where: { $0.id == me.deviceId && $0.state == .enrolled }) else { return }
        let present = Set(listed.map(\.id))
        let id = { (entry: String) in String(entry.split(separator: "\t", maxSplits: 1)[0]) }
        let print = { (entry: String) in String(entry.split(separator: "\t", maxSplits: 1)[1]) }
        let gone = bound.filter { id($0) != me.deviceId && !present.contains(id($0)) }
        guard !gone.isEmpty else { return }
        bound.subtract(gone)
        let keptPrints = Set(bound.map(print))
        trusted.subtract(Set(gone.map(print)).subtracting(keptPrints))
        let goneIds = Set(gone.map(id))
        waiting = waiting.filter { !goneIds.contains(id($0)) }
    }

    /// The devices in `listed` a new key may go to, without queueing anything for the rest.
    func confirmedOnly(_ listed: [VaultAPI.Device], me: VaultDeviceKey.Meta) throws -> [VaultAPI.Device] {
        if listed.contains(where: { $0.id == me.deviceId && Data(base64Encoded: $0.publicKey) != me.publicKey }) { throw WrongOwnKey() }
        return listed.filter { isConfirmed($0, me: me) }
    }

    /// Removing `device` here takes back the trust in its key and what it was waiting for: listed again
    /// later, it is not trusted until compared again. An offline device stays listed and keeps its trust.
    func untrust(_ device: VaultAPI.Device) {
        let compared = bound.filter { $0.hasPrefix("\(device.id)\t") }
        bound.subtract(compared)
        trusted.subtract(compared.map { String($0.split(separator: "\t", maxSplits: 1)[1]) })
        trusted.remove(Self.print(of: device.publicKey))
        waiting = waiting.filter { !$0.hasPrefix("\(device.id)\t") }
    }

    /// The devices in `listed` a new key for `ref` (`item:NAME` or `entry:ID`) may go to; the rest wait for it.
    func confirmed(_ listed: [VaultAPI.Device], me: VaultDeviceKey.Meta, ref: String) throws -> [VaultAPI.Device] {
        if listed.contains(where: { $0.id == me.deviceId && Data(base64Encoded: $0.publicKey) != me.publicKey }) { throw WrongOwnKey() }
        let left = listed.filter { !isConfirmed($0, me: me) }
        if !left.isEmpty { waiting.formUnion(left.map { "\($0.id)\t\(ref)" }) }
        return listed.filter { isConfirmed($0, me: me) }
    }

    /// Forgets every device compared here and what they waited for: the Vault was started again (MEP-731).
    func forgetAll() {
        defaults.removeObject(forKey: trustedKey)
        defaults.removeObject(forKey: waitingKey)
        defaults.removeObject(forKey: boundKey)
    }

    /// What `deviceId` missed, taken off the list.
    func takeWaiting(_ deviceId: String) -> [String] {
        let mine = waiting.filter { $0.hasPrefix("\(deviceId)\t") }
        waiting.subtract(mine)
        return mine.sorted().map { String($0.split(separator: "\t", maxSplits: 1)[1]) }
    }

    /// Trusts `device` after the person compared `shown` on both screens, then hands it what it missed: an
    /// item gets the same key wrapped for it, an entry is sealed again for it. Returns how many it got.
    @discardableResult
    func confirm(
        _ device: VaultAPI.Device, shown: String, me: VaultDeviceKey.Meta, routes: Routes, entries: EntryClient?,
        privateKey: () async throws -> Curve25519.KeyAgreement.PrivateKey
    ) async throws -> Int {
        let current = try await routes.devices().first { $0.id == device.id }
        guard let current, current.state == .enrolled, Self.print(of: current.publicKey) == shown else { throw KeyChanged() }
        trust(shown, deviceId: device.id)
        var handed = 0
        for ref in takeWaiting(device.id) {
            let name = String(ref.drop(while: { $0 != ":" }).dropFirst())
            let done = ref.hasPrefix("item:")
                ? (try? await handItem(name, to: current, me: me, routes: routes, privateKey: privateKey)) ?? false
                : (try? await handEntry(name, to: current.id, entries: entries)) ?? false
            if done { handed += 1 }
        }
        return handed
    }

    private func handItem(
        _ name: String, to: VaultAPI.Device, me: VaultDeviceKey.Meta, routes: Routes,
        privateKey: () async throws -> Curve25519.KeyAgreement.PrivateKey
    ) async throws -> Bool {
        let item = try await routes.item(name)
        guard !item.keys.contains(where: { $0.deviceId == to.id }),
              let mine = item.keys.first(where: { $0.deviceId == me.deviceId }) else { return false }
        let itemKey = try VaultFormat.unwrap(mine.wrapped, name: name, with: try await privateKey())
        let wrapped = try VaultFormat.wrap(itemKey, name: name, to: Data(base64Encoded: to.publicKey) ?? Data())
        try await routes.put(name, item.ciphertext, item.keys + [VaultAPI.Key(deviceId: to.id, wrapped: wrapped)], item.updatedAt)
        return true
    }

    private func handEntry(_ id: String, to: String, entries: EntryClient?) async throws -> Bool {
        guard let entries else { return false }
        let opened = try await entries.read(id)
        guard !opened.deviceIds.contains(to) else { return false }
        try await entries.save(opened.entry, id: id, revision: opened.revision, deviceIds: opened.deviceIds + [to])
        return true
    }
}
