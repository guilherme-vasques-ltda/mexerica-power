import Foundation

// The iPhone's side of the device apps contract (MEP-194), both ways: a new app only registers
// with a server that announces installations, and its frames read the way the server reads them.
private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

private func json(_ data: Data) -> [String: Any] {
    (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] ?? [:]
}

@main
struct MexericaDeviceAppsTests {
    static func main() {
        typealias Wire = MexericaDeviceAppsWire

        // A new server announces installations; an old one, or one with the feature off, does not.
        check(Wire.supportsInstallations(Data(#"{"deviceApps":{"version":1,"installations":1,"apps":[]}}"#.utf8)), "new server")
        check(Wire.supportsInstallations(Data(#"{"deviceApps":{"version":1,"installations":2,"apps":[]}}"#.utf8)), "a later install version still speaks 1")
        check(!Wire.supportsInstallations(Data(#"{"deviceApps":{"version":1,"apps":[]}}"#.utf8)), "server before installations")
        check(!Wire.supportsInstallations(Data("{}".utf8)), "feature off")
        check(!Wire.supportsInstallations(Data()), "404 body")
        check(!Wire.supportsInstallations(Data(#"{"deviceApps":{"installations":"1"}}"#.utf8)), "unreadable")

        // The registration the server's strict body takes: ios, no Notes, no id until it has one.
        let encoder = JSONEncoder()
        let first = json(try! encoder.encode(Wire.Registration(installationId: nil, label: "iPhone")))
        check(first["installationId"] == nil, "a first registration sends no id")
        check(first["platform"] as? String == "ios", "platform ios")
        check(Set(first.keys) == ["label", "platform", "operations"], "only the fields the server takes: \(first.keys)")
        let operations = first["operations"] as? [String: [String]] ?? [:]
        check(Set(operations.keys) == ["calendar", "reminders", "contacts", "location"], "no Notes on the iPhone")
        check(operations["contacts"] == ["status", "search_contacts"], "contacts read only")
        check(operations["location"] == ["status", "current_location"], "one location reading")
        let again = json(try! encoder.encode(Wire.Registration(installationId: "ios_abc", label: "iPhone")))
        check(again["installationId"] as? String == "ios_abc", "the saved id goes back")
        check(Wire.installationId(Data(#"{"installationId":"ios_abc","label":"iPhone"}"#.utf8)) == "ios_abc", "id read")
        check(Wire.installationId(Data(#"{"error":{"code":"device_app_installation_limit"}}"#.utf8)) == nil, "no id")

        // A call as the server sends it; an empty answer (204) or anything else is no call.
        let call = Wire.call(Data(#"{"call":{"t":"call","v":1,"id":"c1","session":"s","turn":"t","app":"calendar","op":"list_events","args":{"from":"2026-12-01T00:00:00Z","limit":5}}}"#.utf8))
        check(call?.id == "c1" && call?.app == "calendar" && call?.op == "list_events", "call read")
        check(call?.args["limit"] as? Int == 5, "args kept")
        check(Wire.call(Data()) == nil, "204")
        check(Wire.call(Data(#"{"call":{"t":"call","v":2,"id":"c1","app":"calendar","op":"x"}}"#.utf8)) == nil, "another version")

        // The answer the server's parseDeviceAppResult reads, once, for this call.
        let ok = json(Wire.result("c1", .success(["events": [], "truncated": false])))
        check(ok["t"] as? String == "result" && ok["v"] as? Int == 1 && ok["id"] as? String == "c1", "frame header")
        check(ok["ok"] as? Bool == true && (ok["data"] as? [String: Any])?["truncated"] as? Bool == false, "data")
        let refused = json(Wire.result("c1", .failure(.init(code: "not_authorized", message: "no access"))))
        check(refused["ok"] as? Bool == false, "refused")
        check((refused["error"] as? [String: String]) == ["code": "not_authorized", "message": "no access"], "error")
        let huge = json(Wire.result("c1", .success(["text": String(repeating: "a", count: Wire.maxResultBytes)])))
        check((huge["error"] as? [String: String])?["code"] == "failed" && huge["data"] == nil, "too large fails, nothing sent")
        print("Mexerica device apps contract passed")
    }
}
