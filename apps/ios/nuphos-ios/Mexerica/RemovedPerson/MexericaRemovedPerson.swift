import Foundation

/// A person whose account was deleted. The server keeps their messages but anonymizes them:
/// the sender, an agent's `onBehalfOf`, a chat's owner and its participants carry
/// `removed: true` and the English "Removed person". The app shows its own label, in the app's
/// language, and a neutral face; an older server never sends the flag and nothing changes.
enum MexericaRemovedPerson {
    static var label: String { String(localized: "Removed person") }

    /// Only an exact `true`.
    static func isRemoved(_ person: JSONValue?) -> Bool { person?["removed"]?.boolValue == true }

    /// The name to show for a sender in message metadata.
    static func name(_ person: JSONValue?) -> String? {
        isRemoved(person) ? label : person?["displayName"]?.stringValue
    }
}
