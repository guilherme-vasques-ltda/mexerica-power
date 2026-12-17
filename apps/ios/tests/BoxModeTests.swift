import Foundation

@main
struct BoxModeTests {
    struct Device: Decodable {
        let deviceId: String
        let label: String
        let box: Box?
        struct Box: Decodable { let mode: String? }
    }

    static func main() throws {
        typealias Inventory = NewBox.Inventory<Device>
        let legacy = try JSONDecoder().decode(Inventory.self, from: Data("""
        {"devices":[{"deviceId":"old","label":"Legacy","box":{"state":"running"}}],"boxAvailable":true,"canCreateBox":true}
        """.utf8))
        let isolated = try JSONDecoder().decode(Inventory.self, from: Data("""
        {"devices":[{"deviceId":"new","label":"New Box","box":{"state":"running","mode":"isolated-v1"}},{"deviceId":"old","label":"Legacy","box":{"state":"running"}}],"boxAvailable":true,"canCreateBox":true,"boxCreationMode":"isolated-v1"}
        """.utf8))

        var requests: [String] = []
        func order(shown: Inventory, refreshed: Inventory, accepted: Bool) {
            let offered = NewBox.offered(boxAvailable: refreshed.boxAvailable, canCreateBox: refreshed.canCreateBox)
            if let path = NewBox.confirmedPath(shown: shown.boxCreationMode, refreshed: refreshed.boxCreationMode,
                                               offered: offered, accepted: accepted) {
                requests.append(path)
            }
        }
        order(shown: legacy, refreshed: legacy, accepted: false)
        order(shown: isolated, refreshed: isolated, accepted: false)
        order(shown: isolated, refreshed: legacy, accepted: true)
        order(shown: legacy, refreshed: isolated, accepted: false)
        order(shown: isolated, refreshed: isolated, accepted: true)
        precondition(requests == ["agent/devices/boxes", "agent/devices/boxes/isolated"])
        precondition(NewBox.creationPath(mode: "future-mode", accepted: true) == nil)

        let devices = isolated.devices.map { (id: $0.deviceId, label: $0.label, mode: $0.box?.mode) }
        precondition(NewBox.sharing(deviceId: "new", devices: devices)
                     == NewBox.Sharing(deviceId: "new", isolatedLabel: "New Box"))
        precondition(NewBox.sharing(deviceId: "old", devices: devices) == NewBox.Sharing(deviceId: "old"))
        precondition(NewBox.sharing(deviceId: nil, devices: devices) == nil)
        precondition(NewBox.sharing(deviceId: "new", devices: devices + devices) == nil)
        precondition(NewBox.sharing(deviceId: "old", devices: []) == nil)
        print("Box mode passed: legacy, isolated consent, changed announcement, unknown mode, and exact share target")
    }
}
