import Foundation

/// This sign-in's saved keys as the app knows them. Until they are read, or when the read failed, nothing
/// says "no key".
enum VoiceKeysRead {
    case loading
    case failed
    case read([VoiceKey])

    /// The keys read with the offer: a list, or a refusal (4xx) like a server without voice, is an answer; a server
    /// error (5xx) or a lost connection is a failed read, never "no key".
    static func after(read: [VoiceKey]?, refusedStatus: Int?) -> VoiceKeysRead {
        let after = VoiceKey.afterRead(previous: [], read: read, refusedStatus: refusedStatus)
        return after.offline ? .failed : .read(after.keys)
    }

    /// The keys once read; nil while loading or after a failed read.
    var keys: [VoiceKey]? { if case .read(let keys) = self { keys } else { nil } }
}

/// A block of the Voice screen a key can serve.
enum VoiceUse: Equatable, Sendable {
    case dictation, botVoice, liveConversation, transcription
}

/// A saved voice key as the server shows it: never the key, only its last four characters.
struct VoiceKey: Equatable, Sendable, Identifiable {
    let provider: String
    let last4: String
    let working: Bool
    /// When the server last saved or checked the key: the same key saved again gets a new one.
    var checkedAt: String = ""
    var id: String { provider }

    /// The saved keys shown only to be removed: where the offer has no keys to manage, because voice
    /// is off, AI sharing was withdrawn or the server is on plain HTTP.
    static func onlyToRemove(offer: VoiceCapabilities?, saved: [VoiceKey]) -> [VoiceKey] {
        offer?.keys.isEmpty == false ? [] : saved
    }

    /// The saved keys after reading them again, and whether to offer a retry. A list or a refusal (4xx),
    /// like a server without voice, is an answer; a server error (5xx) or a lost connection says nothing
    /// about the keys, so the last list stays. `refusedStatus` is the HTTP status of a refusal, nil otherwise.
    static func afterRead(previous: [VoiceKey], read: [VoiceKey]?, refusedStatus: Int?) -> (keys: [VoiceKey], offline: Bool) {
        if let read { return (read, false) }
        if let refusedStatus, refusedStatus < 500 { return ([], false) }
        return (previous, true)
    }

    /// Seeing or removing one's own saved keys is an account action: it carries no AI sharing notice,
    /// so the server never refuses it for consent. Every other voice route carries it.
    static func isOwnerRequest(method: String, path: String) -> Bool {
        switch method {
        case "GET": ["mexerica-voice/keys", "agent/mexerica-transcription/keys", "agent/mexerica-transcription/usage"].contains(path)
        case "DELETE": path == "agent/mexerica-transcription/keys/mamute" || VoiceCapabilities.providers.contains { path == "mexerica-voice/keys/\($0)" }
        default: false
        }
    }

    static func parse(_ value: Any?, providers: [String] = VoiceCapabilities.providers) -> VoiceKey? {
        guard let entry = value as? [String: Any],
              let provider = entry["provider"] as? String, providers.contains(provider),
              let last4 = entry["last4"] as? String, last4.count <= 4,
              let status = entry["status"] as? String, status == "ok" || status == "invalid",
              let checkedAt = entry["checkedAt"] as? String else { return nil }
        return VoiceKey(provider: provider, last4: last4, working: status == "ok", checkedAt: checkedAt)
    }

    /// Nil for a broken answer, which is never shown as "no key". A provider this app does not know
    /// is left out; a broken entry for one it knows fails the whole list.
    static func parseList(_ data: Data, providers: [String] = VoiceCapabilities.providers) -> [VoiceKey]? {
        let root = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
        guard let entries = root?["keys"] as? [Any] else { return nil }
        var keys: [VoiceKey] = []
        for entry in entries {
            guard let provider = (entry as? [String: Any])?["provider"] as? String, !provider.isEmpty else { return nil }
            guard providers.contains(provider) else { continue }
            guard let key = parse(entry, providers: providers) else { return nil }
            keys.append(key)
        }
        return keys
    }

    static func parseOne(_ data: Data, providers: [String] = VoiceCapabilities.providers) -> VoiceKey? {
        parse(((try? JSONSerialization.jsonObject(with: data)) as? [String: Any])?["key"], providers: providers)
    }

    /// The blocks of the Voice screen a provider's key serves on this server, in screen order.
    static func uses(of provider: String, in voice: VoiceCapabilities) -> [VoiceUse] {
        [voice.stt.contains(provider) ? .dictation : nil,
         voice.tts.contains(provider) ? .botVoice : nil,
         voice.relay?.providers.contains(provider) == true ? .liveConversation : nil].compactMap { $0 }
    }

    /// Whether the person has a key for this provider that works, so the option is paid with it.
    static func works(_ provider: String, in keys: [VoiceKey]) -> Bool {
        keys.contains { $0.provider == provider && $0.working }
    }

    /// How each provider is named and where a person gets a key. ElevenLabs fits here as a fourth.
    static let names = ["openai": "OpenAI", "google": "Google", "xai": "Grok (xAI)"]
    static let keyPages = [
        "openai": URL(string: "https://platform.openai.com/api-keys")!,
        "google": URL(string: "https://aistudio.google.com/apikey")!,
        "xai": URL(string: "https://console.x.ai")!,
    ]
}
