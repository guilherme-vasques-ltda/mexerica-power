import Foundation

/// What the server offers for voice (`GET /mexerica-voice/capabilities`). Absent on a server
/// without voice or with it off: nothing about voice is shown and dictation stays as it is.
struct VoiceCapabilities: Equatable, Sendable {
    static let providers = ["openai", "google", "xai"]
    static let engines = ["speech", "realtime"]

    let call: [String]
    let keys: [String]
    let realtime: [String]
    let tts: [String]
    let stt: [String]
    let maxCallSeconds: Int
    let silenceSeconds: Int
    /// Where the person picks the model and voice that read aloud; empty on servers before it.
    var speechVoices: [String] = []
    /// Set by this app, never by the server: the server is on plain HTTP, so voice is off here.
    var insecureServer = false
    /// Live calls through the server; absent on a server before the relay or with live calls off.
    var relay: VoiceRelayOffer? = nil
    /// The Voice screen in blocks; false from a server before it or one that turned it off, which keeps the earlier screen.
    var settingsV2 = false
    /// The optional backup for read aloud and dictation; nil from a server before it or with it off, which keeps the flow as it is.
    var reserve: VoiceReserveOffer? = nil

    /// Whether a voice key or text read aloud may go to this server: only over HTTPS, or to this
    /// device itself. Anything else would send them in the clear.
    nonisolated static func originIsSafe(_ url: URL) -> Bool {
        switch url.scheme?.lowercased() {
        case "https": true
        case "http": ["localhost", "127.0.0.1", "::1", "[::1]"].contains(url.host?.lowercased() ?? "")
        default: false
        }
    }

    /// On a server that is not safe for voice, the offer stays only to say why: nothing can be used.
    func forOrigin(_ url: URL) -> VoiceCapabilities {
        if Self.originIsSafe(url) { return self }
        return VoiceCapabilities(call: [], keys: [], realtime: [], tts: [], stt: [],
                                 maxCallSeconds: maxCallSeconds, silenceSeconds: silenceSeconds, insecureServer: true,
                                 settingsV2: settingsV2)
    }

    /// Version 1 only. Values this app does not know are dropped, so a newer server stays usable;
    /// an offer without its limits is refused, never guessed.
    /// Only two answers decide: `{}`, a server with voice off, or a valid offer. Anything else (a page, a cut
    /// body, an error, an offer outside the contract) is a failure, not an absent offer.
    static func read(_ data: Data) throws -> VoiceCapabilities? {
        let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
        if let root, root.isEmpty { return nil }
        // Each list the offer carries, when present, is a list of names: a malformed one confirms nothing.
        let voice = root?["voice"] as? [String: Any]
        let whole = ["call", "keys", "realtime", "tts", "stt", "speechVoices"].allSatisfy { field in
            guard let list = voice?[field] else { return true }
            return (list as? [Any])?.allSatisfy { $0 is String } ?? false
        }
        guard whole, let offer = parse(data) else { throw URLError(.cannotParseResponse) }
        return offer
    }

    static func parse(_ data: Data) -> VoiceCapabilities? {
        guard let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let voice = root["voice"] as? [String: Any],
              seconds(voice["version"]) == 1,
              let limits = voice["limits"] as? [String: Any],
              let maxCall = seconds(limits["maxCallSeconds"]),
              let silence = seconds(limits["silenceSeconds"]) else { return nil }
        func known(_ key: String, _ values: [String]) -> [String] {
            let offered = (voice[key] as? [Any] ?? []).compactMap { $0 as? String }
            return values.filter(offered.contains)
        }
        return VoiceCapabilities(
            call: known("call", engines), keys: known("keys", providers),
            realtime: known("realtime", providers), tts: known("tts", providers), stt: known("stt", providers),
            maxCallSeconds: maxCall, silenceSeconds: silence, speechVoices: known("speechVoices", providers),
            relay: VoiceRelayOffer.parse(voice["relay"]),
            settingsV2: flag(voice["settingsV2"]),
            reserve: VoiceReserveOffer.parse(voice["reserve"])
        )
    }

    /// Only a JSON `true`: a number, a string or anything else is no flag.
    private static func flag(_ value: Any?) -> Bool {
        guard let number = value as? NSNumber, CFGetTypeID(number) == CFBooleanGetTypeID() else { return false }
        return number.boolValue
    }

    private static func seconds(_ value: Any?) -> Int? {
        guard let number = value as? NSNumber, CFGetTypeID(number) != CFBooleanGetTypeID() else { return nil }
        let double = number.doubleValue
        guard double > 0, double == double.rounded(), double <= Double(Int32.max) else { return nil }
        return Int(double)
    }
}

/// `voice.relay`: the providers a live call may use through the server. Read only for the protocol and
/// audio this app speaks; anything else reads as no relay, so the call button stays hidden.
nonisolated struct VoiceRelayOffer: Equatable, Sendable {
    static let protocolVersion = 1
    static let audio = "pcm16-24k"

    let providers: [String]
    let maxCallSeconds: Int
    var silenceChoices: [Int] = []
    var geminiTerms: Int?
    /// The version of the choice to let a Gemini call reach the Bot; nil on servers before it.
    var geminiBot: Int?
    /// The version of a call that reaches the Berga, to be asked about the work; nil on servers before it or off.
    var berga: Int?
    static let bergaVersion = 1
    /// The version of what a person may let Berga do by voice in one call; nil on servers before it or off.
    var bergaActs: Int?
    /// The version of a call that reads what already waited and takes a button's yes or no; nil on servers before it.
    var cards: Int?
    /// The version of asking for an automation by place in a call; nil on servers before it or off.
    var places: Int?
    var requests: Int?

    static func parse(_ value: Any?) -> VoiceRelayOffer? {
        guard let relay = value as? [String: Any],
              (relay["protocol"] as? NSNumber)?.intValue == protocolVersion,
              (relay["audio"] as? [Any])?.contains(where: { $0 as? String == audio }) == true,
              let max = (relay["maxCallSeconds"] as? NSNumber)?.intValue, max > 0 else { return nil }
        let offered = (relay["providers"] as? [Any] ?? []).compactMap { $0 as? String }.filter { !$0.isEmpty && $0.count <= 32 }
        let choices = (relay["silenceChoices"] as? [Any] ?? []).compactMap { ($0 as? NSNumber)?.intValue }
        return VoiceRelayOffer(providers: offered, maxCallSeconds: max,
                               silenceChoices: [30, 60, 120, 300].filter(choices.contains),
                               geminiTerms: (relay["geminiTerms"] as? NSNumber)?.intValue,
                               geminiBot: (relay["geminiBot"] as? NSNumber)?.intValue,
                               berga: whole(relay["berga"]), bergaActs: whole(relay["bergaActs"]),
                               cards: whole(relay["cards"]), places: whole(relay["places"]), requests: whole(relay["requests"]))
    }

    /// A whole number sent as a number: never `true`, a fraction or a text read as one.
    private static func whole(_ value: Any?) -> Int? {
        guard let number = value as? NSNumber, CFGetTypeID(number) != CFBooleanGetTypeID() else { return nil }
        let double = number.doubleValue
        guard double == double.rounded(), abs(double) <= Double(Int32.max) else { return nil }
        return Int(double)
    }
}

/// `voice.reserve` (MEP-1449), version 1 only: which main providers may hand a failed read or dictation to a second one
/// the person picked, for each operation apart. No block, another version or a broken part is no offer for that part.
struct VoiceReserveOffer: Equatable, Sendable {
    static let version = 1
    static let readProviders = ["google", "xai", "elevenlabs", "openai"]
    static let dictationProviders = readProviders + ["deepgram"]

    struct Pair: Equatable, Sendable {
        let primary: [String]
        let secondary: [String]
    }

    let noticeVersion: Int
    var readAloud: Pair?
    var dictation: Pair?

    static func parse(_ value: Any?) -> VoiceReserveOffer? {
        guard let block = value as? [String: Any], whole(block["version"]) == version,
              let notice = whole(block["noticeVersion"]), notice == 1 else { return nil }
        let offer = VoiceReserveOffer(noticeVersion: notice, readAloud: pair(block["readAloud"], known: readProviders),
                                      dictation: pair(block["dictation"], known: dictationProviders))
        return offer.readAloud == nil && offer.dictation == nil ? nil : offer
    }

    /// Only names this app knows; a list that is not a list of names drops the whole part.
    private static func pair(_ value: Any?, known: [String]) -> Pair? {
        guard let fields = value as? [String: Any], let primary = fields["primary"] as? [Any], let secondary = fields["secondary"] as? [Any],
              (primary + secondary).allSatisfy({ $0 is String }) else { return nil }
        let pair = Pair(primary: known.filter { name in primary.contains { $0 as? String == name } },
                        secondary: known.filter { name in secondary.contains { $0 as? String == name } })
        return pair.primary.isEmpty || pair.secondary.isEmpty ? nil : pair
    }

    private static func whole(_ value: Any?) -> Int? {
        guard let number = value as? NSNumber, CFGetTypeID(number) != CFBooleanGetTypeID() else { return nil }
        let double = number.doubleValue
        guard double == double.rounded(), abs(double) <= Double(Int32.max) else { return nil }
        return Int(double)
    }
}

/// How much of an answer the voice routes may hand back.
enum VoiceAnswer {
    /// The most audio one read-aloud answer may carry, the same 32 MiB the server allows.
    static let maxSpeechBytes = 32 * 1024 * 1024
    /// Any other voice answer is a small JSON object.
    static let maxBytes = 256 * 1024

    struct TooLarge: Error {}

    /// How much of an answer may be read. Audio gets its own limit only on success and only when it is
    /// audio; an error or any JSON gets the small one; a success that should be audio and is not is refused (nil).
    static func limit(status: Int, mimeType: String?, audio: Bool) -> Int? {
        guard audio, (200..<300).contains(status) else { return maxBytes }
        return mimeType?.lowercased().hasPrefix("audio/") == true ? maxSpeechBytes : nil
    }

    /// Reads an answer up to `max` bytes and stops there: a declared or actual size above it is refused.
    static func collect<S: AsyncSequence>(_ bytes: S, expected: Int64, max: Int) async throws -> Data where S.Element == UInt8 {
        if expected > Int64(max) { throw TooLarge() }
        var data = Data()
        if expected > 0 { data.reserveCapacity(Int(expected)) }
        for try await byte in bytes {
            data.append(byte)
            if data.count > max { throw TooLarge() }
        }
        return data
    }
}
