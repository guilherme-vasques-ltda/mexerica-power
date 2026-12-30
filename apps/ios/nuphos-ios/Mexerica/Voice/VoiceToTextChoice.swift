import Foundation

/// Why a chat without a team cannot dictate now.
enum PersonalDictationHold: Equatable {
    case insecure, keysLoading, keysFailed, noKey
}

/// The sign-in, account and team a dictation take started with; its words go only there.
struct DictationScope: Equatable {
    let token: String
    let userID: String?
    let teamId: String?

    /// Where a take goes when it finishes: the scope it started with, or nil to discard it unsent when the sign-in,
    /// the account or the team changed while it recorded. A take started without a team never reaches a team's
    /// dictation, which is billed per team, even when a team is picked meanwhile.
    static func finish(started: DictationScope?, now: DictationScope?) -> DictationScope? {
        guard let started, started == now else { return nil }
        return started
    }
}

/// Who turns dictation into text: the server's own dictation, this iPhone alone, or a provider with the
/// person's key.
/// Kept free of UI so it is tested alone.
enum VoiceToTextChoice {
    static let server = "server"
    static let device = "device"
    static let savedKey = "mexerica.voice.voiceToText"

    /// The account a pick belongs to, `<user>@<server>`: the same user id on another server is another
    /// person. Nil when signed out.
    static func account(userID: String?, server url: URL) -> String? {
        guard let userID, !userID.isEmpty, let scheme = url.scheme?.lowercased(), let host = url.host?.lowercased() else { return nil }
        return "\(userID)@\(scheme)://\(host)\(url.port.map { ":\($0)" } ?? "")"
    }

    /// The pick saved for `account`, nil until the person picks.
    static func chosen(for account: String?, in defaults: UserDefaults) -> String? {
        guard let account else { return nil }
        return defaults.string(forKey: "\(savedKey).\(account)")
    }

    static func choose(_ provider: String, for account: String?, in defaults: UserDefaults) {
        guard let account else { return }
        defaults.set(provider, forKey: "\(savedKey).\(account)")
    }

    /// A provider only while the server transcribes with it and the person's key for it works. Until the
    /// person picks (nil), a saved key that works is used, since the server's own dictation needs a key
    /// the server may not have; "Standard dictation" picked keeps the server's. A provider the person
    /// picked is never swapped for another key or the server's dictation.
    static func provider(chosen: String?, offered: VoiceCapabilities?, keys: [VoiceKey]) -> String? {
        guard chosen != server, chosen != device, let offered else { return nil }
        let usable = usable(offered, keys)
        if let chosen { return usable.contains(chosen) ? chosen : nil }
        return usable.first
    }

    /// A provider the person picked that cannot be used now: no valid offer with it, or no working key for it.
    /// Dictation is refused until they pick again, never sent elsewhere, not even to the server's own dictation.
    static func lost(chosen: String?, offered: VoiceCapabilities?, keys: [VoiceKey]) -> Bool {
        guard let chosen, chosen != server, chosen != device else { return false }
        return provider(chosen: chosen, offered: offered, keys: keys) == nil
    }

    /// Whether a refusal may pass on another try: the server or the provider was busy, broken or not reached.
    static func mayPass(status: Int, code: String?) -> Bool {
        status == 408 || status == 429 || (status >= 500 && code != "voice_unavailable")
    }

    enum Route: Equatable {
        /// The server's own dictation.
        case server
        case provider(String)
        /// This iPhone alone: the recording reaches neither the server nor a provider.
        case device
        /// Nothing is sent: whose pick applies is not confirmed, or its offer could not be read.
        case unconfirmed
        /// Nothing is sent: the picked provider cannot be used now.
        case lost
    }

    /// Where one take goes. `confirmed`: the sign-in's account is known; `read`: this sign-in's offer
    /// was read. Without an account nothing is sent, since the pick that applies is unknown.
    /// `onlyDevice`: the server takes no recording, so this iPhone stands in for its dictation.
    static func route(confirmed: Bool, read: Bool, chosen: String?, offered: VoiceCapabilities?, keys: [VoiceKey],
                      onlyDevice: Bool = false) -> Route {
        guard confirmed else { return .unconfirmed }
        if chosen == device { return .device }
        if !read { return chosen != nil && chosen != server ? .unconfirmed : .server }
        if lost(chosen: chosen, offered: offered, keys: keys) { return .lost }
        return provider(chosen: chosen, offered: offered, keys: keys).map(Route.provider) ?? (onlyDevice ? .device : .server)
    }

    static let standardHeader = "x-mexerica-standard-dictation"

    static func standard(header: String?) -> Bool? {
        switch header {
        case "1": true
        case "0": false
        default: nil
        }
    }

    /// A server with voice off that says it has no dictation of its own: only this iPhone can take a recording.
    /// A server that does not say keeps the standard dictation, as before.
    static func onlyDevice(read: Bool, offered: VoiceCapabilities?, standard: Bool?) -> Bool {
        read && offered == nil && standard == false
    }

    /// Whether this iPhone's recognizer hears the language asked for, by language and script. Without a
    /// recognizer for the iPhone's language, Apple's falls back to the keyboard's dictation language.
    nonisolated static func sameLanguage(_ heard: Locale, _ asked: Locale) -> Bool {
        let heard = Locale.Language(identifier: heard.language.maximalIdentifier)
        let asked = Locale.Language(identifier: asked.language.maximalIdentifier)
        return heard.languageCode == asked.languageCode && heard.script == asked.script
    }

    /// Why a chat without a team cannot dictate now, nil when it can. The server's own dictation is billed per
    /// team, so there only the person's own key, or this iPhone, takes the recording: standard dictation, a lost
    /// pick or no working key holds the microphone. Saved keys not read yet are never taken as "no key".
    /// `confirmed`: the sign-in's account is known; until then no take is sent (see `route`), so it reads as loading.
    static func personalHold(offered: VoiceCapabilities?, confirmed: Bool, chosen: String?, keys: VoiceKeysRead) -> PersonalDictationHold? {
        if offered?.insecureServer == true { return .insecure }
        guard confirmed else { return .keysLoading }
        if chosen == device { return nil }
        switch keys {
        case .loading: return .keysLoading
        case .failed: return .keysFailed
        case .read(let keys): return provider(chosen: chosen, offered: offered, keys: keys) == nil ? .noKey : nil
        }
    }

    /// Whether a chat without a team shows the microphone: the server transcribes with the person's own keys,
    /// or it is on plain HTTP, where a tap says why voice is off.
    static func personalShown(offered: VoiceCapabilities?) -> Bool {
        offered?.stt.isEmpty == false || offered?.insecureServer == true
    }

    private static func usable(_ offered: VoiceCapabilities, _ keys: [VoiceKey]) -> [String] {
        offered.stt.filter { provider in keys.contains { $0.provider == provider && $0.working } }
    }

    /// The server's text, trimmed. Anything without it, like a proxy page, is nil. Chinese is turned
    /// into Traditional characters, as the server's own dictation does.
    static func transcript(_ data: Data) -> String? {
        guard let root = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
              var text = root["text"] as? String else { return nil }
        if root["language"] as? String == "chinese" {
            text = text.applyingTransform(StringTransform("Hans-Hant"), reverse: false) ?? text
        }
        return text.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    /// The recording, the provider and the optional prompt as one multipart form; `extra` adds plain fields, like the
    /// backup's two marks (MEP-1449).
    static func form(boundary: String, provider: String, prompt: String, audio: Data, extra: [String: String] = [:]) -> Data {
        var body = Data()
        func field(_ name: String, _ value: String) {
            body.append(Data("--\(boundary)\r\nContent-Disposition: form-data; name=\"\(name)\"\r\n\r\n\(value)\r\n".utf8))
        }
        field("provider", provider)
        if !prompt.isEmpty { field("prompt", prompt) }
        for (name, value) in extra.sorted(by: { $0.key < $1.key }) { field(name, value) }
        body.append(Data("--\(boundary)\r\nContent-Disposition: form-data; name=\"file\"; filename=\"dictation.m4a\"\r\nContent-Type: audio/mp4\r\n\r\n".utf8))
        body.append(audio)
        body.append(Data("\r\n--\(boundary)--\r\n".utf8))
        return body
    }
}
