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
    /// Set by this app, never by the server: the server is on plain HTTP, so voice is off here.
    var insecureServer = false

    /// Whether a voice key or text read aloud may go to this server: only over HTTPS, or to this
    /// device itself. Anything else would send them in the clear.
    static func originIsSafe(_ url: URL) -> Bool {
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
                                 maxCallSeconds: maxCallSeconds, silenceSeconds: silenceSeconds, insecureServer: true)
    }

    /// Version 1 only. Values this app does not know are dropped, so a newer server stays usable;
    /// an offer without its limits is refused, never guessed.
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
            maxCallSeconds: maxCall, silenceSeconds: silence
        )
    }

    private static func seconds(_ value: Any?) -> Int? {
        guard let number = value as? NSNumber, CFGetTypeID(number) != CFBooleanGetTypeID() else { return nil }
        let double = number.doubleValue
        guard double > 0, double == double.rounded(), double <= Double(Int32.max) else { return nil }
        return Int(double)
    }
}
