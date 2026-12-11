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

    // Canonical v2 (MEP-396): in a private room the vault name is exactly the
    // client-minted roomId. Fictitious uuids here; the vault vector above
    // keeps its own original name ("github-token") and does not mix the two.
    private let roomId = "00000000-0000-4000-8000-000000000001"
    private let otherRoomId = "00000000-0000-4000-8000-000000000002"

    // Common v2 vector (generated from the Desktop vault): same device
    // private key, room key 0x22 x 32, nome = roomId uuid, raw UTF-8 text.
    private let v2Wrapped = "lyuaM2NYzhq4KQ9Re1YhHtEOVO2kLmGusqrj4rtXU0Adu5jhJA6l8mzIyFESqplMahfDGIf5OvBKT/figHWPGDJk0/J/X1LRjCtYLhWCm+E="
    private let v2Sealed = "rop5KmfUch7MNkp/bur7nfTPKv9xgOG87zieNHJF3MNJinxoHGqoMnKua4ku47p2izIOhJ5G90Cryav0nqnN"
    private let v2Text = "conversa privada \u{2014} vetor comum v2"

    @Test func opensWhatTheCliWrappedAndSealed() throws {
        let publicKey = try MexericaPrivateRoomCrypto.publicKey(fromPrivate: cliPrivate)
        #expect(publicKey.base64EncodedString() == cliPublic)
        #expect(MexericaPrivateRoomCrypto.fingerprint(publicKey: publicKey) == cliFingerprint)
        let itemKey = try MexericaPrivateRoomCrypto.unwrap(cliWrapped, name: "github-token", privateKey: cliPrivate)
        #expect(itemKey == cliItemKey)
        let plain = try MexericaPrivateRoomCrypto.open(itemKey: itemKey, name: "github-token", ciphertext: cliSealed)
        #expect(String(data: plain, encoding: .utf8) == "ghp_example")
    }

    @Test func opensTheCommonV2Vector() throws {
        // Library HPKE (CryptoKit / swift-crypto), nome exactly the roomId.
        let itemKey = try MexericaPrivateRoomCrypto.unwrap(v2Wrapped, name: roomId, privateKey: cliPrivate)
        #expect(itemKey == cliItemKey)
        let plain = try MexericaPrivateRoomCrypto.open(itemKey: itemKey, name: roomId, ciphertext: v2Sealed)
        #expect(String(data: plain, encoding: .utf8) == v2Text)
        // The same bytes under the vault's other name must not open.
        #expect(throws: (any Error).self) { try MexericaPrivateRoomCrypto.unwrap(v2Wrapped, name: "github-token", privateKey: cliPrivate) }
        #expect(throws: (any Error).self) { try MexericaPrivateRoomCrypto.open(itemKey: itemKey, name: otherRoomId, ciphertext: v2Sealed) }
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
        let wrapped = try MexericaPrivateRoomCrypto.wrap(itemKey: itemKey, name: roomId, toPublicKey: publicKey)
        #expect(try MexericaPrivateRoomCrypto.unwrap(wrapped, name: roomId, privateKey: device) == itemKey)
        #expect(throws: (any Error).self) { try MexericaPrivateRoomCrypto.unwrap(wrapped, name: otherRoomId, privateKey: device) }
        let other = Data(repeating: 0x33, count: 32)
        #expect(throws: (any Error).self) { try MexericaPrivateRoomCrypto.unwrap(wrapped, name: roomId, privateKey: other) }
    }
}
