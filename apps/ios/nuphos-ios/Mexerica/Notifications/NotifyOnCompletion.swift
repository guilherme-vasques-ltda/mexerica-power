import Foundation

/// The per-phone switch "Notify when a reply is ready". A server one version behind
/// answers only `{ ok: true }`, so the switch waits until the server announces it.
enum NotifyOnCompletion {
    static let enabledKey = "push.notifyOnCompletion"
    static let supportsKey = "push.supportsNotifyOnCompletion"

    static func supports(in response: JSONValue?) -> Bool {
        response?["supports"]?["notifyOnCompletion"]?.boolValue == true
    }
}
