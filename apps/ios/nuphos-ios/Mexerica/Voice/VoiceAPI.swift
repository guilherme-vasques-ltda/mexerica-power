import Foundation

/// The voice routes of a Mexerica server. Kept apart from the app's other clients.
enum VoiceAPI {
    struct Refused: LocalizedError {
        let code: String?
        var status = 400
        var errorDescription: String? {
            switch code {
            case "voice_key_invalid": String(localized: "The provider did not accept this key.")
            case "voice_key_malformed": String(localized: "This does not look like an API key.")
            case "voice_key_checks_limited": String(localized: "Too many key checks. Try again later.")
            case "voice_key_missing": String(localized: "Add a working key for this voice in Settings > Voice.")
            case "voice_insecure_server": String(localized: "Voice needs a server with HTTPS. This server uses plain HTTP, so voice is off here to keep your keys and messages private.")
            case "voice_provider_limited": String(localized: "The provider is limiting requests. Wait a few minutes and try again.")
            case "voice_speech_limited": String(localized: "The voice provider is busy. Try again later.")
            case "voice_transcription_limited": String(localized: "Too many voice-to-text requests. Try again later.")
            case "voice_audio_invalid": String(localized: "This recording format is not supported.")
            case "recording_too_large": String(localized: "The recording is too long to transcribe.")
            case "voice_provider_refused": String(localized: "This key cannot turn voice into text at its provider. Pick another in Settings > Voice.")
            case "voice_reserve_invalid", "voice_reserve_notice_required": VoiceReserve.message(code)
            default: String(localized: "Could not reach the voice provider. Try again.")
            }
        }
    }

    /// Nil on a server without voice (404) or where it is off; errors only for real failures.
    /// `standard`: whether the server has dictation of its own, nil on a server that does not say.
    static func capabilities(token: String) async throws -> (offer: VoiceCapabilities?, standard: Bool?) {
        let (data, http) = try await exchange("GET", "mexerica-voice/capabilities", token: token, body: nil, timeout: 30, audio: false,
                                              contentType: "application/json", query: [])
        if http.statusCode == 404 || http.statusCode == 403 { return (nil, nil) }
        guard (200..<300).contains(http.statusCode) else { throw NuphosAPI.Failure.http(http.statusCode, message: nil, serverCode: nil) }
        // This package has no calls and no reading aloud: every server answers here as one with voice off.
        return (nil, VoiceToTextChoice.standard(header: http.value(forHTTPHeaderField: VoiceToTextChoice.standardHeader)))
    }

    static func keys(token: String) async throws -> [VoiceKey] {
        guard let keys = VoiceKey.parseList(try await checked("GET", "mexerica-voice/keys", token: token)) else {
            throw NuphosAPI.Failure.invalidResponse
        }
        return keys
    }

    /// The key goes to the server once, to be checked and sealed there; it never comes back.
    /// A broken answer throws, so it is never taken for a removed key.
    static func saveKey(_ key: String, provider: String, token: String) async throws -> VoiceKey {
        let body = try JSONSerialization.data(withJSONObject: ["key": key])
        guard let saved = VoiceKey.parseOne(try await checked("PUT", "mexerica-voice/keys/\(provider)", token: token, body: body)) else {
            throw NuphosAPI.Failure.invalidResponse
        }
        return saved
    }

    static func testKey(provider: String, token: String) async throws -> VoiceKey {
        guard let tested = VoiceKey.parseOne(try await checked("POST", "mexerica-voice/keys/\(provider)/test", token: token)) else {
            throw NuphosAPI.Failure.invalidResponse
        }
        return tested
    }

    static func removeKey(provider: String, token: String) async throws {
        _ = try await checked("DELETE", "mexerica-voice/keys/\(provider)", token: token, expect: 204)
    }

    /// The models and voices each provider offers to read aloud, and the one the person picked.
    static func speechVoices(token: String) async throws -> [String: SpeechVoiceOffer] {
        guard let offers = SpeechVoices.parse(try await checked("GET", "mexerica-voice/speech/voices", token: token, expect: 200)) else {
            throw NuphosAPI.Failure.invalidResponse
        }
        return offers
    }

    static func saveSpeechVoice(_ choice: SpeechChoice, provider: String, token: String) async throws -> SpeechChoice {
        let body = try JSONSerialization.data(withJSONObject: choice.json)
        let answer = try await checked("PUT", "mexerica-voice/speech/voices/\(provider)", token: token, body: body, expect: 200)
        guard let chosen = SpeechVoices.parseChoice(answer) else { throw NuphosAPI.Failure.invalidResponse }
        return chosen
    }

    /// The audio of `text` in the provider's voice, made with the person's own key. Kept in memory only.
    /// With a `choice`, reads in that model and voice without saving it, as the preview does.
    /// `reserve` carries the backup's two marks when it is in force (MEP-1449); `reserveUsed` only when the server says
    /// the backup answered. A failure is shown as it is, never asked again here.
    static func speech(text: String, provider: String, token: String, choice: SpeechChoice?, reserve: [String: Any]) async throws
        -> (audio: Data, reserveUsed: Bool) {
        var fields: [String: Any] = ["provider": provider, "text": text]
        if let choice { fields.merge(choice.json) { _, new in new } }
        fields.merge(reserve) { _, new in new }
        let body = try JSONSerialization.data(withJSONObject: fields)
        let answer = try await checkedAnswer("POST", "mexerica-voice/speech", token: token, body: body, timeout: 90, audio: true)
        return (answer.data, answer.reserveUsed)
    }

    /// Dictation through the provider the person picked, with their key. Each call sends the recording once; nothing is kept here.
    /// `reserve` carries the backup's two marks when it is in force (MEP-1449).
    static func transcribe(_ audio: Data, provider: String, prompt: String, token: String, reserve: [String: String] = [:]) async throws
        -> (text: String, reserveUsed: Bool) {
        let boundary = "mexerica-\(UUID().uuidString)"
        let body = VoiceToTextChoice.form(boundary: boundary, provider: provider, prompt: prompt, audio: audio, extra: reserve)
        let answer = try await checkedAnswer("POST", "mexerica-voice/transcription", token: token, body: body, timeout: 90,
                                             contentType: "multipart/form-data; boundary=\(boundary)")
        guard let text = VoiceToTextChoice.transcript(answer.data) else { throw NuphosAPI.Failure.invalidResponse }
        return (text, answer.reserveUsed)
    }

    /// The account's backup of one operation (MEP-1449); asked only where the server offers it.
    static func reserve<R: VoiceReserveValue>(_ area: VoiceReserveArea, as type: R.Type, token: String) async throws -> AccountReserve<R> {
        guard let read = AccountReserve<R>.parse(try await checked("GET", "mexerica-voice/reserve/\(area.rawValue)", token: token, expect: 200)) else {
            throw NuphosAPI.Failure.invalidResponse
        }
        return read
    }

    /// Turning it off never needs the notice; turning it on names the notice the person just accepted.
    static func changeReserve<R: VoiceReserveValue>(_ area: VoiceReserveArea, _ edit: VoiceReserveEdit<R>, ifRevision: String,
                                                    token: String) async throws -> AccountReserve<R> {
        let body = try JSONSerialization.data(withJSONObject: VoiceReserve.accountBody(edit, ifRevision: ifRevision))
        let data = try await checked("PATCH", "mexerica-voice/reserve/\(area.rawValue)", token: token, body: body, expect: 200)
        guard let saved = AccountReserve<R>.parse(data) else { throw NuphosAPI.Failure.invalidResponse }
        return saved
    }

    static func checked(_ method: String, _ path: String, token: String, body: Data? = nil, timeout: TimeInterval = 30,
                                expect: Int? = nil, audio: Bool = false, contentType: String = "application/json",
                                query: [URLQueryItem] = []) async throws -> Data {
        try await checkedAnswer(method, path, token: token, body: body, timeout: timeout, expect: expect, audio: audio,
                                contentType: contentType, query: query).data
    }

    static func checkedAnswer(_ method: String, _ path: String, token: String, body: Data? = nil, timeout: TimeInterval = 30,
                              expect: Int? = nil, audio: Bool = false, contentType: String = "application/json",
                              query: [URLQueryItem] = []) async throws -> (data: Data, reserveUsed: Bool) {
        let (data, http) = try await exchange(method, path, token: token, body: body, timeout: timeout, audio: audio,
                                              contentType: contentType, query: query)
        let status = http.statusCode
        guard (200..<300).contains(status) else {
            let error = ((try? JSONSerialization.jsonObject(with: data)) as? [String: Any])?["error"] as? [String: Any]
            throw Refused(code: error?["code"] as? String, status: status)
        }
        // A proxy page answering 200 is not the server's answer: only the status it promises counts.
        if let expect, status != expect { throw NuphosAPI.Failure.invalidResponse }
        // The server's backup mark counts on a success only.
        return (data, VoiceReserve.used(http.value(forHTTPHeaderField: VoiceReserve.header)))
    }

    static func send(_ method: String, _ path: String, token: String, body: Data? = nil, timeout: TimeInterval = 30,
                     audio: Bool = false, contentType: String = "application/json", query: [URLQueryItem] = []) async throws -> (Data, Int) {
        let (data, http) = try await exchange(method, path, token: token, body: body, timeout: timeout, audio: audio,
                                              contentType: contentType, query: query)
        return (data, http.statusCode)
    }

    private static func exchange(_ method: String, _ path: String, token: String, body: Data?, timeout: TimeInterval,
                                 audio: Bool, contentType: String, query: [URLQueryItem]) async throws -> (Data, HTTPURLResponse) {
        let origin = NuphosAPI.baseURL(for: token)
        if body != nil, !VoiceCapabilities.originIsSafe(origin) { throw Refused(code: "voice_insecure_server") }
        var url = origin.appending(path: path)
        if !query.isEmpty { url.append(queryItems: query) }
        var request = URLRequest(url: url)
        request.httpMethod = method
        request.timeoutInterval = timeout
        request.cachePolicy = .reloadIgnoringLocalCacheData
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.setValue(AgentChatAPI.clientVersion, forHTTPHeaderField: "x-atlas-client")
        if !VoiceKey.isOwnerRequest(method: method, path: path) {
            request.setValue(AccountAPI.aiConsentVersion, forHTTPHeaderField: "x-mexerica-ai-consent-version")
        request.setValue(AccountAPI.aiConsentVersion, forHTTPHeaderField: "x-nuphos-ai-consent-version")
        }
        if let body {
            request.setValue(contentType, forHTTPHeaderField: "Content-Type")
            request.httpBody = body
        }
        let (bytes, response) = try await URLSession.shared.bytes(for: request, delegate: NoRedirect.shared)
        guard let http = response as? HTTPURLResponse else { bytes.task.cancel(); throw NuphosAPI.Failure.invalidResponse }
        if http.statusCode == 401 { bytes.task.cancel(); throw NuphosAPI.Failure.unauthorized }
        guard let limit = VoiceAnswer.limit(status: http.statusCode, mimeType: http.mimeType, audio: audio) else {
            bytes.task.cancel()
            throw NuphosAPI.Failure.invalidResponse
        }
        let data: Data
        do {
            data = try await VoiceAnswer.collect(bytes, expected: http.expectedContentLength, max: limit)
        } catch {
            bytes.task.cancel()
            throw error is VoiceAnswer.TooLarge ? Refused(code: "voice_audio_too_large") : error
        }
        return (data, http)
    }
}

/// Voice requests carry the person's key or session: a redirect is refused, never followed.
private final class NoRedirect: NSObject, URLSessionTaskDelegate {
    static let shared = NoRedirect()

    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping @Sendable (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}
