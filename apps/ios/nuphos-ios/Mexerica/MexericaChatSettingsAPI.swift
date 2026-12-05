import Foundation

/// The server calls the settings card makes (MEP-141), the same routes Desktop uses, with the app's
/// own sign-in: a CLI or Bot token is refused by the server, so a Bot never authorizes its own change.
struct MexericaChatSettingsAPI: MexericaChatSettings.Server {
    let token: String

    private static var cache = MexericaChatSettings.CapabilitiesCache()

    /// The app's language, so the server's label comes in it.
    static var locale: String {
        (Bundle.main.preferredLocalizations.first ?? Locale.current.identifier).replacingOccurrences(of: "_", with: "-")
    }

    private func send(_ method: String, _ path: String, body: Data? = nil) async throws -> JSONValue? {
        let data = try await StepUp.retrying(token: token) {
            var request = URLRequest(url: NuphosAPI.baseURL(for: token).appending(path: path))
            request.httpMethod = method
            request.setValue("Bearer \(token)", forHTTPHeaderField: "authorization")
            request.setValue("application/json", forHTTPHeaderField: "accept")
            request.setValue(AgentChatAPI.clientVersion, forHTTPHeaderField: "x-atlas-client")
            request.setValue(AccountAPI.aiConsentVersion, forHTTPHeaderField: "x-nuphos-ai-consent-version")
            request.setValue(Self.locale, forHTTPHeaderField: "x-atlas-locale")
            request.timeoutInterval = 30
            if let body {
                request.setValue("application/json", forHTTPHeaderField: "content-type")
                request.httpBody = body
            }
            let (data, response) = try await URLSession.shared.data(for: request)
            guard let http = response as? HTTPURLResponse else { throw MexericaChatSettings.Unreadable() }
            switch http.statusCode {
            case 200..<300: return data
            case 401: throw NuphosAPI.Failure.unauthorized
            case 403 where NuphosAPI.needsStepUp(data): throw NuphosAPI.Failure.reauthRequired
            default:
                let error = (try? JSONDecoder().decode(JSONValue.self, from: data)).map { $0["error"] ?? $0 }
                throw MexericaChatSettings.Refusal(status: http.statusCode, code: error?["code"]?.stringValue)
            }
        }
        return try? JSONDecoder().decode(JSONValue.self, from: data)
    }

    private func proposalPath(_ id: String, _ rest: String = "") throws -> String {
        guard MexericaChatSettings.isId(id) else { throw MexericaChatSettings.Unreadable() }
        return "mexerica-settings/proposals/\(id)\(rest)"
    }

    /// An older server (404), the flag turned off or any failure is 0: no card. Kept five minutes.
    func capabilities() async -> Int {
        let key = NuphosAPI.baseURL(for: token).absoluteString + " " + token
        if let version = Self.cache.version(for: key, now: Date()) { return version }
        let version: Int
        do {
            version = MexericaChatSettings.parseCapabilities(try await send("GET", "mexerica-settings/capabilities"))
        } catch is MexericaChatSettings.Refusal {
            version = 0
        } catch {
            return 0
        }
        Self.cache.store(version, for: key, now: Date())
        return version
    }

    func proposal(_ id: String) async throws -> MexericaChatSettings.Proposal {
        guard let proposal = MexericaChatSettings.parseProposal(try await send("GET", try proposalPath(id))) else {
            throw MexericaChatSettings.Unreadable()
        }
        return proposal
    }

    func decide(_ id: String, _ choice: MexericaChatSettings.Choice, sessionId: String, requestId: String) async throws
        -> MexericaChatSettings.Proposal {
        let body = try JSONEncoder().encode(["sessionId": sessionId, "requestId": requestId])
        guard let proposal = MexericaChatSettings.parseProposal(
            try await send("POST", try proposalPath(id, "/\(choice.rawValue)"), body: body)) else {
            throw MexericaChatSettings.Unreadable()
        }
        return proposal
    }
}
