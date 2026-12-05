import Foundation

/// Who turns dictation into text: the server's own dictation, or a provider with the person's key.
/// Kept free of UI so it is tested alone.
enum VoiceToTextChoice {
    static let server = "server"

    /// A provider only while the server transcribes with it and the person's key for it works. Until the
    /// person picks (nil), a saved key that works is used, since the server's own dictation needs a key
    /// the server may not have; "Standard dictation" picked keeps the server's.
    static func provider(chosen: String?, offered: VoiceCapabilities?, keys: [VoiceKey]) -> String? {
        guard chosen != server, let offered else { return nil }
        let usable = offered.stt.filter { provider in keys.contains { $0.provider == provider && $0.working } }
        if let chosen, usable.contains(chosen) { return chosen }
        return usable.first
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
