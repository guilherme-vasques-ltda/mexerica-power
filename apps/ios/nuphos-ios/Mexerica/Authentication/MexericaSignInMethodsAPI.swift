import Foundation

/// The server side of Account → Authentication. Connecting reuses the native sign-in's handle and PKCE:
/// the browser only proves the provider account, and the last call, made here with this session and the
/// verifier that never left the app, changes the account. Same flow as Desktop's `connectThrough`.
@MainActor
struct MexericaSignInMethodsAPI {
    let token: String

    /// nil when the server does not announce account links: the page then stays as it was.
    func links() async throws -> MexericaSignInMethods.Links? {
        var request = URLRequest(url: NuphosAPI.baseURL(for: token).appending(path: "auth/social/login"))
        request.timeoutInterval = 10
        request.cachePolicy = .reloadIgnoringLocalCacheData
        let (_, response) = try await URLSession.shared.data(for: request)
        guard let http = response as? HTTPURLResponse,
              MexericaSignInMethods.offered(header: http.value(forHTTPHeaderField: MexericaSignInMethods.capabilityHeader)) else { return nil }
        return try await AccountAPI.request(MexericaSignInMethods.listPath, token: token)
    }

    func remove(_ provider: String) async throws {
        let _: AccountAPI.Empty = try await AccountAPI.request(MexericaSignInMethods.path(provider), method: "DELETE", token: token)
    }

    func connect(_ provider: String, browser: ConnectorOAuth) async throws {
        let verifier = try NuphosWeb.randomSecret()
        let clientState = try NuphosWeb.randomSecret()
        struct Registration: Decodable { let handle: String }
        let registration: Registration = try await AccountAPI.request("native/session", method: "POST", token: token, body: [
            "redirectUri": "\(NuphosWeb.callbackScheme)://\(NuphosWeb.callbackHost)", "codeChallenge": NuphosWeb.challenge(verifier),
            "codeChallengeMethod": "S256", "clientState": clientState
        ])
        struct Start: Decodable { let url: String }
        let start: Start = try await AccountAPI.request(MexericaSignInMethods.path(provider, "start"), method: "POST", token: token,
                                                        body: ["handle": registration.handle])
        guard let url = URL(string: start.url), url.scheme == "https" || url.scheme == "http" else { throw MexericaSignInMethods.Failure.failed }
        let query: [String: String]
        do {
            query = try await browser.run(url: url, expectedHost: NuphosWeb.callbackHost)
        } catch ConnectorOAuth.Failure.cancelled {
            throw MexericaSignInMethods.Failure.cancelled
        }
        guard let code = MexericaSignInMethods.code(from: query, expectedState: clientState) else { throw MexericaSignInMethods.Failure.failed }
        try await complete(provider, body: ["handle": registration.handle, "codeVerifier": verifier, "code": code])
    }

    /// Carries the code and verifier, so a redirect fails instead of taking them elsewhere (MEP-159).
    private func complete(_ provider: String, body: [String: String]) async throws {
        try await StepUp.retrying(token: token) {
            let request = MexericaNoRedirect.request(
                "POST", NuphosAPI.baseURL(for: token).appending(path: "auth/\(MexericaSignInMethods.path(provider, "complete"))"),
                token: token, headers: ["x-atlas-client": AgentChatAPI.clientVersion],
                body: try JSONSerialization.data(withJSONObject: body))
            let (data, http) = try await MexericaNoRedirect.data(for: request)
            guard !(200..<300).contains(http.statusCode) else { return }
            if http.statusCode == 401 { throw NuphosAPI.Failure.unauthorized }
            let (code, details) = NuphosAPI.errorCode(data)
            switch code {
            case "reauth_required": throw details?["method"] as? String == "mfa" ? NuphosAPI.Failure.reauthRequired : NuphosAPI.Failure.signInRequired
            case "session_required": throw NuphosAPI.Failure.sessionRequired
            default: throw NuphosAPI.Failure.http(http.statusCode, message: nil, serverCode: code)
            }
        }
    }
}
