import Foundation

/// The server calls the settings card makes (MEP-141), the same routes Desktop uses, with the app's
/// own sign-in: a CLI or Bot token is refused by the server, so a Bot never authorizes its own change.
struct MexericaChatSettingsAPI: MexericaChatSettings.Server {
    let token: String
    /// Whether the card that asks is still on screen for its team and account; checked before every
    /// call, the retry after a new sign-in code included.
    var valid: () -> Bool = { true }

    private static var cache = MexericaChatSettings.CapabilitiesCache()

    /// The card's own session: a redirect is never followed, so only the server's own 200 is an answer,
    /// and closing the card cancels the call in flight.
    private static let session = URLSession(configuration: .ephemeral, delegate: MexericaNoRedirect.Refuser(), delegateQueue: nil)

    /// The server and a hash of the sign-in: the card's identity and the cache key, never the sign-in.
    static func server(_ token: String) -> String { NuphosAPI.baseURL(for: token).absoluteString }
    static func account(_ token: String) -> String { LaunchCache.accountKey(token) }

    /// The app's language, so the server's label comes in it.
    static var locale: String {
        (Bundle.main.preferredLocalizations.first ?? Locale.current.identifier).replacingOccurrences(of: "_", with: "-")
    }

    private func send(_ method: String, _ path: String, body: Data? = nil) async throws -> JSONValue? {
        do {
            return try await sending(method, path, body: body)
        } catch NuphosAPI.Failure.unauthorized {
            throw MexericaChatSettings.Refusal(status: 401, code: "session_required")
        } catch NuphosAPI.Failure.reauthRequired {
            throw MexericaChatSettings.Refusal(status: 403, code: "session_required")
        }
    }

    private func sending(_ method: String, _ path: String, body: Data?) async throws -> JSONValue? {
        let data = try await StepUp.retrying(token: token) {
            guard valid(), !Task.isCancelled else { throw CancellationError() }
            var request = URLRequest(url: NuphosAPI.baseURL(for: token).appending(path: path))
            request.httpMethod = method
            request.setValue("Bearer \(token)", forHTTPHeaderField: "authorization")
            request.setValue("application/json", forHTTPHeaderField: "accept")
            request.setValue(AgentChatAPI.clientVersion, forHTTPHeaderField: "x-atlas-client")
            request.setValue(AccountAPI.aiConsentVersion, forHTTPHeaderField: "x-mexerica-ai-consent-version")
        request.setValue(AccountAPI.aiConsentVersion, forHTTPHeaderField: "x-nuphos-ai-consent-version")
            request.setValue(Self.locale, forHTTPHeaderField: "x-atlas-locale")
            request.timeoutInterval = 30
            if let body {
                request.setValue("application/json", forHTTPHeaderField: "content-type")
                request.httpBody = body
            }
            let (data, response) = try await Self.session.data(for: request)
            guard let http = response as? HTTPURLResponse else { throw MexericaChatSettings.Unreadable() }
            if http.statusCode == 401 { throw NuphosAPI.Failure.unauthorized }
            if http.statusCode == 403, NuphosAPI.needsStepUp(data) { throw NuphosAPI.Failure.reauthRequired }
            switch MexericaChatSettings.answer(status: http.statusCode) {
            case .ok: return data
            case .unreadable: throw MexericaChatSettings.Unreadable()
            case .refused:
                let error = (try? JSONDecoder().decode(JSONValue.self, from: data)).map { $0["error"] ?? $0 }
                throw MexericaChatSettings.Refusal(status: http.statusCode, code: error?["code"]?.stringValue)
            }
        }
        guard valid(), !Task.isCancelled else { throw CancellationError() }
        return try? JSONDecoder().decode(JSONValue.self, from: data)
    }

    private func proposalPath(_ id: String, _ rest: String = "") throws -> String {
        guard MexericaChatSettings.isId(id) else { throw MexericaChatSettings.Unreadable() }
        return "mexerica-settings/proposals/\(id)\(rest)"
    }

    /// An older server (404), the flag turned off or any failure is 0: no card. Kept five minutes.
    func capabilities() async -> Int {
        let key = MexericaChatSettings.capabilitiesKey(server: Self.server(token), account: Self.account(token))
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
