import Foundation

/// The voice routes of a Mexerica server. Kept apart from the app's other clients.
enum VoiceAPI {
    /// Nil on a server without voice (404) or where it is off; errors only for real failures.
    static func capabilities(token: String) async throws -> VoiceCapabilities? {
        let (data, status) = try await send("GET", "mexerica-voice/capabilities", token: token)
        if status == 404 || status == 403 { return nil }
        guard (200..<300).contains(status) else { throw NuphosAPI.Failure.http(status, message: nil) }
        return VoiceCapabilities.parse(data)
    }

    static func send(_ method: String, _ path: String, token: String, body: Data? = nil) async throws -> (Data, Int) {
        var request = URLRequest(url: NuphosAPI.baseURL(for: token).appending(path: path))
        request.httpMethod = method
        request.timeoutInterval = 30
        request.cachePolicy = .reloadIgnoringLocalCacheData
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.setValue(AgentChatAPI.clientVersion, forHTTPHeaderField: "x-atlas-client")
        request.setValue(AccountAPI.aiConsentVersion, forHTTPHeaderField: "x-nuphos-ai-consent-version")
        if let body {
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = body
        }
        let (data, response) = try await URLSession.shared.data(for: request)
        guard let http = response as? HTTPURLResponse else { throw NuphosAPI.Failure.invalidResponse }
        if http.statusCode == 401 { throw NuphosAPI.Failure.unauthorized }
        return (data, http.statusCode)
    }
}
