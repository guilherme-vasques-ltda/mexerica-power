import Foundation

@main
struct McpDeviceBindingTests {
    static func main() throws {
        let data = try Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[1]))
        let vectors = try JSONSerialization.jsonObject(with: data) as! [String: Any]
        let expected = vectors["expected"] as! [String: Any]
        let cases = vectors["cases"] as! [[String: Any]]
        for item in cases {
            let row = expected.merging(item["change"] as! [String: Any]) { _, new in new }
            let key = Data(repeating: 1, count: 32)
            let registered = row["ownKey"] as! Bool ? key : Data(repeating: 2, count: 32)
            let current = McpDeviceBinding.matchesDevice(
                expected["deviceId"] as! String, key, row["deviceId"] as! String, registered,
                row["enrolled"] as! Bool, row["unlocked"] as! Bool)
            let accepted = current && McpDeviceBinding.matchesReadScope(
                row["approved"] as! [String], row["granted"] as! [String], row["ttl"] as? Int)
            precondition(accepted == (item["allowed"] as! Bool))
        }
        precondition(!McpDeviceBinding.matchesDevice("a", Data(), "a", Data(), true, true))
        print("McpDeviceBindingTests: \(cases.count) vectors passed")
    }
}
