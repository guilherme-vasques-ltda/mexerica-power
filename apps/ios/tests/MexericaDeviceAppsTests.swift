import Foundation

// The iPhone's side of the device apps contract (MEP-194), both ways: a new app only registers
// with a server that announces installations, and its frames read the way the server reads them.
private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

private func json(_ data: Data) -> [String: Any] {
    (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] ?? [:]
}

private final class ServeLog {
    var ran = 0
    var sent: [Data] = []
}

@main
struct MexericaDeviceAppsTests {
    static func main() async {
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

        // The install's secret: given once by the server, sent back only with its own id.
        check(first["credential"] == nil, "a first registration sends no secret")
        let kept = json(try! encoder.encode(Wire.Registration(installationId: "ios_abc", credential: "idc_s", label: "iPhone")))
        check(kept["credential"] as? String == "idc_s" && kept["installationId"] as? String == "ios_abc", "id and secret go back")
        check(Wire.enrolled(Data(#"{"installationId":"ios_abc","credential":"idc_s"}"#.utf8)) == .init(id: "ios_abc", credential: "idc_s"), "a new install's secret")
        check(Wire.enrolled(Data(#"{"installationId":"ios_abc"}"#.utf8)) == .init(id: "ios_abc", credential: nil), "a kept install gets no secret")
        check(Wire.enrolled(Data(#"{"credential":"idc_s"}"#.utf8)) == nil, "no id, no install")
        check(Wire.credentialHeader == "x-mexerica-device-credential", "the header the server reads")

        // Past its deadline the server answers 401 with its own code; registering again renews it.
        let lapsed = Data(#"{"error":{"code":"device_credential_expired","message":"Register this iPhone again"}}"#.utf8)
        check(Wire.credentialExpired(status: 401, lapsed), "an expired secret is renewed")
        check(!Wire.credentialExpired(status: 403, Data(#"{"error":{"code":"device_credential_invalid"}}"#.utf8)), "a wrong secret is not renewed")
        check(!Wire.credentialExpired(status: 401, Data(#"{"error":{"code":"unauthorized"}}"#.utf8)), "an ended session is not renewed")
        check(!Wire.credentialExpired(status: 401, Data()), "a bare 401 is not renewed")
        check(!Wire.credentialExpired(status: 200, lapsed), "only a 401")
        let rotated = json(try! encoder.encode(Wire.Registration(installationId: "ios_abc", credential: "idc_old", label: "iPhone")))
        check(rotated["credential"] as? String == "idc_old", "the renewal sends the expired secret with its id")
        check(Wire.enrolled(Data(#"{"installationId":"ios_abc","credential":"idc_new"}"#.utf8)) == .init(id: "ios_abc", credential: "idc_new"), "the same install with a new secret")

        // The id and secret are kept per server and account; a secret goes back only where it came from.
        let cloud = URL(string: "https://api.mexerica.app")!
        let own = URL(string: "https://mexerica.example.org:8443/api")!
        let ana = Wire.keychainKeys(server: cloud, userId: "user-ana")
        check(ana != nil && ana!.installation != ana!.credential, "an id key and a secret key")
        check(ana!.installation.contains("https://api.mexerica.app") && ana!.installation.contains("user-ana"), "the key names the server and the account")
        check(ana == Wire.keychainKeys(server: URL(string: "HTTPS://API.mexerica.app/v1")!, userId: "user-ana"), "the same origin, whatever the path or case")
        check(ana != Wire.keychainKeys(server: own, userId: "user-ana"), "another server keeps its own")
        check(ana != Wire.keychainKeys(server: URL(string: "http://api.mexerica.app")!, userId: "user-ana"), "another scheme keeps its own")
        check(ana != Wire.keychainKeys(server: URL(string: "https://api.mexerica.app:444")!, userId: "user-ana"), "another port keeps its own")
        check(ana != Wire.keychainKeys(server: cloud, userId: "user-bia"), "another account keeps its own")
        check(Wire.keychainKeys(server: URL(string: "file:///tmp")!, userId: "user-ana") == nil, "no host, no key")
        check(Wire.keychainKeys(server: cloud, userId: "") == nil, "no account, no key")
        check(Wire.mayCarrySecret(to: cloud.appending(path: "agent/x"), givenBy: cloud), "the secret goes to its own server")
        check(!Wire.mayCarrySecret(to: own.appending(path: "agent/x"), givenBy: cloud), "never to another server")
        check(!Wire.mayCarrySecret(to: URL(string: "https://api.mexerica.app.evil.test/agent")!, givenBy: cloud), "never to a look-alike host")

        // A change or removal needs the id and the whole expected set, the same as the Mac's helper.
        func code(_ op: String, _ args: [String: Any]) -> String? {
            do { _ = try Wire.expected(op, args); return nil } catch let failure as Wire.Failure { return failure.code } catch { return "?" }
        }
        let event: [String: Any] = ["start": "2026-12-01T10:00:00Z", "title": "Dentist"]
        for op in ["update_event", "delete_event"] {
            check(code(op, ["id": "e1", "expected": event]) == nil, "\(op) with all of expected")
            check(code(op, ["id": "e1", "expected": ["start": "2026-12-01T10:00:00Z"]]) == "invalid", "\(op) without expected.title")
            check(code(op, ["id": "e1", "expected": ["title": "Dentist"]]) == "invalid", "\(op) without expected.start")
            check(code(op, ["id": "e1"]) == "invalid", "\(op) without expected")
            check(code(op, ["id": "e1", "expected": "x"]) == "invalid", "\(op) with expected not an object")
            check(code(op, ["id": "e1", "expected": ["start": "2026-12-01T10:00:00Z", "title": NSNull()]]) == "invalid", "\(op) with a null title")
            check(code(op, ["expected": event]) == "invalid", "\(op) without id")
        }
        for op in ["update_reminder", "delete_reminder"] {
            check(code(op, ["id": "r1", "expected": ["title": ""]]) == nil, "\(op) with all of expected, an empty title is a title")
            check(code(op, ["id": "r1", "expected": [String: Any]()]) == "invalid", "\(op) without expected.title")
            check(code(op, ["id": "r1", "expected": ["title": 3]]) == "invalid", "\(op) with a title not a string")
        }
        check(code("create_event", [:]) == nil, "a creation needs no expected")
        check(Wire.expectedFields == ["update_event": ["start", "title"], "delete_event": ["start", "title"],
                                      "update_reminder": ["title"], "delete_reminder": ["title"]], "the Mac's sets")

        // list_events reads at most 92 days, in order, the same as the Mac's helper.
        func rangeCode(_ days: Double) -> String? {
            let from = Date(timeIntervalSince1970: 1_800_000_000)
            do { try Wire.checkRange(from: from, to: from.addingTimeInterval(days * 86_400)); return nil }
            catch let failure as Wire.Failure { return failure.code } catch { return "?" }
        }
        check(rangeCode(92) == nil, "92 days")
        check(rangeCode(92.01) == "invalid", "longer than 92 days")
        check(rangeCode(-1) == "invalid", "to before from")

        // A cancelled wait (background, another account) runs nothing and answers nothing.
        let sample = Wire.Call(id: "c9", app: "calendar", op: "list_events", args: [:])
        let log = ServeLog()
        let served = try! await Wire.serve(sample, run: { _ in log.ran += 1; return .success([:]) }) { log.sent.append($0) }
        check(served && log.ran == 1 && log.sent.count == 1, "a live wait runs and answers once")
        log.ran = 0
        log.sent = []
        let before = Task {
            try await Wire.serve(sample, run: { _ in log.ran += 1; return .success([:]) }) { log.sent.append($0) }
        }
        before.cancel()
        let ranBefore = try! await before.value
        check(!ranBefore && log.ran == 0 && log.sent.isEmpty, "cancelled before running: nothing runs or answers")
        let during = Task {
            try await Wire.serve(sample, run: { _ in
                log.ran += 1
                withUnsafeCurrentTask { $0?.cancel() }
                return .success(["latitude": 1])
            }) { log.sent.append($0) }
        }
        let ranDuring = try! await during.value
        check(!ranDuring && log.ran == 1 && log.sent.isEmpty, "cancelled while running: no answer is sent")
        print("Mexerica device apps contract passed")
    }
}
