import Foundation

/// Why the live voice button cannot call now.
nonisolated enum LiveCallBlocker: Equatable, Sendable {
    case insecure, off, keysLoading, keysFailed, key
}

/// The pure parts of the live call settings: what the server answers and the picks saved on this phone.
/// Nothing here touches audio, the network or the screen.
nonisolated enum LiveCallModel {
    /// The providers whose live calls this app can place through the server's relay.
    static let supported = ["openai", "google"]

    /// Providers a call can use: the server announces the relay for it and the person has a working key.
    /// A server without `relay` (older, or live calls off) gives none, so the call button never shows.
    /// Gemini only where the server also announces `geminiTerms`: a server that does not ask for Google's
    /// terms never gets a Gemini call, even one picked before.
    static func providers(offer: VoiceCapabilities?, keys: [VoiceKey]) -> [String] {
        callable(offer).filter { provider in keys.contains { $0.provider == provider && $0.working } }
    }

    /// What keeps the live voice button from calling, nil when it can call. The button shows wherever voice is on,
    /// so a tap says what is missing: a plain-HTTP server, a server without the relay, saved keys not read yet
    /// (never taken as "no key"), or no working OpenAI or Google key.
    static func blocker(offer: VoiceCapabilities?, keys: VoiceKeysRead) -> LiveCallBlocker? {
        if offer?.insecureServer == true { return .insecure }
        if callable(offer).isEmpty { return .off }
        switch keys {
        case .loading: return .keysLoading
        case .failed: return .keysFailed
        case .read(let keys): return providers(offer: offer, keys: keys).isEmpty ? .key : nil
        }
    }

    /// The relay's providers this app can call, whatever keys the person has.
    private static func callable(_ offer: VoiceCapabilities?) -> [String] {
        guard let relay = offer?.relay else { return [] }
        return relay.providers.filter { supported.contains($0) && ($0 != "google" || relay.geminiTerms != nil) }
    }

    /// Whether this call must have Google's terms accepted before it opens.
    static func needsGeminiTerms(provider: String) -> Bool { provider == "google" }

    /// The silence picked on this phone while the server still offers it; nil leaves the server's default.
    static func silence(saved: Int?, offer: VoiceRelayOffer?) -> Int? {
        guard let saved, offer?.silenceChoices.contains(saved) == true else { return nil }
        return saved
    }

    /// `POST /mexerica-voice/relay/calls`: the chat, the provider and the picks; the key stays on the server.
    /// `car` says the call is on the car's screen, where an approval takes a tap; a server before it reads nothing of it.
    /// `useBotSettings` asks the server to call with the Bot's saved live area; without it the call is as before.
    static func callBody(sessionId: String, provider: String, model: String?, voice: String?, language: String,
                         silenceSeconds: Int?, useBotSettings: Bool = false, cards: Bool = false, places: Bool = false,
                         car: Bool = false, opens: Bool = false, transcripts: Bool = false) -> [String: Any] {
        var body: [String: Any] = ["sessionId": sessionId, "provider": provider, "language": language]
        if useBotSettings { body["useBotSettings"] = true }
        if let model { body["model"] = model }
        if let voice { body["voice"] = voice }
        if let silenceSeconds { body["silenceSeconds"] = silenceSeconds }
        if cards { body["cards"] = true }
        if places { body["places"] = true }
        if car { body["car"] = true }
        if opens { body["opens"] = true }
        if transcripts && !car && !cards { body["transcripts"] = true }
        return body
    }

    static func socketURL(_ url: URL) -> URL? {
        guard VoiceCapabilities.originIsSafe(url),
              var components = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return nil }
        components.scheme = components.scheme?.lowercased() == "https" ? "wss" : "ws"
        return components.url
    }

    /// `{call: {id, protocol, audio, limits}}`: only a call in the protocol and audio this app speaks.
    static func openedCall(_ data: Data) -> String? {
        guard let root = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
              let call = root["call"] as? [String: Any],
              let id = call["id"] as? String, !id.isEmpty, id.count <= 128,
              id.allSatisfy({ $0.isLetter || $0.isNumber || $0 == "-" || $0 == "_" }),
              (call["protocol"] as? NSNumber)?.intValue == VoiceRelayOffer.protocolVersion,
              call["audio"] as? String == VoiceRelayOffer.audio else { return nil }
        return id
    }

    /// Whether the server reads what already waited in this call and takes a button's yes or no: an
    /// older one, or a call that does not reach the Bot, says nothing of it.
    static func showsCards(_ data: Data) -> Bool { says("cards", data) }
    static func showsTranscript(_ data: Data) -> Bool { says("transcripts", data) }

    /// Whether this call may also read what waits in another conversation while it goes on.
    static func opensOthers(_ data: Data) -> Bool { says("opens", data) }

    private static func says(_ part: String, _ data: Data) -> Bool {
        let call = (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["call"] as? [String: Any]
        return (call?[part] as? NSNumber)?.intValue == 1
    }

    /// The refusals that ask the person to read and accept Google's terms before a Gemini call.
    static func asksForGeminiTerms(_ error: Error) -> Bool {
        guard let code = (error as? LiveCallRefusal)?.code else { return false }
        return code == "voice_gemini_terms_required" || code == "voice_gemini_terms_changed"
    }

    /// `GET /mexerica-voice/relay/gemini-terms`: the version to accept and whether this person did.
    static func geminiTerms(_ data: Data) -> (version: Int, accepted: Bool)? {
        guard let root = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
              let version = (root["version"] as? NSNumber)?.intValue, version > 0,
              let accepted = root["accepted"] as? Bool else { return nil }
        return (version, accepted)
    }

    /// The version of the choice to let a Gemini call reach the Bot whose text this app shows (`geminiBotText`).
    static let geminiBotVersion = 1

    /// Whether a call reads that choice before it opens: a Gemini call, on a server that announces the choice.
    /// An older server is never asked, so nothing holds its calls back.
    static func readsGeminiBot(provider: String, offer: VoiceRelayOffer?) -> Bool {
        provider == "google" && offer?.geminiBot != nil
    }

    /// `GET /mexerica-voice/relay/gemini-bot`: read only when whole. A yes is a decided, allowed `true`, nothing else.
    static func geminiBot(_ data: Data) -> GeminiBotChoice? {
        func flag(_ value: Any?) -> Bool? {
            guard let number = value as? NSNumber, CFGetTypeID(number) == CFBooleanGetTypeID() else { return nil }
            return number.boolValue
        }
        guard let root = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
              let number = root["version"] as? NSNumber, CFGetTypeID(number) != CFBooleanGetTypeID(),
              number.doubleValue == Double(number.intValue), number.intValue > 0,
              let decided = flag(root["decided"]), let allowed = flag(root["allowed"]) else { return nil }
        return GeminiBotChoice(version: number.intValue, decided: decided, allowed: decided && allowed)
    }

    /// Whether to ask before this Gemini call: only while the person never answered the text this app shows.
    /// A read that failed, or a choice this app cannot show, is never asked and never a yes: the call only talks.
    static func asksGeminiBot(_ choice: GeminiBotChoice?) -> Bool {
        guard let choice else { return false }
        return choice.version == geminiBotVersion && !choice.decided
    }

    /// `PUT /mexerica-voice/relay/gemini-bot`: the version this app shows and a plain yes or no.
    static func geminiBotBody(allowed: Bool) -> [String: Any] {
        ["version": geminiBotVersion, "allowed": allowed]
    }

    /// What letting a Gemini call reach the Bot means, in plain words, the same wherever it shows.
    static var geminiBotText: String {
        String(localized: "If you allow it, what you ask in a Gemini call goes to your Bot, and its answers are sent to Google to be spoken. They may quote the conversation, files, tool results and other people's data in them. Anything the microphone picks up, including other voices nearby, may be taken as your request to the Bot. On the free tier, Google may use this content to improve its products, including with human review. On the paid tier, it does not. If you do not allow it, a Gemini call only talks, as it does today.")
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
        case "google": return geminiTermsText
        default: return nil
        }
    }

    /// The version of Google's terms whose text this app shows (`geminiTermsText`).
    static let geminiTermsVersion = 1

    /// Only the version this app can show may be accepted: accepting another would agree to words never read.
    static func knowsGeminiTerms(_ version: Int) -> Bool { version == geminiTermsVersion }

    /// What a person accepts before their first Gemini call, in plain words.
    static var geminiTermsText: String {
        String(localized: "On the free tier, Google may use what you say to improve its products, including with human review. On the paid tier, it does not.")
    }

    /// `POST …/preview`: the voice as heard with the model picked for calls, when there is one.
    static func previewBody(model: String?, voice: String, language: String, tone: String? = nil, pace: String? = nil) -> [String: String] {
        var body = ["voice": voice, "language": language]
        if let model { body["model"] = model }
        if let tone { body["tone"] = tone }
        if let pace { body["pace"] = pace }
        return body
    }
}

/// Whether Gemini calls may reach the person's Bot, as the server keeps it.
nonisolated struct GeminiBotChoice: Equatable, Sendable {
    let version: Int
    let decided: Bool
    let allowed: Bool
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
    /// For `reauth_required` only, what clears it: `mfa` is a code from the authenticator app; anything else is signing in again.
    var reauth: String?

    static func parse(_ data: Data, status: Int) -> LiveCallRefusal {
        let error = ((try? JSONSerialization.jsonObject(with: data)) as? [String: Any])?["error"] as? [String: Any]
        let code = error?["code"] as? String
        let method = (error?["details"] as? [String: Any])?["method"] as? String
        return LiveCallRefusal(code: code, status: status, reauth: code == "reauth_required" ? method ?? "sign_in" : nil)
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
        case "voice_gemini_terms_required", "voice_gemini_terms_changed": String(localized: "Accept Google's terms to call with Gemini.")
        case "model_not_on_ios": String(localized: "This AI model is not available on iPhone and iPad. Choose another model, or continue on a computer.")
        case "voice_relay_busy": String(localized: "The server is busy. Try again in a moment.")
        case "voice_call_active": String(localized: "End your current call before starting another.")
        case "voice_relay_upgrade", "upgrade_required", "voice_gemini_terms_unknown": String(localized: "Update the app to call.")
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

    /// The silence before a call ends, the same for every provider.
    static func silence(for userID: String?) -> Int? {
        userID.flatMap { UserDefaults.standard.object(forKey: "\(prefix).silence.\($0)") as? Int }
    }

    static func setSilence(_ seconds: Int, for userID: String?) {
        guard let userID else { return }
        UserDefaults.standard.set(seconds, forKey: "\(prefix).silence.\(userID)")
    }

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

/// How a call uses the audio: on the iPhone, a VoIP call with the system's echo cancellation; in the car,
/// what CarPlay asks of a voice conversation app (play and record, default mode, no mixing). The voice
/// chat route that echo cancellation brings with it is the car's phone line, open only during a real
/// phone call, so the car would neither play nor hear. Without it the car's speakers reach its
/// microphone, so in the car the microphone waits while the Bot speaks and a moment after.
nonisolated enum LiveCallAudioProfile: Equatable, Sendable {
    case phone, car

    /// The car's own call, or a call from the iPhone while its audio already goes to the car.
    static func pick(fromCar: Bool, routeIsCar: Bool) -> LiveCallAudioProfile {
        fromCar || routeIsCar ? .car : .phone
    }

    /// The voice chat mode, the speaker by default and Bluetooth hands-free; the default mode and none of them in the car.
    var voiceChat: Bool { self == .phone }
    /// The system's echo cancellation, which would set the voice chat mode by itself.
    var voiceProcessing: Bool { self == .phone }

    /// How long after the Bot's voice stopped the car's microphone stays closed, for the cabin's echo.
    static let carEchoTailMs = 300

    /// Whether what the microphone hears now goes to the call. `msSinceVoice` is nil when the Bot has not spoken yet.
    func listens(speaking: Bool, msSinceVoice: Int?) -> Bool {
        guard self == .car else { return true }
        if speaking { return false }
        guard let msSinceVoice else { return true }
        return msSinceVoice >= Self.carEchoTailMs
    }
}

nonisolated struct LiveCallInputStartup {
    enum Problem { case missingTap, conversion }

    private var sawBuffer = false
    private var sawPCM = false

    mutating func observedBuffer() { sawBuffer = true }
    mutating func observedPCM() { sawPCM = true }

    var problem: Problem? { sawPCM ? nil : sawBuffer ? .conversion : .missingTap }
}

nonisolated enum LiveCallInputSetup: Error {
    case sampleRate, channelCount, converter

    static func invalidFormat(rate: Double, channels: UInt32) -> Self? {
        guard rate.isFinite, rate > 0 else { return .sampleRate }
        guard channels > 0 else { return .channelCount }
        return nil
    }

    static func makeConverter<Converter>(rate: Double, channels: UInt32,
                                         create: () -> Converter?) -> Result<Converter, Self> {
        if let problem = invalidFormat(rate: rate, channels: channels) { return .failure(problem) }
        guard let converter = create() else { return .failure(.converter) }
        return .success(converter)
    }
}

nonisolated enum LiveCallAudioSettle {
    static let window: Duration = .seconds(1)
    static let interval: Duration = .milliseconds(50)

    @MainActor
    static func wait<Value, Issue: Error>(
        check: () throws -> Void,
        probe: () throws -> Result<Value, Issue>,
        now: () -> ContinuousClock.Instant = { .now },
        sleep: (ContinuousClock.Instant) async throws -> Void = { try await Task.sleep(until: $0, clock: .continuous) }
    ) async throws -> Value {
        let deadline = now() + window
        var lastIssue: Issue?
        while true {
            try Task.checkCancellation()
            try check()
            if let lastIssue, now() >= deadline { throw lastIssue }
            switch try probe() {
            case .success(let value): return value
            case .failure(let issue):
                lastIssue = issue
                let current = now()
                guard current < deadline else { throw issue }
                try await sleep(min(deadline, current + interval))
            }
        }
    }
}

nonisolated enum LiveCallPhoneRecovery {
    enum Action: Equatable { case keep, wait, resume, inactive, carRoute, lostPlayback }

    static func action(active: Bool, carRoute: Bool, routeReady: Bool, engineRunning: Bool,
                       pending: Bool, queued: Bool) -> Action {
        guard active else { return .inactive }
        guard !carRoute else { return .carRoute }
        if routeReady, engineRunning, !pending { return .keep }
        guard !queued else { return .lostPlayback }
        return routeReady ? .resume : .wait
    }
}

nonisolated struct LiveCallOutputQueue {
    private(set) var queued = 0
    private(set) var voices = 0

    mutating func enqueue(audible: Bool) {
        queued += 1
        if audible { voices += 1 }
    }

    mutating func complete(audible: Bool) -> Bool {
        queued = max(0, queued - 1)
        guard audible else { return false }
        voices = max(0, voices - 1)
        return voices == 0
    }
}
