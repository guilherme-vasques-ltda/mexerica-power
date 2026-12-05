import Foundation

/// The live call routes of a Mexerica server (MEP-184), sent like the other voice calls: the session,
/// the client version and the AI sharing notice, no redirects, and a cap on what an answer may carry.
enum LiveCallAPI {
    /// A JSON answer is small; a voice preview is one short sentence.
    static let maxJSONBytes = 256 * 1024
    static let maxPreviewBytes = 2 * 1024 * 1024

    static func options(provider: String, token: String) async throws -> LiveCallOptions {
        let data = try await checked("GET", "mexerica-voice/realtime/\(provider)/options", token: token)
        guard let options = LiveCallOptions.parse(data), options.provider == provider else { throw NuphosAPI.Failure.invalidResponse }
        return options
    }

    static func session(provider: String, model: String?, voice: String?, language: String, token: String) async throws -> LiveCallSession {
        let body = LiveCallModel.sessionBody(model: model, voice: voice, language: language)
        let data = try await checked("POST", "mexerica-voice/realtime/\(provider)/session", token: token,
                                     body: try JSONSerialization.data(withJSONObject: body))
        guard let session = LiveCallSession.parse(data), session.provider == provider, session.socketURL != nil else {
            throw NuphosAPI.Failure.invalidResponse
        }
        return session
    }

    /// A short sample of `voice` (MP3, or WAV when a model is given), kept in memory only.
    static func preview(provider: String, model: String?, voice: String, language: String, token: String) async throws -> Data {
        let body = try JSONSerialization.data(withJSONObject: LiveCallModel.previewBody(model: model, voice: voice, language: language))
        return try await checked("POST", "mexerica-voice/realtime/\(provider)/preview", token: token, body: body, timeout: 60, audio: true)
    }

    /// The app's language as a tag the server reads, such as `pt-BR`.
    static var language: String { Bundle.main.preferredLocalizations.first ?? "en" }

    private static func checked(_ method: String, _ path: String, token: String, body: Data? = nil,
                                timeout: TimeInterval = 30, audio: Bool = false) async throws -> Data {
        let origin = NuphosAPI.baseURL(for: token)
        guard VoiceCapabilities.originIsSafe(origin) else { throw LiveCallRefusal(code: "voice_insecure_server") }
        var request = URLRequest(url: origin.appending(path: path))
        request.httpMethod = method
        request.timeoutInterval = timeout
        request.cachePolicy = .reloadIgnoringLocalCacheData
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        request.setValue(audio ? "audio/*, application/json" : "application/json", forHTTPHeaderField: "Accept")
        request.setValue(AgentChatAPI.clientVersion, forHTTPHeaderField: "x-atlas-client")
        request.setValue(AccountAPI.aiConsentVersion, forHTTPHeaderField: "x-nuphos-ai-consent-version")
        if let body {
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = body
        }
        let (bytes, response) = try await URLSession.shared.bytes(for: request, delegate: LiveCallNoRedirect.shared)
        guard let http = response as? HTTPURLResponse, !(300..<400).contains(http.statusCode) else {
            bytes.task.cancel()
            throw NuphosAPI.Failure.invalidResponse
        }
        if http.statusCode == 401 { bytes.task.cancel(); throw NuphosAPI.Failure.unauthorized }
        let ok = (200..<300).contains(http.statusCode)
        let isAudio = http.mimeType?.lowercased().hasPrefix("audio/") == true
        if ok, audio != isAudio { bytes.task.cancel(); throw NuphosAPI.Failure.invalidResponse }
        let data: Data
        do {
            data = try await VoiceAnswer.collect(bytes, expected: http.expectedContentLength, max: ok && audio ? maxPreviewBytes : maxJSONBytes)
        } catch {
            bytes.task.cancel()
            throw error is VoiceAnswer.TooLarge ? LiveCallRefusal(code: audio ? "voice_preview_too_large" : nil) : error
        }
        guard ok else { throw LiveCallRefusal.parse(data, status: http.statusCode) }
        return data
    }
}

/// Live call requests carry the person's session, and the call's socket its secret: a redirect is refused, never followed.
final class LiveCallNoRedirect: NSObject, URLSessionTaskDelegate {
    static let shared = LiveCallNoRedirect()

    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping @Sendable (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}
