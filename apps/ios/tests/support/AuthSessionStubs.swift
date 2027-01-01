// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import Foundation

// Stand-ins for what AuthSession calls, so its launch check can be driven
// without a network, a real Keychain or the Caches directory.

enum Keychain {
    nonisolated(unsafe) static var items: [String: String] = [:]
    /// Set, every read fails, as one before the device's first unlock does.
    nonisolated(unsafe) static var loadFailure: Error?
    static func load(_ key: String) throws -> String? {
        if let loadFailure { throw loadFailure }
        return items[key]
    }
    static func read(_ key: String) -> String? { items[key] }
    static func write(_ value: String, for key: String) throws { items[key] = value }
    static func delete(_ key: String) { items[key] = nil }
}

enum NuphosAPI {
    @discardableResult static func rememberOrigin(_ origin: String, token: String) -> Bool { true }
    static func baseURL(for token: String?) -> URL { baseURL }
    static let baseURLKey = "test-api-base-url"
    static let baseURL = URL(string: "https://api.nuphos.ai")!

    nonisolated(unsafe) static var sharedSessionBaseURL: URL?
    enum Failure: LocalizedError {
        case unauthorized
        case http(Int, message: String?, serverCode: String?)
        case mfaRequired(token: String)
    }

    /// Answers `/auth/me` for a token; set by each test.
    nonisolated(unsafe) static var me: @MainActor (String) async throws -> NuphosUser = { _ in throw Failure.unauthorized }

    @MainActor static func currentUser(token: String) async throws -> NuphosUser { try await me(token) }
}

enum AccountAPI {
    static let aiConsentVersion = "2026-11-23"
    static func keepConsentVersion(server: String) {}
    struct Consent: Codable { let version: String; let accepted: Bool }
    struct SignIn: Decodable { let token: String; let user: NuphosUser }
    struct Empty: Decodable {}

    /// The token the email sign-in hands out.
    nonisolated(unsafe) static var signInToken = ""
    /// Set, the email sign-in asks for this two-factor challenge instead.
    nonisolated(unsafe) static var mfaChallenge: String?

    nonisolated(unsafe) static var consentReply: ((String) async throws -> Consent)?
    nonisolated(unsafe) static var legalConsentReply: ((String) async throws -> Data)?
    /// The body of the last `PUT ai-consent`.
    nonisolated(unsafe) static var sentConsent: [String: Any]?

    static func request<T: Decodable>(_ path: String, method: String = "GET", token: String? = nil, body: [String: Any]? = nil, upload: Data? = nil) async throws -> T {
        if path == "legal-consent" {
            if let legalConsentReply {
                let data = try await legalConsentReply(token ?? "")
                return try JSONDecoder().decode(T.self, from: data)
            }
            throw NuphosAPI.Failure.http(404, message: nil, serverCode: nil)
        }
        if path == "ai-consent", method == "PUT" { sentConsent = body }
        if path == "ai-consent", let consentReply { return try await consentReply(token ?? "") as! T }
        if path == "email/verify-code", let mfaChallenge { throw NuphosAPI.Failure.mfaRequired(token: mfaChallenge) }
        if path == "mfa/verify", body?["mfaToken"] as? String != mfaChallenge || body?["code"] as? String != "654321" {
            throw NuphosAPI.Failure.http(401, message: "That code is not valid", serverCode: "invalid_mfa_code")
        }
        let json: Any = path == "ai-consent"
            ? ["version": aiConsentVersion, "accepted": true]
            : ["token": signInToken, "user": ["id": "u-\(signInToken)"]]
        return try JSONDecoder().decode(T.self, from: JSONSerialization.data(withJSONObject: json))
    }

    static func endSession(token: String) async {}
}

enum LaunchCache {
    struct User: Codable {
        let user: NuphosUser
        let aiConsentVersion: String
    }

    nonisolated(unsafe) static var user: User?
    static func read(_ type: User.Type) -> User? { user }
    static func write(_ value: User) { user = value }
    static func forgetUser() { user = nil }
    static func clear() { user = nil; kept = nil; clears += 1 }
    nonisolated(unsafe) static var clears = 0
    static func dropExpired() {}
    struct Terms { let token: String; let userId: String; let asked: Bool }
    nonisolated(unsafe) static var kept: Terms?
    nonisolated(unsafe) static var hasLists = true
    static func terms(token: String, userId: String) -> Terms? { kept.flatMap { $0.token == token && $0.userId == userId ? $0 : nil } }
    static func rememberTerms(token: String, userId: String, asked: Bool = true) { kept = Terms(token: token, userId: userId, asked: asked) }
    static func forgetTerms() { kept = nil }
    static func signedIn(_ token: String?, after previous: String?) {}
}

final class Analytics {
    static let shared = Analytics()
    func identify(_ user: NuphosUser) {}
    func reset() {}
    func track(_ event: String, teamID: String? = nil, properties: [String: Any] = [:]) {}
}

final class PushNotifications {
    static let shared = PushNotifications()
    var routingEnabled = true
    var activation: ((String) async -> Void)?
    func deactivate() async { routingEnabled = false }
    func invalidateRouting() { routingEnabled = false }
    func activate(authToken: String) async {
        routingEnabled = true
        await activation?(authToken)
    }
}

enum TransferFiles {
    nonisolated(unsafe) static var clears = 0
    static func clear() { clears += 1 }
    nonisolated(unsafe) static var looseClears = 0
    static func clearLoose() { looseClears += 1 }
}

enum MexericaOfflineSend {
    static func eraseUnclaimed(signedIn: [String]) {}
    nonisolated(unsafe) static var erased: [String] = []
    static func signedOut(_ id: String) { erased.append(id) }
    static func deactivate() {}
}

enum ComposerDrafts {
    static func clear() {}
}

enum NuphosWeb {
    enum Provider { case apple, google }
    enum CallbackResult { case code(String), failure(String) }
    static let callbackScheme = "mexerica"
    static func randomSecret() throws -> String { "secret" }
    static func challenge(_ verifier: String) -> String { verifier }
    static func loginURL(baseURL: URL, handle: String, provider: Provider, linkConfirmation: Bool = false) -> URL { baseURL.appending(path: "auth/social/login") }
    static func parseCallback(_ url: URL, expectedState: String) -> CallbackResult? { nil }
}

// Observe publication order here; storage CAS is exercised separately against Security.framework.
enum SharedShareSession {
    struct Record { let token: String; let accountID: String; let backend: URL }
    enum Failure: Error { case identity, unavailable }
    nonisolated(unsafe) static var publishedToken: String?
    static func validate(_ record: Record) throws {}
    static func publishLogin(token: String, accountID: String, backend: URL) throws -> UUID { publishedToken = token; return UUID() }
    static func revoke() { publishedToken = nil }
}

enum BotShareSuggestions {
    nonisolated(unsafe) static var forgets = 0
    static func forgetAll() { forgets += 1 }
}

enum ResponseCache {
    nonisolated(unsafe) static var clears = 0
    static func clear() { clears += 1 }
}
