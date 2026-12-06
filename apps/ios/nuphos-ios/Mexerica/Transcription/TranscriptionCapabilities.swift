import Foundation

/// What the server offers for transcription (`GET /agent/mexerica-transcription/capabilities`).
/// Nil on a server without it (404), with it off (`{}`), on another version, or with nothing the
/// person can use here: then the section is not shown at all.
struct TranscriptionCapabilities: Equatable, Sendable {
    /// The only provider of a person's own transcription key.
    static let provider = "mamute"

    let personalKey: Bool
    let managed: Bool
    /// The operator sells more minutes than the free ones.
    let overage: Bool

    /// The Voice entry in Settings opens where voice was used before or where only transcription is
    /// offered, then with just what is left to manage. With voice offered, it opens the voice screen.
    static func opensVoiceEntry(savedVoice: Bool, transcription: TranscriptionCapabilities?) -> Bool {
        savedVoice || transcription != nil
    }

    static func parse(_ data: Data) -> TranscriptionCapabilities? {
        guard let root = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
              let offer = root["transcription"] as? [String: Any],
              offer["version"] as? Int == 1 else { return nil }
        let personalKey = offer["personalKey"] as? Bool == true
        let managed = offer["managed"] as? Bool == true
        guard personalKey || managed else { return nil }
        return TranscriptionCapabilities(personalKey: personalKey, managed: managed, overage: managed && offer["overage"] as? Bool == true)
    }
}

/// The transcription offer of one sign-in. A change of account clears it at once; an answer is kept,
/// with the sign-in it was read for, only while no later read was asked.
struct TranscriptionOfferSlot {
    private var token: String?
    private var offer: TranscriptionCapabilities?
    private var generation = 0

    mutating func ask(_ token: String?) -> Int {
        generation += 1
        if self.token != token { self.token = nil; offer = nil }
        return generation
    }

    mutating func answer(_ offer: TranscriptionCapabilities?, token: String, generation asked: Int) {
        guard asked == generation else { return }
        self.token = token
        self.offer = offer
    }

    func offer(for token: String?) -> TranscriptionCapabilities? {
        token != nil && self.token == token ? offer : nil
    }
}

/// The person's managed minutes this month (`GET /agent/mexerica-transcription/usage`).
/// The server sends only numbers and a code; every word shown is this app's.
struct TranscriptionUsage: Equatable, Sendable {
    let usedMinutes: Int
    let limitMinutes: Int
    let quotaExceeded: Bool

    /// Nil for `{}`, where there is no managed service, and for an answer outside the contract.
    static func parse(_ data: Data) -> TranscriptionUsage? {
        guard let root = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
              let usage = root["usage"] as? [String: Any],
              let used = usage["usedMinutes"] as? Int, used >= 0,
              let limit = usage["limitMinutes"] as? Int, limit >= 0 else { return nil }
        return TranscriptionUsage(usedMinutes: used, limitMinutes: limit,
                                  quotaExceeded: usage["code"] as? String == "transcription_quota_exceeded")
    }
}

/// Every transcription text the person reads, in the app's language.
enum TranscriptionText {
    static func duration(minutes: Int) -> String {
        let hours = minutes / 60, rest = minutes % 60
        if hours == 0 { return String(localized: "\(rest) min") }
        if rest == 0 { return String(localized: "\(hours) h") }
        return String(localized: "\(hours) h \(rest) min")
    }

    static func used(_ usage: TranscriptionUsage) -> String {
        String(localized: "\(duration(minutes: usage.usedMinutes)) of \(duration(minutes: usage.limitMinutes)) used this month")
    }

    /// "Get more" only where the operator sells more minutes.
    static func quotaExceeded(_ usage: TranscriptionUsage, overage: Bool) -> String {
        let limit = duration(minutes: usage.limitMinutes)
        return overage
            ? String(localized: "You used your \(limit) of free transcription this month. Use your own key or get more.")
            : String(localized: "You used your \(limit) of free transcription this month. Use your own key.")
    }

    /// What a refusal from the transcription routes means; nil for a code these routes do not send.
    static func refusal(_ code: String?) -> String? {
        switch code {
        case "transcription_key_invalid": String(localized: "The provider did not accept this key.")
        case "transcription_key_malformed": String(localized: "This does not look like an API key.")
        case "transcription_key_checks_limited": String(localized: "Too many key checks. Try again later.")
        case "transcription_provider_limited": String(localized: "The provider is limiting requests. Wait a few minutes and try again.")
        case "transcription_provider_unreachable": String(localized: "Could not reach the transcription provider. Try again.")
        case "transcription_key_changed": String(localized: "The key changed while it was being saved. Try again.")
        case "transcription_key_missing": String(localized: "No key")
        default: nil
        }
    }
}
