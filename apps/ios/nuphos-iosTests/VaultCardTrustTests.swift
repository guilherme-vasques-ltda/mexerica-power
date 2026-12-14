import CryptoKit
import Foundation
import Testing
@testable import nuphos_ios

/// The chat's Vault card seals only for devices confirmed on this iPhone (MEP-658), as the Vault page does.
enum VaultCardTrustTests {
    private static func device(_ id: String, _ key: Curve25519.KeyAgreement.PrivateKey, computer: MexericaVaultCard.Device.Link? = nil) -> MexericaVaultCard.Device {
        MexericaVaultCard.Device(id: id, name: id, publicKey: key.publicKey.rawRepresentation.base64EncodedString(), state: "enrolled", computerLink: computer)
    }

    @Test @MainActor static func run() throws {
        let phone = Curve25519.KeyAgreement.PrivateKey()
        let box = Curve25519.KeyAgreement.PrivateKey()
        let me = VaultDeviceKey.Meta(deviceId: "phone", publicKey: phone.publicKey.rawRepresentation)
        let trust = VaultTrust(userId: "u1", defaults: UserDefaults(suiteName: "vault-card-\(UUID().uuidString)")!)
        let computer = device("box", box, computer: .init(userId: "u1", deviceId: "dev1"))
        let target = try #require(MexericaVaultCard.target(name: "TOKEN", devices: [computer], items: [], runtimeId: "local_u1_dev1"))

        // Not confirmed here, or this iPhone not in the Vault: nothing is sealed, and the computer waits for it.
        // Reading the card queues nothing (N9); a save does.
        #expect(try MexericaVaultCardVault.confirmed(target, me: me, trust: trust, name: "TOKEN", queue: false) == nil)
        #expect(trust.takeWaiting("box").isEmpty)
        #expect(try MexericaVaultCardVault.confirmed(target, me: me, trust: trust, name: "TOKEN", queue: true) == nil)
        #expect(trust.takeWaiting("box") == ["item:TOKEN"])
        trust.trust(VaultTrust.print(of: computer.publicKey), deviceId: "box")
        #expect(try MexericaVaultCardVault.confirmed(target, me: nil, trust: trust, name: "TOKEN", queue: true) == nil)

        // The server swaps the computer's key: the comparison made here no longer matches.
        let swapped = device("box", Curve25519.KeyAgreement.PrivateKey(), computer: .init(userId: "u1", deviceId: "dev1"))
        let swappedTarget = try #require(MexericaVaultCard.target(name: "TOKEN", devices: [swapped], items: [], runtimeId: "local_u1_dev1"))
        #expect(try MexericaVaultCardVault.confirmed(swappedTarget, me: me, trust: trust, name: "TOKEN", queue: true) == nil)
        // The same computer key under another id is not the computer compared here.
        let again = MexericaVaultCard.Device(id: "box-again", name: "box", publicKey: computer.publicKey, state: "enrolled",
                                             computerLink: .init(userId: "u1", deviceId: "dev1"))
        let againTarget = try #require(MexericaVaultCard.target(name: "TOKEN", devices: [again], items: [], runtimeId: "local_u1_dev1"))
        #expect(try MexericaVaultCardVault.confirmed(againTarget, me: me, trust: trust, name: "TOKEN", queue: true) == nil)

        // The confirmed computer gets it.
        #expect(try MexericaVaultCardVault.confirmed(target, me: me, trust: trust, name: "TOKEN", queue: true)?.devices.map(\.id) == ["box"])
        print("Vault card trust passed")
    }
}
