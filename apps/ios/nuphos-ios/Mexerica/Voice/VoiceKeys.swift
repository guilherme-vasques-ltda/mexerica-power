import Foundation

/// A saved voice key as the server shows it: never the key, only its last four characters.
struct VoiceKey: Equatable, Sendable, Identifiable {
    let provider: String
    let last4: String
    let working: Bool
    var id: String { provider }

    static func parse(_ value: Any?) -> VoiceKey? {
        guard let entry = value as? [String: Any],
              let provider = entry["provider"] as? String, VoiceCapabilities.providers.contains(provider),
              let last4 = entry["last4"] as? String, last4.count <= 4,
              let status = entry["status"] as? String, status == "ok" || status == "invalid",
              entry["checkedAt"] is String else { return nil }
        return VoiceKey(provider: provider, last4: last4, working: status == "ok")
    }

    /// Nil for a broken answer, which is never shown as "no key".
    static func parseList(_ data: Data) -> [VoiceKey]? {
        let root = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
        return (root?["keys"] as? [Any])?.compactMap(parse)
    }

    static func parseOne(_ data: Data) -> VoiceKey? {
        parse(((try? JSONSerialization.jsonObject(with: data)) as? [String: Any])?["key"])
    }

    /// How each provider is named and where a person gets a key. ElevenLabs fits here as a fourth.
    static let names = ["openai": "OpenAI", "google": "Google", "xai": "Grok (xAI)"]
    static let keyPages = [
        "openai": URL(string: "https://platform.openai.com/api-keys")!,
        "google": URL(string: "https://aistudio.google.com/apikey")!,
        "xai": URL(string: "https://console.x.ai")!,
    ]
}
