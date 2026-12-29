// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import Foundation

nonisolated enum PluginsCopy {
    static let name = "Mexerica Plugins"

    static func errorMessage(_ message: String) -> String {
        message.replacingOccurrences(
            of: #"(?<![A-Za-z0-9_./-])Composio(?:(?![A-Za-z0-9_/-]|\.[A-Za-z0-9_])|(?=-managed\b))"#,
            with: name,
            options: .regularExpression
        )
    }
}

/// The backend this app talks to. Kept apart from the calls in
/// `NuphosAPI.swift` so code that only needs the origin builds without them.
enum NuphosAPI {
    enum Failure: LocalizedError {
        case unauthorized
        /// `403 session_required`: this sign-in predates sessions.
        case sessionRequired
        /// `serverCode` is the backend's stable error code (MEP-402): when the
        /// catalog knows it, the app shows its own translation instead of the
        /// server message.
        case http(Int, message: String?, serverCode: String?)
        case invalidResponse
        /// The account has two-factor authentication on: the sign-in continues
        /// with this challenge and a code (`POST /auth/mfa/verify`).
        case mfaRequired(token: String)
        /// `403 reauth_required`: the action needs a code entered in the last
        /// few minutes (`StepUp.swift`).
        case reauthRequired
        /// `403 reauth_required` for an account without it: only a fresh sign-in will do.
        case signInRequired

        var errorDescription: String? {
            if case .http(_, _, let serverCode) = self,
               let text = ServerErrorCopy.text(for: serverCode) { return text }

            return switch self {
            case .unauthorized: String(localized: "Your session has expired. Please sign in again.")
            case .sessionRequired: String(localized: "Sign in again to manage your devices.")
            case .http(let code, let message, _): message.map(PluginsCopy.errorMessage) ?? String(localized: "Mexerica returned an unexpected response (\(code)).")
            case .invalidResponse: String(localized: "Mexerica returned something we could not read.")
            case .mfaRequired: String(localized: "Enter the code from your authenticator app.")
            case .reauthRequired: String(localized: "Enter a code from your authenticator app to continue.")
            case .signInRequired: String(localized: "For your security, sign in again to continue.")
            }
        }
    }

    /// The backend's own error code, e.g. `reauth_required`, from `{ error: { code } }`.
    static func errorCode(_ data: Data) -> (code: String?, details: [String: Any]?) {
        let error = (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["error"] as? [String: Any]
        return (error?["code"] as? String, error?["details"] as? [String: Any])
    }

    /// A 403 that a code from the authenticator app would clear (`StepUp.swift`).
    static func needsStepUp(_ data: Data) -> Bool {
        let (code, details) = errorCode(data)
        return code == "reauth_required" && details?["method"] as? String == "mfa"
    }

    /// Mexerica: posted with the refused token when the backend starts asking for the current Terms.
    static let legalConsentRequired = Notification.Name("mexericaLegalConsentRequired")

    /// Tells the session about a `legal_consent_required` refusal, so the open app shows the screen.
    static func noteLegalConsent(status: Int, data: Data, token: String) {
        guard status == 403, errorCode(data).code == "legal_consent_required" else { return }
        NotificationCenter.default.post(name: legalConsentRequired, object: token)
    }

    /// The language this app shows, as a BCP-47 tag: the onboarding pick when
    /// there is one, else the system language (MEP-402). Sent on every
    /// request so the server answers errors in it.
    static var requestLanguageTag: String {
        OnboardingLanguage.effectiveCode(UserDefaults.standard.string(forKey: OnboardingLanguage.preferenceKey) ?? "")
    }

    private static let originsLock = NSLock()
    nonisolated(unsafe) private static var tokenOrigins: [String: URL] = [:]

    @discardableResult
    static func rememberOrigin(_ origin: String, token: String) -> Bool {
        guard let url = URL(string: origin) else { return false }
        return originsLock.withLock {
            if let existing = tokenOrigins[token], existing != url { return false }
            tokenOrigins[token] = url
            return true
        }
    }

    static func baseURL(for token: String?) -> URL {
        guard let token else { return baseURL }
        return originsLock.withLock { tokenOrigins[token] } ?? baseURL
    }

    static let defaultBaseURL = URL(string: "https://api.mexerica.app")!
    /// UserDefaults key for a self-hosted backend origin; unset means Nuphos Cloud.
    static let baseURLKey = "apiBaseURL"

    static var sharedSessionBaseURL: URL?

    static var baseURL: URL {
        if let sharedSessionBaseURL { return sharedSessionBaseURL }
        return UserDefaults.standard.string(forKey: baseURLKey).flatMap(URL.init(string:)) ?? defaultBaseURL
    }
}

/// The backend error code in the app's language (MEP-402). Keys are the
/// English copy the server catalogues per code; translations live in
/// `Localizable.xcstrings`. Looked up in the bundle for the language the
/// person picked, so the choice applies even before the app restarts into
/// it. A code with no entry keeps the server's message.
enum ServerErrorCopy {
    static func text(for code: String?) -> String? {
        guard let code else { return nil }

        let key: String.LocalizationValue
        switch code {
        case "invalid_credentials": key = "Incorrect email or password"
        case "otp_invalid": key = "Incorrect or expired code"
        case "otp_cooldown": key = "Too many codes requested — try again later"
        case "unauthorized": key = "Invalid or expired session. Sign in again."
        case "runtime_offline": key = "The computer is offline. Open it and try again."
        case "model_not_on_ios": key = "This AI model is not available on iPhone and iPad. Choose another model, or continue on a computer."
        case "direct_contact_blocked": key = "Direct contact is blocked in this team."
        case "validation_error": key = "Invalid input"
        case "internal_error": key = "Internal server error"
        case "sign_in_failed": key = "Sign-in failed. Use your existing sign-in method or try again."
        case "account_exists": key = "Use your existing sign-in method"
        case "invalid_state": key = "Sign-in expired. Please try again."
        case "invalid_handle": key = "Start sign-in again from the app"
        case "invalid_mfa_code": key = "That code is not valid"
        case "mfa_challenge_expired": key = "This sign-in has expired. Sign in again."
        case "rate_limited": key = "Too many attempts; wait a few minutes"
        case "user_not_found": key = "Your account no longer exists"
        case "username_taken": key = "This username is already in use"
        case "invalid_user_code": key = "This code is wrong or has expired"
        case "email_not_configured": key = "Email sign-in is not available on this server"
        case "session_required": key = "Sign in again to continue"
        case "credential_key_unavailable", "database_credential_key_unavailable": key = "Secure storage is not available on this server. Tell whoever manages it."
        case "owns_shared_team": key = "You own a team that has other people in it. First remove them in Members, or delete the team in Settings → General on a computer. Then ask to delete your account again."
        case "ai_consent_required": key = "Review and accept the current AI data sharing notice in the app before using AI features"
        case "vault_approver_required": key = "Do this from another device already in your Vault"
        case "vault_proof_failed": key = "This device could not be confirmed; try again"
        case "vault_proof_limit": key = "Too many attempts; try again in a few minutes"
        case "vault_last_enrolled": key = "This is the last device in your Vault; it stays"
        case "vault_session_required": key = "Sign in on this device to do this"
        case "vault_password_items_left": key = "Some items in your Vault have not reached this device yet, so the password was not changed. Try again in a few minutes, or change it on a device that opens them."
        // Mexerica: starting the Vault again (MEP-731, MEP-733).
        case "vault_restart_method": key = "This account does not sign in this way."
        case "vault_restart_attempts": key = "Too many attempts. Try again in an hour."
        case "vault_restart_challenge_invalid": key = "Start confirming who you are again."
        case "vault_restart_proof_invalid": key = "Confirm who you are again to start your Vault again."
        case "vault_restart_not_fresh": key = "Sign in again at the provider with your password."
        case "vault_restart_identity": key = "We could not confirm it is you."
        case "vault_restart_code_sent": key = "There is no code to send for this step."
        case "vault_restart_email_unavailable": key = "This cannot be confirmed here right now. Contact support."
        case "vault_restart_limit": key = "Your Vault was started again recently. Try tomorrow."
        case "vault_restart_conflict": key = "Your Vault changed. Try again."
        case "vault_restart_box_reader": key = "The restart was not done. An item opens only on a Box. Keep a copy on a personal device and check that you can open it there before trying again."
        case "vault_restarted": key = "Your Vault was started again on another device. This device is no longer in it."
        // No "forbidden": its messages vary (not a member, required roles) and
        // the server already localizes both shapes; the server message wins.
        default: return nil
        }

        return localized(key)
    }

    private static func localized(_ key: String.LocalizationValue) -> String {
        let tag = NuphosAPI.requestLanguageTag

        if let path = Bundle.main.path(forResource: tag, ofType: "lproj"),
           let bundle = Bundle(path: path) {
            return String(localized: key, bundle: bundle)
        }

        return String(localized: key)
    }
}
