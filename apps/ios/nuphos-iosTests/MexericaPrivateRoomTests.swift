// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import Foundation
import Testing
@testable import nuphos_ios

@Suite struct MexericaPrivateRoomTests {
    // The CLI's fixed vector (apps/desktop/electron/vault/crypto.test.ts):
    // private key 0x11 x 32, item key 0x22 x 32, item "github-token".
    private let cliPrivate = Data(repeating: 0x11, count: 32)
    private let cliItemKey = Data(repeating: 0x22, count: 32)
    private let cliPublic = "e06Qm75//kTEZaIgA31gjuNYl9Me+XLwf3SJLLD3PxM="
    private let cliFingerprint = "D19B-F3F0-8278-2C87-B783"
    private let cliWrapped = "DLhrFkE1hgChQy3jTc0W87HZBTGOjG0c/oUm4cAgBlvHWhJ3SaCq9zIcBSUFkR0fMWfD84axVHZj+0jveXqArLuWR5oTnwXsJd+rUT5M3Zo="
    private let cliSealed = "62kjfgR0VtLvMfSScbFoakfj5xH1qgtso2+Ads8wl1bbsnejc3W1"

    // Canonical v3 (MEP-396): in a private room the client-minted roomId
    // binds the wrap via HPKE info and the packet seal via AAD. Fictitious
    // uuids here; the vault vector below keeps its own original parameters
    // (info = wrap label, AAD = "github-token") and does not mix the two.
    private let roomId = "00000000-0000-4000-8000-000000000001"
    private let otherRoomId = "00000000-0000-4000-8000-000000000002"

    // Common v3 vector (generated from the Desktop vault, corrected):
    // same device private key, room key 0x22 x 32, HPKE info binds the
    // roomId and the AAD is empty; the packet seal is unchanged.
    private let v3Wrapped = "bR43paL+8kld0RMozB3o5AGrAlHn/BuC4NxOaZtCkQwJfFy8T3vP3bdnHqMaKqPo4V7ctGHs3aIYl5aW9c1mL9kVC2VIAP4mIJc2oad+QnE="
    private let v3Sealed = "5FVdXyAk/Vx/AfztTZyhZT64vg++V7a38cbNqFXi6eUmDq1UWVf6SqR0JIQjRY+Pba9WZEIRaNCpeFHSVByy"
    private let v3Text = "conversa privada \u{2014} vetor comum v3"

    @Test func opensWhatTheCliWrappedAndSealed() throws {
        let publicKey = try MexericaPrivateRoomCrypto.publicKey(fromPrivate: cliPrivate)
        #expect(publicKey.base64EncodedString() == cliPublic)
        #expect(MexericaPrivateRoomCrypto.fingerprint(publicKey: publicKey) == cliFingerprint)
        let itemKey = try MexericaPrivateRoomCrypto.unwrap(cliWrapped, name: "github-token", privateKey: cliPrivate)
        #expect(itemKey == cliItemKey)
        let plain = try MexericaPrivateRoomCrypto.open(itemKey: itemKey, name: "github-token", ciphertext: cliSealed)
        #expect(String(data: plain, encoding: .utf8) == "ghp_example")
    }

    @Test func opensTheCommonV3Vector() throws {
        // Library HPKE (CryptoKit / swift-crypto), v3 parameters: info binds
        // the roomId, AAD empty. The packet seal still binds it as AAD.
        let itemKey = try MexericaPrivateRoomCrypto.unwrapRoom(v3Wrapped, roomId: roomId, privateKey: cliPrivate)
        #expect(itemKey == cliItemKey)
        let plain = try MexericaPrivateRoomCrypto.open(itemKey: itemKey, name: roomId, ciphertext: v3Sealed)
        #expect(String(data: plain, encoding: .utf8) == v3Text)
        // Another roomId means another info: the wrap must not open.
        #expect(throws: (any Error).self) { try MexericaPrivateRoomCrypto.unwrapRoom(v3Wrapped, roomId: otherRoomId, privateKey: cliPrivate) }
        // Nor does the legacy vault parameter set open a v3 room wrap.
        #expect(throws: (any Error).self) { try MexericaPrivateRoomCrypto.unwrap(v3Wrapped, name: roomId, privateKey: cliPrivate) }
        #expect(throws: (any Error).self) { try MexericaPrivateRoomCrypto.open(itemKey: itemKey, name: otherRoomId, ciphertext: v3Sealed) }
    }

    @Test func aRoomKeyRoundTripsAndBindsToTheRoomId() throws {
        let roomKey = MexericaPrivateRoomCrypto.newRoomKey()
        let sealed = try MexericaPrivateRoomCrypto.seal(itemKey: roomKey, name: roomId, value: Data("oi".utf8))
        #expect(String(data: try MexericaPrivateRoomCrypto.open(itemKey: roomKey, name: roomId, ciphertext: sealed), encoding: .utf8) == "oi")
        // Packet from another room (other roomId) must be rejected.
        #expect(throws: (any Error).self) { try MexericaPrivateRoomCrypto.open(itemKey: roomKey, name: otherRoomId, ciphertext: sealed) }
        // Tampered packet must be rejected.
        var tampered = Data(base64Encoded: sealed)!
        tampered[tampered.count - 1] ^= 0x01
        #expect(throws: (any Error).self) { try MexericaPrivateRoomCrypto.open(itemKey: roomKey, name: roomId, ciphertext: tampered.base64EncodedString()) }
    }

    @Test func aWrappedKeyOpensOnlyForItsDeviceAndName() throws {
        let device = cliPrivate
        let publicKey = try MexericaPrivateRoomCrypto.publicKey(fromPrivate: device)
        let itemKey = Data(repeating: 7, count: 32)
        let wrapped = try MexericaPrivateRoomCrypto.wrapRoom(itemKey: itemKey, roomId: roomId, toPublicKey: publicKey)
        #expect(try MexericaPrivateRoomCrypto.unwrapRoom(wrapped, roomId: roomId, privateKey: device) == itemKey)
        #expect(throws: (any Error).self) { try MexericaPrivateRoomCrypto.unwrapRoom(wrapped, roomId: otherRoomId, privateKey: device) }
        let other = Data(repeating: 0x33, count: 32)
        #expect(throws: (any Error).self) { try MexericaPrivateRoomCrypto.unwrapRoom(wrapped, roomId: roomId, privateKey: other) }
    }

    @Test func aVaultDeviceCarriesTheComputerItIsLinkedTo() throws {
        // `GET /vault/devices`: `computer` is a flag, `computerLink` is the link.
        let json = #"""
        [{"id":"host","name":"Mac","publicKey":"a2V5","state":"enrolled","computer":true,
          "createdAt":"2026-12-09T00:00:00.000Z","computerLink":{"userId":"u1","deviceId":"d1"}},
         {"id":"phone","name":"iPhone","publicKey":"a2V5","state":"enrolled","computer":false,
          "createdAt":"2026-12-09T00:00:00.000Z"}]
        """#
        let devices = try JSONDecoder().decode([MexericaPrivateRoomAPI.VaultDevice].self, from: Data(json.utf8))
        #expect(devices.map(\.computerDeviceId) == ["d1", nil])
        #expect(devices.map(\.computerUserId) == ["u1", nil])
    }
}
