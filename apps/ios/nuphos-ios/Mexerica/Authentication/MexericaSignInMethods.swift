import Foundation

/// Account → Authentication (MEP-398): the ways to sign in that the server lets this account connect
/// or remove. A server announces them with `capabilityHeader` on `GET /auth/social/login`; without it the
/// page shows only two-factor authentication, as before.
nonisolated enum MexericaSignInMethods {
    static let capabilityHeader = "X-Mexerica-Social-Link-Code"
    static let listPath = "social/account-links"

    struct Method: Decodable, Equatable, Identifiable {
        let provider: String
        let name: String
        let linked: Bool
        var id: String { provider }
    }

    struct Links: Decodable, Equatable {
        var providers: [Method]
        /// `DELETE /auth/social/account-links/:provider` exists; a server from before removal leaves it out.
        var unlink: Bool

        init(providers: [Method], unlink: Bool) {
            self.providers = providers.filter { MexericaSignInMethods.isProvider($0.provider) }
            self.unlink = unlink
        }

        init(from decoder: Decoder) throws {
            enum Keys: String, CodingKey { case providers, unlink }
            let container = try decoder.container(keyedBy: Keys.self)
            self.init(providers: try container.decode([Method].self, forKey: .providers),
                      unlink: try container.decodeIfPresent(Bool.self, forKey: .unlink) == true)
        }

        func removable(_ method: Method) -> Bool { method.linked && unlink }
    }

    enum Failure: Error, Equatable {
        /// The change needs a sign-in from the last 10 minutes.
        case signInAgain
        case cancelled
        case failed
    }

    static func offered(header: String?) -> Bool { header == "1" }

    static func isProvider(_ provider: String) -> Bool {
        provider.range(of: "^[a-z][a-z0-9-]*$", options: .regularExpression) != nil
    }

    /// `auth/` is added by `AccountAPI`.
    static func path(_ provider: String, _ step: String? = nil) -> String {
        "\(listPath)/\(provider)" + (step.map { "/\($0)" } ?? "")
    }

    /// The code the browser came back with, for this attempt only; nil when it is missing or for another attempt.
    static func code(from query: [String: String], expectedState: String) -> String? {
        guard query["state"] == expectedState, query["error"] == nil, let code = query["code"], !code.isEmpty else { return nil }
        return code
    }

    static func failure(_ error: Error) -> Failure {
        switch error {
        case let failure as Failure: failure
        case NuphosAPI.Failure.signInRequired, NuphosAPI.Failure.sessionRequired: .signInAgain
        default: .failed
        }
    }
}
