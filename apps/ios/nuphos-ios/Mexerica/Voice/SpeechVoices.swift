import Foundation

/// The model and voice that read aloud for one provider; a provider without models has none.
struct SpeechChoice: Equatable, Sendable {
    let model: String?
    let voice: String

    var json: [String: Any] { ["model": model ?? NSNull(), "voice": voice] }
}

/// What a provider offers to read aloud, with the person's current choice.
struct SpeechVoiceOffer: Equatable, Sendable {
    let models: [String]
    let voices: [String]
    var chosen: SpeechChoice
}

enum SpeechVoices {
    /// A voice name as people read it: the providers list them in lower case.
    static func label(_ voice: String) -> String { voice.prefix(1).uppercased() + voice.dropFirst() }

    /// A choice as the server confirms it; anything else is not its answer.
    static func choice(_ value: Any?) -> SpeechChoice? {
        guard let entry = value as? [String: Any], let voice = entry["voice"] as? String, !voice.isEmpty else { return nil }
        switch entry["model"] {
        case is NSNull: return SpeechChoice(model: nil, voice: voice)
        case let model as String: return SpeechChoice(model: model, voice: voice)
        default: return nil
        }
    }

    static func parseChoice(_ data: Data) -> SpeechChoice? {
        choice((try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["chosen"])
    }

    /// The offer per provider as the server sends it. A provider this app does not know is left out;
    /// a broken entry for one it knows fails the whole answer (nil), so a wrong list is never shown.
    static func parse(_ data: Data) -> [String: SpeechVoiceOffer]? {
        guard let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let voices = root["voices"] as? [String: Any] else { return nil }
        func names(_ value: Any?) -> [String]? {
            guard let list = value as? [Any] else { return nil }
            let strings = list.compactMap { ($0 as? String).flatMap { $0.isEmpty ? nil : $0 } }
            return strings.count == list.count ? strings : nil
        }
        var offers: [String: SpeechVoiceOffer] = [:]
        for provider in VoiceCapabilities.providers {
            guard let raw = voices[provider] else { continue }
            guard let entry = raw as? [String: Any], let models = names(entry["models"]),
                  let list = names(entry["voices"]), !list.isEmpty,
                  let chosen = choice(entry["chosen"]) else { return nil }
            offers[provider] = SpeechVoiceOffer(models: models, voices: list, chosen: chosen)
        }
        return offers
    }
}
