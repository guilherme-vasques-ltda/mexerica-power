import Foundation

/// A secret the agent asks for goes to the person's Vault, never the chat (MEP-529), as on the
/// Desktop. The server marks the card `secretDestination: "vault"`; without the mark (an older
/// server) the file card stays, so neither side needs the other's version.
enum MexericaVaultCard {
    /// A Vault device as `GET /vault/devices` lists it, with the computer it is linked to.
    struct Device: Decodable, Equatable, Sendable {
        struct Link: Decodable, Equatable, Sendable {
            let userId: String
            let deviceId: String
        }

        let id: String
        let name: String
        let publicKey: String
        let state: String
        /// The computer whose agents open items shared with this device. Older servers do not say.
        let computerLink: Link?
    }

    /// An item's name and the devices it is shared with; never its value.
    struct Item: Equatable, Sendable {
        let name: String
        let updatedAt: String
        let deviceIds: [String]
    }

    /// The devices a save wraps the item for, and the version it replaces (nil for a new item).
    struct Target: Equatable, Sendable {
        let devices: [Device]
        let updatedAt: String?
        var replaces: Bool { updatedAt != nil }
    }

    /// Whether a single-secret card saves to the Vault: the server marks the call's result, and an
    /// Inbox record's input.
    static func savesToVault(input: JSONValue?, output: JSONValue?) -> Bool {
        input?["secretDestination"]?.stringValue == "vault" || output?["secretDestination"]?.stringValue == "vault"
    }

    /// The reply once saved, the Desktop's: it opens as every secret card's does, so all clients read it as saved.
    static func savedReply(_ name: String) -> String { "🔒 \(name) saved to the Vault" }

    /// An item of that name keeps its devices and is replaced; a new one goes to the one computer
    /// the conversation runs on, where its agent opens it. Nil when there is no such device: never a guess.
    static func target(name: String, devices: [Device], items: [Item], runtimeId: String?) -> Target? {
        let enrolled = devices.filter { $0.state == "enrolled" }
        if let item = items.first(where: { $0.name == name }) {
            let shared = enrolled.filter { item.deviceIds.contains($0.id) }
            return shared.isEmpty ? nil : Target(devices: shared, updatedAt: item.updatedAt)
        }
        guard let computer = localRuntime(runtimeId) else { return nil }
        let linked = enrolled.filter { $0.computerLink == computer }
        return linked.count == 1 ? Target(devices: linked, updatedAt: nil) : nil
    }

    /// `local_<userId>_<deviceId>[_provider[_instance]]`, the local runtime id
    /// (`local-runtime/address.ts`): the computer a conversation runs on.
    static func localRuntime(_ runtimeId: String?) -> Device.Link? {
        guard let runtimeId, runtimeId.hasPrefix("local_") else { return nil }
        let parts = runtimeId.dropFirst(6).split(separator: "_", omittingEmptySubsequences: false)
        guard parts.count >= 2 else { return nil }
        func segment(_ s: Substring) -> Bool {
            (1...128).contains(s.count) && s.allSatisfy { $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "-") }
        }
        guard segment(parts[0]), segment(parts[1]) else { return nil }
        return Device.Link(userId: String(parts[0]), deviceId: String(parts[1]))
    }
}
