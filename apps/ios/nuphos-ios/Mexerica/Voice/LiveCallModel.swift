import Foundation

/// The pure parts of the live call settings: what the server answers and the picks saved on this phone.
/// Nothing here touches audio, the network or the screen.
nonisolated enum LiveCallModel {
    /// The engine the server must announce, and the providers whose live calls this app can place.
    static let engine = "realtime"
    static let supported = ["openai", "google"]

    /// Providers a call can use: live calls announced, the app knows how to call it and the person has a working key.
    static func providers(offer: VoiceCapabilities?, keys: [VoiceKey]) -> [String] {
        guard let offer, offer.call.contains(engine) else { return [] }
        return offer.realtime.filter { provider in
            supported.contains(provider) && keys.contains { $0.provider == provider && $0.working }
        }
    }

    /// What the options are read for: the provider and its saved key, so saving or removing a key reads them again.
    static func optionsLoad(provider: String?, keys: [VoiceKey]) -> LiveCallOptionsLoad {
        let key = keys.first { $0.provider == provider }
        return LiveCallOptionsLoad(provider: provider, last4: key?.last4, working: key?.working, checkedAt: key?.checkedAt)
    }

    /// The saved choice while it is still offered, else the provider's default.
    static func pick(saved: String?, offered: [String], fallback: String?) -> String? {
        if let saved, offered.contains(saved) { return saved }
        if let fallback, offered.contains(fallback) { return fallback }
        return offered.first
    }

    /// What the picked provider does with a call beyond the voice: OpenAI bills a text model for the actions too;
    /// Google may keep free-tier conversations, and its API does not say the tier.
    static func note(provider: String?) -> String? {
        switch provider {
        case "openai": return String(localized: "Actions you ask for by voice also use an OpenAI text model, billed to this same key.")
        case "google": return String(localized: "If your key is on the free tier, Google may use these conversations to improve its products.")
        default: return nil
        }
    }

    /// `POST …/preview`: the voice as heard with the model picked for calls, when there is one.
    static func previewBody(model: String?, voice: String, language: String) -> [String: String] {
        var body = ["voice": voice, "language": language]
        if let model { body["model"] = model }
        return body
    }
}

nonisolated struct LiveCallOptionsLoad: Equatable, Sendable {
    let provider: String?
    let last4: String?
    let working: Bool?
    let checkedAt: String?
}

/// `GET /mexerica-voice/realtime/:provider/options`.
nonisolated struct LiveCallOptions: Equatable, Sendable {
    let provider: String
    let models: [String]
    let defaultModel: String
    let voices: [String]
    let defaultVoice: String

    static func parse(_ data: Data) -> LiveCallOptions? {
        guard let root = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
              let options = root["options"] as? [String: Any],
              let provider = options["provider"] as? String, !provider.isEmpty,
              let models = LiveCallOptions.texts(options["models"]), !models.isEmpty,
              let defaultModel = options["defaultModel"] as? String,
              let voices = LiveCallOptions.texts(options["voices"]), !voices.isEmpty,
              let defaultVoice = options["defaultVoice"] as? String else { return nil }
        return LiveCallOptions(provider: provider, models: models, defaultModel: defaultModel, voices: voices, defaultVoice: defaultVoice)
    }

    func model(saved: String?) -> String? { LiveCallModel.pick(saved: saved, offered: models, fallback: defaultModel) }
    func voice(saved: String?) -> String? { LiveCallModel.pick(saved: saved, offered: voices, fallback: defaultVoice) }

    private static func texts(_ value: Any?) -> [String]? {
        guard let list = value as? [Any] else { return nil }
        let texts = list.compactMap { $0 as? String }.filter { !$0.isEmpty && $0.count <= 128 }
        return texts.count == list.count ? texts : nil
    }
}

/// A live call refusal from the server, by its code only: the body is never shown.
nonisolated struct LiveCallRefusal: LocalizedError, Equatable {
    let code: String?
    var status = 400

    static func parse(_ data: Data, status: Int) -> LiveCallRefusal {
        let error = ((try? JSONSerialization.jsonObject(with: data)) as? [String: Any])?["error"] as? [String: Any]
        return LiveCallRefusal(code: error?["code"] as? String, status: status)
    }

    var errorDescription: String? {
        switch code {
        case "voice_key_missing": String(localized: "Add a working key for this voice in Settings > Voice.")
        case "voice_key_invalid": String(localized: "The provider did not accept this key.")
        case "voice_model_unavailable": String(localized: "This call model is no longer available. Pick another one in Settings > Voice.")
        case "voice_voice_unavailable": String(localized: "This voice is no longer available. Pick another one in Settings > Voice.")
        case "voice_calls_limited": String(localized: "You started many calls in a short time. Try again later.")
        case "voice_provider_limited": String(localized: "The provider is limiting requests. Wait a few minutes and try again.")
        case "voice_no_realtime_model": String(localized: "Your provider account has no model for live calls.")
        case "not_found": String(localized: "Live calls are not available on this server.")
        case "ai_consent_required": String(localized: "Accept AI sharing in Settings to use voice.")
        case "account_deletion_pending": String(localized: "Voice cannot be used while this account is being deleted.")
        case "voice_insecure_server": String(localized: "Voice needs a server with HTTPS. This server uses plain HTTP, so voice is off here to keep your keys and messages private.")
        case "voice_preview_too_large": String(localized: "Could not play the voice preview.")
        default: String(localized: "Could not reach the voice provider. Try again.")
        }
    }
}

/// The live call choices saved on this phone, one set per account and provider.
struct LiveCallChoice {
    private static let prefix = "mexerica.voice.live"
    let userID: String?
    let provider: String

    var model: String? { value("model") }
    var voice: String? { value("voice") }

    func setModel(_ model: String) { set(model, "model") }
    func setVoice(_ voice: String) { set(voice, "voice") }

    static func provider(for userID: String?, offered: [String]) -> String? {
        let saved = userID.flatMap { UserDefaults.standard.string(forKey: "\(prefix).provider.\($0)") }
        return LiveCallModel.pick(saved: saved, offered: offered, fallback: nil)
    }

    static func setProvider(_ provider: String, for userID: String?) {
        guard let userID else { return }
        UserDefaults.standard.set(provider, forKey: "\(prefix).provider.\(userID)")
    }

    private func value(_ name: String) -> String? {
        guard let userID else { return nil }
        return UserDefaults.standard.string(forKey: "\(Self.prefix).\(name).\(provider).\(userID)")
    }

    private func set(_ value: String, _ name: String) {
        guard let userID else { return }
        UserDefaults.standard.set(value, forKey: "\(Self.prefix).\(name).\(provider).\(userID)")
    }
}
