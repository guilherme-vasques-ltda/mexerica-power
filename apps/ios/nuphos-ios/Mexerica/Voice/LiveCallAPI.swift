import Foundation

/// The live voice routes of a Mexerica server (options and preview), sent like the other voice calls: the session,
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

    /// A short sample of `voice` (MP3, or WAV when a model is given), kept in memory only.
    static func preview(provider: String, model: String?, voice: String, language: String, token: String,
                        tone: String? = nil, pace: String? = nil) async throws -> Data {
        let body = try JSONSerialization.data(withJSONObject: LiveCallModel.previewBody(model: model, voice: voice, language: language,
                                                                                        tone: tone, pace: pace))
        return try await checked("POST", "mexerica-voice/realtime/\(provider)/preview", token: token, body: body, timeout: 60, audio: true)
    }

    /// `POST /mexerica-voice/relay/calls`: keeps a place for a call with this chat's Bot and answers its id.
    static func openCall(teamId: String, body: [String: Any], token: String) async throws -> (id: String, cards: Bool, opens: Bool, transcripts: Bool) {
        let data = try await checked("POST", "mexerica-voice/relay/calls", token: token, teamId: teamId,
                                     body: try JSONSerialization.data(withJSONObject: body))
        guard let id = LiveCallModel.openedCall(data) else { throw LiveCallRefusal(code: "voice_relay_upgrade") }
        return (id, LiveCallModel.showsCards(data), LiveCallModel.opensOthers(data), LiveCallModel.showsTranscript(data))
    }

    /// The call's socket on our server, with the session's token; the provider and its key are never reached from here.
    static func socket(callId: String, teamId: String, token: String,
                       onOpen: (@Sendable () -> Void)? = nil) throws -> (URLSession, URLSessionWebSocketTask) {
        var request = try Self.request("GET", "mexerica-voice/relay/calls/\(callId)/socket", token: token, teamId: teamId)
        guard let url = request.url.flatMap(LiveCallModel.socketURL) else { throw NuphosAPI.Failure.invalidResponse }
        request.url = url
        request.timeoutInterval = 20
        let delegate = onOpen.map { LiveCallNoRedirect(onOpen: $0) } ?? .shared
        let session = URLSession(configuration: .ephemeral, delegate: delegate, delegateQueue: nil)
        let task = session.webSocketTask(with: request)
        task.maximumMessageSize = LiveCallServerMessage.maximumMessageBytes
        return (session, task)
    }

    static func geminiTerms(token: String) async throws -> (version: Int, accepted: Bool) {
        let data = try await checked("GET", "mexerica-voice/relay/gemini-terms", token: token)
        guard let terms = LiveCallModel.geminiTerms(data) else { throw NuphosAPI.Failure.invalidResponse }
        return terms
    }

    /// Accepts Google's terms only in the version whose text this app shows; a newer one asks to update the app.
    static func acceptKnownGeminiTerms(token: String) async throws {
        let terms = try await geminiTerms(token: token)
        guard LiveCallModel.knowsGeminiTerms(terms.version) else { throw LiveCallRefusal(code: "voice_gemini_terms_unknown") }
        if !terms.accepted { try await acceptGeminiTerms(version: terms.version, token: token) }
    }

    /// Records that the person accepted this version of Google's terms; a newer one answers 409 `voice_gemini_terms_changed`.
    static func acceptGeminiTerms(version: Int, token: String) async throws {
        _ = try await checked("PUT", "mexerica-voice/relay/gemini-terms", token: token,
                              body: try JSONSerialization.data(withJSONObject: ["version": version]))
    }

    static func geminiBot(token: String) async throws -> GeminiBotChoice {
        let data = try await checked("GET", "mexerica-voice/relay/gemini-bot", token: token)
        guard let choice = LiveCallModel.geminiBot(data) else { throw NuphosAPI.Failure.invalidResponse }
        return choice
    }

    /// Keeps the person's yes or no for the choice this app shows; another version answers 409 `voice_gemini_bot_changed`.
    static func chooseGeminiBot(allowed: Bool, token: String) async throws -> GeminiBotChoice {
        let data = try await checked("PUT", "mexerica-voice/relay/gemini-bot", token: token,
                                     body: try JSONSerialization.data(withJSONObject: LiveCallModel.geminiBotBody(allowed: allowed)))
        guard let choice = LiveCallModel.geminiBot(data) else { throw NuphosAPI.Failure.invalidResponse }
        return choice
    }

    /// What the person lets Berga do by voice in one call, as the server keeps it for this team.
    static func bergaDrive(teamId: String, token: String) async throws -> BergaDrive {
        try bergaDrive(await checked("GET", "mexerica-voice/relay/berga-drive", token: token, teamId: teamId))
    }

    /// Gives it for the next call; another version answers 409 `voice_berga_drive_changed`. The server
    /// wants a sign-in verified a moment ago: with two-factor on, the code is asked for here and the
    /// request sent once more; without it, only signing in again will do (`signInRequired`).
    static func giveBergaDrive(_ body: [String: Any], teamId: String, token: String) async throws -> BergaDrive {
        let data = try JSONSerialization.data(withJSONObject: body)
        return try await StepUp.retrying(token: token) {
            do {
                return try bergaDrive(await checked("PUT", "mexerica-voice/relay/berga-drive", token: token, teamId: teamId, body: data))
            } catch let refusal as LiveCallRefusal where refusal.reauth != nil {
                throw refusal.reauth == "mfa" ? NuphosAPI.Failure.reauthRequired : NuphosAPI.Failure.signInRequired
            }
        }
    }

    static func endBergaDrive(teamId: String, token: String) async throws -> BergaDrive {
        try bergaDrive(await checked("DELETE", "mexerica-voice/relay/berga-drive", token: token, teamId: teamId))
    }

    private static func bergaDrive(_ data: Data) throws -> BergaDrive {
        guard let drive = BergaDriveModel.parse(data) else { throw NuphosAPI.Failure.invalidResponse }
        return drive
    }

    /// The app's language as a tag the server reads, such as `pt-BR`.
    static var language: String { Bundle.main.preferredLocalizations.first ?? "en" }

    private static func request(_ method: String, _ path: String, token: String, teamId: String? = nil) throws -> URLRequest {
        let origin = NuphosAPI.baseURL(for: token)
        guard VoiceCapabilities.originIsSafe(origin) else { throw LiveCallRefusal(code: "voice_insecure_server") }
        var url = origin.appending(path: path)
        if let teamId { url.append(queryItems: [URLQueryItem(name: "teamId", value: teamId)]) }
        var request = URLRequest(url: url)
        request.httpMethod = method
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        request.setValue(AgentChatAPI.clientVersion, forHTTPHeaderField: "x-atlas-client")
        request.setValue(AccountAPI.aiConsentVersion, forHTTPHeaderField: "x-mexerica-ai-consent-version")
        request.setValue(AccountAPI.aiConsentVersion, forHTTPHeaderField: "x-nuphos-ai-consent-version")
        return request
    }

    private static func checked(_ method: String, _ path: String, token: String, teamId: String? = nil, body: Data? = nil,
                                timeout: TimeInterval = 30, audio: Bool = false) async throws -> Data {
        var request = try Self.request(method, path, token: token, teamId: teamId)
        request.timeoutInterval = timeout
        request.cachePolicy = .reloadIgnoringLocalCacheData
        request.setValue(audio ? "audio/*, application/json" : "application/json", forHTTPHeaderField: "Accept")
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

/// Live voice requests carry the person's session: a redirect is refused, never followed.
nonisolated final class LiveCallNoRedirect: NSObject, URLSessionWebSocketDelegate {
    static let shared = LiveCallNoRedirect()
    private let onOpen: (@Sendable () -> Void)?

    init(onOpen: (@Sendable () -> Void)? = nil) { self.onOpen = onOpen }

    func urlSession(_ session: URLSession, webSocketTask: URLSessionWebSocketTask, didOpenWithProtocol protocol: String?) {
        onOpen?()
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping @Sendable (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}
