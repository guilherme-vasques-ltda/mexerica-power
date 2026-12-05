import Foundation

/// Who turns dictation into text: the server's own dictation, or a provider with the person's key.
/// Kept free of UI so it is tested alone.
enum VoiceToTextChoice {
    static let server = "server"

    /// A provider only while the server transcribes with it and the person's key for it works. Until the
    /// person picks (nil), a saved key that works is used, since the server's own dictation needs a key
    /// the server may not have; "Standard dictation" picked keeps the server's. A provider the person
    /// picked is never swapped for another key or the server's dictation.
    static func provider(chosen: String?, offered: VoiceCapabilities?, keys: [VoiceKey]) -> String? {
        guard chosen != server, let offered else { return nil }
        let usable = usable(offered, keys)
        if let chosen { return usable.contains(chosen) ? chosen : nil }
        return usable.first
    }

    /// A provider the person picked that cannot be used now: no valid offer with it, or no working key for it.
    /// Dictation is refused until they pick again, never sent elsewhere, not even to the server's own dictation.
    static func lost(chosen: String?, offered: VoiceCapabilities?, keys: [VoiceKey]) -> Bool {
        guard let chosen, chosen != server else { return false }
        return provider(chosen: chosen, offered: offered, keys: keys) == nil
    }

    private static func usable(_ offered: VoiceCapabilities, _ keys: [VoiceKey]) -> [String] {
        offered.stt.filter { provider in keys.contains { $0.provider == provider && $0.working } }
    }

    /// The server's text, trimmed. Anything without it, like a proxy page, is nil.
    static func transcript(_ data: Data) -> String? {
        guard let root = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
              let text = root["text"] as? String else { return nil }
        return text.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    /// The recording, the provider and the optional prompt as one multipart form.
    static func form(boundary: String, provider: String, prompt: String, audio: Data) -> Data {
        var body = Data()
        func field(_ name: String, _ value: String) {
            body.append(Data("--\(boundary)\r\nContent-Disposition: form-data; name=\"\(name)\"\r\n\r\n\(value)\r\n".utf8))
        }
        field("provider", provider)
        if !prompt.isEmpty { field("prompt", prompt) }
        body.append(Data("--\(boundary)\r\nContent-Disposition: form-data; name=\"file\"; filename=\"dictation.m4a\"\r\nContent-Type: audio/mp4\r\n\r\n".utf8))
        body.append(audio)
        body.append(Data("\r\n--\(boundary)--\r\n".utf8))
        return body
    }
}
