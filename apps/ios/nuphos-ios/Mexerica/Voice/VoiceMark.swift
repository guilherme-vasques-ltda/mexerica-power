import Foundation

/// What the server says of a live call's part in a chat, for the app to show and nothing else:
/// none of it gives or takes a permission, and the app never sends, changes or removes it.
/// Each one is announced by being there: a server before it sends none, and the chat reads as
/// it always did. A shape or a value this app does not know is the same as none.

/// The mark on a message: `metadata.voice = { provider, proven }`, written only by the server.
enum MexericaVoiceMark: Equatable, Sendable {
    /// Asked aloud by the person, in a call.
    case spoken
    /// Work another chat handed over, or a Task's report: not the account holder's own words.
    case delegated

    static let delegatedProvider = "delegated"

    /// An incomplete mark (no provider string, no boolean `proven`) is no mark.
    init?(metadata: JSONValue?) {
        guard let voice = metadata?["voice"], let provider = voice["provider"]?.stringValue,
              voice["proven"]?.boolValue != nil else { return nil }
        self = provider == Self.delegatedProvider ? .delegated : .spoken
    }

    /// Never the provider's name, nor whether it was proven.
    var label: String {
        switch self {
        case .spoken: String(localized: "Sent by voice")
        case .delegated: String(localized: "Source: call")
        }
    }
}

/// Why Full Access is on and not in effect: `suspended = { by: "voice", waiting, resume? }` on
/// `GET /agent/auto-mode/bypass`, sent only while the switch is on and held.
struct MexericaVoiceSuspension: Equatable, Sendable {
    /// What the server says lifts it. Only `resume: "type"` says typing does; a finished Task alone never does.
    enum Resume: Equatable, Sendable {
        /// Typing a new request resumes it.
        case type
        /// Typing resumes it once the work still running or queued is over.
        case typeAfterTask
        /// Nothing this app may promise.
        case unknown
    }

    var resume: Resume

    init(resume: Resume) { self.resume = resume }

    /// Another `by` drops the whole field. No `waiting` is false; one that is not a boolean, no
    /// `resume` or a `resume` this app does not know leave nothing to promise.
    init?(_ value: JSONValue?) {
        guard value?["by"]?.stringValue == "voice" else { return nil }
        let waiting = value?["waiting"]
        let known = waiting == nil || waiting?.boolValue != nil
        resume = value?["resume"]?.stringValue == "type" && known ? (waiting?.boolValue == true ? .typeAfterTask : .type) : .unknown
    }

    var notice: String {
        switch resume {
        case .type: String(localized: "Full Access is suspended by a voice request. Type a new request to resume.")
        case .typeAfterTask: String(localized: "Full Access is suspended by a voice request. When the task finishes, type a new request to resume.")
        case .unknown: String(localized: "Full Access is suspended by a voice request.")
        }
    }
}

/// The Full Access switch as the server answers it: what is in effect, apart from what is drawn.
struct MexericaVoiceSwitch: Equatable, Sendable {
    /// Full Access in effect. The only value a decision or a send may read: a first message, a copy.
    var bypass: Bool
    var suspension: MexericaVoiceSuspension?

    /// What the selector draws: a held switch is on, so the person can turn it off. Never sent.
    var shown: Bool { bypass || suspension != nil }

    /// `{ enabled, bypass }` reads as it always did. A suspension counts only while Full Access
    /// is not in effect; without one the app says nothing new and promises no resuming.
    static func parse(_ data: Data) throws -> MexericaVoiceSwitch {
        let json = try JSONDecoder().decode(JSONValue.self, from: data)
        let bypass = json["bypass"]?.boolValue ?? false
        return MexericaVoiceSwitch(bypass: bypass, suspension: bypass ? nil : MexericaVoiceSuspension(json["suspended"]))
    }

    /// What picking a mode in the selector sends to `PUT /agent/auto-mode/bypass`; nil sends nothing.
    /// Held, the switch is already on: picking Full Access sends nothing and puts nothing in effect,
    /// and picking Auto Mode turns it off for good, in a chat with no message yet too: a suspension
    /// the server sent proves the chat is there. Not held, a chat with no message yet is this
    /// device's alone and sends nothing (its mode goes with its first message); any other sends
    /// only a change, as before.
    static func sent(picking on: Bool, bypass: Bool, suspended: Bool, empty: Bool) -> Bool? {
        if suspended { return on ? nil : false }
        return empty || on == bypass ? nil : on
    }
}

/// A voice request the server did not run: `code` on a reply's `turn-interrupted` part.
enum MexericaVoiceRefusal {
    static let engineClosed = "voice_engine_closed"

    /// The line shown in place of the server's own; nil for no code or one this app does not know.
    static func text(code: String?) -> String? {
        code == engineClosed ? String(localized: "This voice request was not run. Type the request in the app.") : nil
    }
}
