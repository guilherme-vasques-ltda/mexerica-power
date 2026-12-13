import Foundation

// The Vault card on iPhone (MEP-529): which card saves to the Vault, the reply, and the devices it is wrapped for.
@main
struct MexericaVaultCardTests {
    static func check(_ ok: Bool, _ what: String) {
        if !ok { print("FAIL: \(what)"); exit(1) }
        print("ok: \(what)")
    }

    typealias Card = MexericaVaultCard

    static func device(_ id: String, state: String = "enrolled", link: (String, String)? = nil) -> Card.Device {
        Card.Device(id: id, name: "\(id) name", publicKey: "", state: state,
                    computerLink: link.map { Card.Device.Link(userId: $0.0, deviceId: $0.1) })
    }

    static func main() {
        let marked = JSONValue.object(["secretDestination": .string("vault")])
        check(Card.savesToVault(input: nil, output: marked), "the call's result carries the mark")
        check(Card.savesToVault(input: marked, output: nil), "an Inbox record carries it on its input")
        check(!Card.savesToVault(input: .object(["secretName": .string("KEY")]), output: .object(["ok": .bool(true)])),
              "an older server marks nothing: the file card stays")
        check(!Card.savesToVault(input: .object(["secretDestination": .string("file")]), output: nil), "only the Vault mark counts")

        check(Card.savedReply("BOAT_API_KEY") == "🔒 BOAT_API_KEY saved to the Vault", "the reply names only the secret, as the Desktop's")
        check(Card.savedReply("KEY").hasPrefix("🔒 KEY saved to "), "every client reads the reply as saved")

        let laptop = device("laptop", link: ("u1", "dev-1"))
        let other = device("other", link: ("u1", "dev-2"))
        let phone = device("phone")
        let pending = device("pending", state: "pending", link: ("u1", "dev-1"))
        let all = [laptop, other, phone, pending]

        let fresh = Card.target(name: "KEY", devices: all, items: [], runtimeId: "local_u1_dev-1_claude_abc")
        check(fresh == Card.Target(devices: [laptop], updatedAt: nil), "a new item goes to the computer the Bot runs on")
        check(fresh?.replaces == false, "a new item is saved, not replaced")
        check(Card.target(name: "KEY", devices: all, items: [], runtimeId: "local_u2_dev-1") == nil,
              "the same device id of another person's computer is not it")
        check(Card.target(name: "KEY", devices: all, items: [], runtimeId: "nuphos") == nil, "a cloud runtime has no computer to open it")
        check(Card.target(name: "KEY", devices: all, items: [], runtimeId: nil) == nil, "no runtime, no guess")
        check(Card.target(name: "KEY", devices: [pending, phone], items: [], runtimeId: "local_u1_dev-1") == nil,
              "a computer still waiting for approval holds no key")
        check(Card.target(name: "KEY", devices: [laptop, device("twin", link: ("u1", "dev-1"))], items: [], runtimeId: "local_u1_dev-1") == nil,
              "two devices linked to one computer: no guess")

        let item = Card.Item(name: "KEY", updatedAt: "2026-12-13T00:00:00.000Z", deviceIds: ["phone", "other", "gone"])
        let replace = Card.target(name: "KEY", devices: all, items: [item], runtimeId: "local_u1_dev-1")
        check(replace == Card.Target(devices: [other, phone], updatedAt: item.updatedAt),
              "an existing item keeps its enrolled devices and the version it replaces")
        check(replace?.replaces == true, "an existing name is replaced")
        check(Card.target(name: "KEY", devices: [laptop], items: [item], runtimeId: "local_u1_dev-1") == nil,
              "an item none of whose devices is enrolled is not shared with a new one")

        let listed = Data(#"{"devices":[{"id":"a","name":"Mac","publicKey":"k","state":"enrolled","computer":false,"createdAt":"t","computerLink":{"userId":"u1","deviceId":"dev-1"}},{"id":"b","name":"iPhone","publicKey":"k","state":"pending","computer":false,"createdAt":"t"}]}"#.utf8)
        struct Reply: Decodable { let devices: [Card.Device] }
        let devices = (try? JSONDecoder().decode(Reply.self, from: listed))?.devices
        check(devices?.first?.computerLink == Card.Device.Link(userId: "u1", deviceId: "dev-1"), "the server's computerLink is read")
        check(devices?.count == 2 && devices?[1].computerLink == nil, "a device without a link is still listed")

        check(Card.localRuntime("local_u1_dev-1") == Card.Device.Link(userId: "u1", deviceId: "dev-1"), "a bare local runtime id")
        check(Card.localRuntime("local_u1") == nil, "a runtime id without its device")
        check(Card.localRuntime("local__dev") == nil, "an empty user id")
        check(Card.localRuntime("local_u1_dev/1") == nil, "a device id outside the alphabet")
        print("MexericaVaultCardTests passed")
    }
}
