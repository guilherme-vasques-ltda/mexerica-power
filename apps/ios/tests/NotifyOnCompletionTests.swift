import Foundation

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

private func json(_ text: String) -> JSONValue? {
    try? JSONDecoder().decode(JSONValue.self, from: Data(text.utf8))
}

/// The per-phone preference: a server one version behind sends no `supports`, so the
/// switch stays hidden and the phone keeps the old behaviour of alerting every reply.
@main
enum NotifyOnCompletionTests {
    static func main() {
        check(NotifyOnCompletion.supports(in: json(#"{"ok":true,"supports":{"notifyOnCompletion":true}}"#)),
              "a server announcing the preference supports it")
        check(!NotifyOnCompletion.supports(in: json(#"{"ok":true}"#)),
              "an older server without supports does not")
        check(!NotifyOnCompletion.supports(in: json(#"{"ok":true,"supports":{"notifyOnCompletion":false}}"#)),
              "an explicit false is not supported")
        check(!NotifyOnCompletion.supports(in: json(#"{"ok":true,"supports":{"notifyOnCompletion":"true"}}"#)),
              "only an exact true counts")
        check(!NotifyOnCompletion.supports(in: nil), "no response is not supported")
        check(NotifyOnCompletion.enabledKey != NotifyOnCompletion.supportsKey, "the two keys differ")
        print("Notify on completion tests passed")
    }
}
