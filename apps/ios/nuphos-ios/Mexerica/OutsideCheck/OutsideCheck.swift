import Foundation

/// The person's own choice, off until they turn it on, and their two keys, shared with Voice (MEP-1744).
struct OutsideCheckState: Equatable, Sendable {
    /// Why the check stopped using a key: the provider refused it, or its credit or limit ran out.
    enum KeyProblem: Equatable, Sendable { case refused, limit }

    static let google = "google"
    static let openai = "openai"
    static let providers = [google, openai]

    let enabled: Bool
    let keys: [VoiceKey]
    let problems: [String: KeyProblem]

    func key(_ provider: String) -> VoiceKey? { keys.first { $0.provider == provider } }
    func works(_ provider: String) -> Bool { VoiceKey.works(provider, in: keys) }

    /// Nil for an answer this app cannot read, which is never shown as "off".
    static func parse(_ data: Data) -> OutsideCheckState? {
        guard let root = object(data), let enabled = flag(root["enabled"]),
              let keys = VoiceKey.parseList(data, providers: providers) else { return nil }
        let entries = (root["keys"] as? [Any] ?? []).compactMap { $0 as? [String: Any] }
        var problems: [String: KeyProblem] = [:]
        for key in keys {
            let said = entries.last { $0["provider"] as? String == key.provider }?["problem"] as? String
            if !key.working || said == "refused" {
                problems[key.provider] = .refused
            } else if said == "limit" {
                problems[key.provider] = .limit
            }
        }
        return OutsideCheckState(enabled: enabled, keys: keys, problems: problems)
    }

    /// Texts a day where the server offers the check; nil on an older one, or for a broken answer.
    static func readsPerDay(_ data: Data) -> Int? {
        guard let offer = object(data)?["outsideCheck"] as? [String: Any], flag(offer["readsPerDay"]) == nil,
              let reads = offer["readsPerDay"] as? Int, reads > 0 else { return nil }
        return reads
    }

    /// What a refused change says, by the server's code only.
    static func problem(_ code: String?) -> String {
        switch code {
        case "outside_check_needs_key": String(localized: "Save a working Google key first.")
        case "voice_key_invalid": String(localized: "The provider did not accept this key.")
        case "voice_key_malformed": String(localized: "This does not look like an API key.")
        case "voice_key_checks_limited": String(localized: "Too many key checks. Try again later.")
        case "voice_provider_limited": String(localized: "The provider is limiting requests. Wait a few minutes and try again.")
        case "voice_provider_unreachable": String(localized: "Could not reach the service. Try again.")
        case "voice_insecure_server": String(localized: "This check needs a server with HTTPS, to keep your keys private.")
        default: String(localized: "Could not change the hidden order check")
        }
    }

    private static func object(_ data: Data) -> [String: Any]? {
        (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
    }

    /// A JSON true or false, never the number 1 or 0.
    private static func flag(_ value: Any?) -> Bool? {
        guard let number = value as? NSNumber, CFGetTypeID(number) == CFBooleanGetTypeID() else { return nil }
        return number.boolValue
    }
}
