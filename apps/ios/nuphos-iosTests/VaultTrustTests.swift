import CryptoKit
import Foundation
import Testing
@testable import nuphos_ios

/// New Vault keys go only to devices confirmed on this iPhone (MEP-658), as Desktop's
/// electron/mexerica/vault-trust.ts: a device only the server lists, or a key it swapped, is left out
/// and waits; confirming hands it what it missed.
enum VaultTrustTests {
    private static func device(_ id: String, _ key: Curve25519.KeyAgreement.PrivateKey) -> VaultAPI.Device {
        VaultAPI.Device(id: id, name: id, publicKey: key.publicKey.rawRepresentation.base64EncodedString(), state: .enrolled, computer: false)
    }

    @Test @MainActor static func run() async throws {
        let phone = Curve25519.KeyAgreement.PrivateKey()
        let laptop = Curve25519.KeyAgreement.PrivateKey()
        let stranger = Curve25519.KeyAgreement.PrivateKey()
        let me = VaultDeviceKey.Meta(deviceId: "phone", publicKey: phone.publicKey.rawRepresentation)
        let trust = VaultTrust(userId: "u1", defaults: UserDefaults(suiteName: "vault-trust-\(UUID().uuidString)")!)

        // Only this phone until the person confirms another device here; the rest wait.
        let listed = [device("phone", phone), device("laptop", laptop), device("extra", stranger)]
        #expect(try trust.confirmed(listed, me: me, ref: "item:token").map(\.id) == ["phone"])
        trust.trust(VaultTrust.print(of: listed[1].publicKey), deviceId: "laptop")
        #expect(try trust.confirmed(listed, me: me, ref: "item:token").map(\.id) == ["phone", "laptop"])
        #expect(trust.takeWaiting("extra") == ["item:token"])
        #expect(trust.takeWaiting("extra").isEmpty)

        // A confirmed device whose key the list swapped is left out.
        #expect(try trust.confirmed([device("laptop", stranger)], me: me, ref: "entry:e1").isEmpty)
        // A list giving this phone a key it does not hold is refused.
        #expect(throws: VaultTrust.WrongOwnKey.self) { try trust.confirmed([device("phone", stranger)], me: me, ref: "item:x") }

        // Confirming hands over an item it missed: the same key, wrapped for it.
        let itemKey = SymmetricKey(size: .bits256).withUnsafeBytes { Data($0) }
        var item = VaultAPI.Item(
            ciphertext: try VaultFormat.seal(Data("secret".utf8), name: "token", with: itemKey),
            keys: [VaultAPI.Key(deviceId: "phone", wrapped: try VaultFormat.wrap(itemKey, name: "token", to: phone.publicKey.rawRepresentation))],
            updatedAt: "t1"
        )
        let other = device("other", Curve25519.KeyAgreement.PrivateKey())
        let otherKey = Curve25519.KeyAgreement.PrivateKey()
        let target = device("other", otherKey)
        _ = try trust.confirmed([target], me: me, ref: "item:token")
        let routes = VaultTrust.Routes(
            devices: { [device("phone", phone), target] },
            item: { _ in item },
            put: { _, ciphertext, keys, seen in
                #expect(seen == "t1")
                item = VaultAPI.Item(ciphertext: ciphertext, keys: keys, updatedAt: "t2")
            }
        )
        await #expect(throws: VaultTrust.KeyChanged.self) {
            try await trust.confirm(other, shown: VaultTrust.print(of: other.publicKey), me: me, routes: routes, entries: nil) { phone }
        }
        _ = try trust.confirmed([target], me: me, ref: "item:token")
        let handed = try await trust.confirm(target, shown: VaultTrust.print(of: target.publicKey), me: me, routes: routes, entries: nil) { phone }
        #expect(handed == 1)
        let wrapped = try #require(item.keys.first { $0.deviceId == "other" }?.wrapped)
        #expect(try VaultFormat.unwrap(wrapped, name: "token", with: otherKey) == itemKey)
        #expect(trust.isConfirmed(target, me: me))
        // Removing a device here drops its trust; an offline one stays listed and trusted.
        let tablet = device("tablet", Curve25519.KeyAgreement.PrivateKey())
        trust.trust(VaultTrust.print(of: tablet.publicKey), deviceId: "tablet")
        trust.untrust(target)
        #expect(try trust.confirmed([device("phone", phone), target, tablet], me: me, ref: "item:y").map(\.id) == ["phone", "tablet"])
        #expect(trust.takeWaiting("other") == ["item:y"])
        // A removal drops the key compared here, even when the list shows another one at that moment.
        let laptopKey = Curve25519.KeyAgreement.PrivateKey()
        let laptopDevice = device("laptop", laptopKey)
        trust.trust(VaultTrust.print(of: laptopDevice.publicKey), deviceId: "laptop")
        trust.untrust(device("laptop", Curve25519.KeyAgreement.PrivateKey()))
        #expect(try trust.confirmed([device("phone", phone), laptopDevice], me: me, ref: "item:z").map(\.id) == ["phone"])
        // The same key under another id is not trusted (MEP-697).
        let fresh = VaultTrust(userId: "u2", defaults: UserDefaults(suiteName: "vault-trust-\(UUID().uuidString)")!)
        let laptop2 = device("laptop", Curve25519.KeyAgreement.PrivateKey())
        fresh.trust(VaultTrust.print(of: laptop2.publicKey), deviceId: "laptop")
        let again = VaultAPI.Device(id: "laptop-again", name: "l", publicKey: laptop2.publicKey, state: .enrolled, computer: false)
        #expect(try fresh.confirmed([device("phone", phone), again], me: me, ref: "item:a").map(\.id) == ["phone"])

        // Gone from a complete list: forgotten. A list without this iPhone changes nothing; offline stays listed.
        let tablet2 = device("tablet", Curve25519.KeyAgreement.PrivateKey())
        fresh.trust(VaultTrust.print(of: tablet2.publicKey), deviceId: "tablet")
        fresh.forgetAbsent([tablet2], me: me)
        #expect(fresh.isConfirmed(laptop2, me: me))
        fresh.forgetAbsent([device("phone", phone), tablet2], me: me)
        #expect(!fresh.isConfirmed(laptop2, me: me))
        #expect(fresh.isConfirmed(tablet2, me: me))
        // Handing over an item that does not exist is harmless (N9).
        let ghost = device("ghost", Curve25519.KeyAgreement.PrivateKey())
        _ = try fresh.confirmed([ghost], me: me, ref: "item:never-saved")
        let missing = VaultTrust.Routes(
            devices: { [device("phone", phone), ghost] },
            item: { _ in throw NuphosAPI.Failure.http(404, message: nil, serverCode: nil) },
            put: { _, _, _, _ in Issue.record("nothing is stored") }
        )
        #expect(try await fresh.confirm(ghost, shown: VaultTrust.print(of: ghost.publicKey), me: me, routes: missing, entries: nil) { phone } == 0)
        #expect(fresh.isConfirmed(ghost, me: me))
        print("Vault trust passed")
    }
}
