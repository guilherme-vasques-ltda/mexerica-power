// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import AuthenticationServices
import Foundation
import Observation
import SwiftUI

/// Source of truth for "who is signed in". One instance lives for the app's
/// lifetime and every screen reads `state` from it.
@Observable
final class AuthSession {
    enum State: Equatable {
        /// Launch: checking the Keychain for a token and validating it.
        case restoring
        /// No usable session. `error` is copy for the login screen.
        case signedOut(error: String?)
        /// The browser is up, or we are exchanging the callback for a user.
        case signingIn
        case signedIn(NuphosUser)
    }

    private(set) var state: State = .restoring {
        didSet {
            switch state {
            case .signedIn(let user):
                Analytics.shared.identify(user)
                if aiConsentAccepted, let version = aiConsentVersion {
                    LaunchCache.write(LaunchCache.User(user: user, aiConsentVersion: version))
                }
                rememberTerms()
                #if os(iOS) && !NUPHOS_SHARE_EXTENSION
                PlaceMonitor.shared.follow(savedAccounts.active?.id)
                #endif
            case .signedOut:
                Analytics.shared.reset()
                #if os(iOS) && !NUPHOS_SHARE_EXTENSION
                PlaceMonitor.shared.follow(nil)
                #endif
            case .restoring, .signingIn: break
            }
        }
    }
    private(set) var sharingLoginID: UUID?
    private(set) var token: String? {
        didSet { LaunchCache.signedIn(token, after: oldValue) }
    }
    private(set) var aiConsentAccepted = false
    private(set) var aiConsentVersion: String?
    private(set) var aiConsentError: String?
    private(set) var legalConsentStatus: LegalConsentStatus?
    private(set) var legalConsentSupported = true
    private(set) var legalConsentLoaded = false
    private(set) var legalConsentError: String?
    private var checkingLegalConsent = false
    /// Counts what makes a launch's own consent answers old: a consent asked for, saved or revoked after them.
    private var consentChanges = 0
    var legalConsentAccepted: Bool {
        !legalConsentSupported || legalConsentFromDevice || (legalConsentStatus?.allAccepted == true)
    }
    /// Home opened on the acceptance this device saw the server confirm, and the server has not answered since.
    private(set) var legalConsentFromDevice = false
    /// A sign-in's answer comes before its user: kept once both are known.
    private var termsToRemember: (token: String, asked: Bool)?
    /// The Terms could not be read and none is known to be pending: there is nothing to accept, only a connection to wait for.
    var waitingForConnection: Bool { legalConsentError != nil && legalConsentStatus?.allAccepted != false }
    private var reconnectingAs: Int?
    private var reconnectingCovers = false
    /// The waiting screen stays while the server is asked again.
    var reconnecting: Bool { reconnectingAs == generation && reconnectingCovers }
    /// A sign-in that needs the account's second factor: its challenge, and the
    /// backend it came from. The sign-in screen asks for the code.
    private(set) var mfaChallenge: (token: String, origin: String)?

    let savedAccounts: SavedAccounts = {
        #if DEBUG
        // Fixture logins and restored previews must never read or overwrite real accounts.
        // The same check `PreviewIsolation.installIfPreview` makes, which runs after this.
        if PreviewIsolation.isPreview(arguments: CommandLine.arguments, fixture: PreviewIsolation.launchFixture()) {
            return SavedAccounts(read: { nil }, write: { _ in })
        }
        #endif
        return SavedAccounts()
    }()
    private(set) var generation = 0
    /// Home was painted from the cache but the launch check could not reach
    /// Nuphos, so the token is still unchecked. RootView checks again on return.
    private(set) var unverified = false
    private(set) var accountError: String?
    private(set) var languageSyncFailed = false
    private var languageWrite: Task<Void, Never>?
    private(set) var addingAccount = false
    private var returnAccountID: String?
    private var identityOrigin = NuphosAPI.baseURL.absoluteString
    private var pushActivation: Task<Void, Never>?
    private var pushCleanup: Task<Void, Never>?

    static let tokenKey = "session-token"
    private let presentationContext = WebAuthPresentationContext()
    private var webSession: ASWebAuthenticationSession?

    var user: NuphosUser? {
        if case .signedIn(let user) = state { return user }
        return nil
    }

    func restoreForSharing(_ lease: SharedShareSession.Record) async throws {
        try SharedShareSession.validate(lease)
        guard ["https", "http"].contains(lease.backend.scheme?.lowercased() ?? ""),
              lease.backend.host != nil, lease.backend.user == nil, lease.backend.password == nil else { throw SharedShareSession.Failure.identity }
        guard NuphosAPI.rememberOrigin(lease.backend.absoluteString, token: lease.token) else { throw SharedShareSession.Failure.identity }
        NuphosAPI.sharedSessionBaseURL = lease.backend
        let user = try await NuphosAPI.currentUser(token: lease.token)
        try SharedShareSession.validate(lease)
        guard user.id == lease.accountID else { throw SharedShareSession.Failure.identity }
        token = lease.token
        await loadAIConsent()
        guard aiConsentAccepted else { throw SharedShareSession.Failure.unavailable }
        state = .signedIn(user)
    }

    // MARK: - Launch

    /// Restores a saved session. The user the last launch showed opens Home
    /// at once while the token is checked behind it. A token the backend no
    /// longer honours is discarded; a network failure keeps it, and without
    /// a cached user asks the user to retry.
    func restore() async {
        try? savedAccounts.reload()
        #if DEBUG
        // `-preview-home` launch argument: render the home screen with a
        // sample user, for UI work without a real sign-in.
        #if targetEnvironment(simulator)
        if CommandLine.arguments.contains("-clear-preview") {
            UserDefaults.standard.removeObject(forKey: "previewResponses")
        } else if let fixture = ProcessInfo.processInfo.environment["NUPHOS_PREVIEW_RESPONSES"] {
            UserDefaults.standard.set(fixture, forKey: "previewResponses")
        }
        let previewFixture = UserDefaults.standard.string(forKey: "previewResponses")
        #else
        let previewFixture: String? = nil
        #endif
        // Login fixtures exercise the real form without creating a real account.
        if CommandLine.arguments.contains("-preview-login") {
            if previewFixture != nil { URLProtocol.registerClass(PreviewTransport.self) }
            state = .signedOut(error: nil)
            return
        }
        if !CommandLine.arguments.contains("-share-verification") && (CommandLine.arguments.contains("-preview-home") || previewFixture != nil) {
            if previewFixture != nil {
                URLProtocol.registerClass(PreviewTransport.self)
                token = "preview-only"
                Task { await PushNotifications.shared.activate(authToken: "preview-only") }
            }
            aiConsentAccepted = !CommandLine.arguments.contains("-preview-consent")
            aiConsentVersion = AccountAPI.aiConsentVersion
            legalConsentSupported = false
            legalConsentLoaded = true
            let previewName = UserDefaults.standard.string(forKey: "previewUserName")
            state = .signedIn(previewName.map { NuphosUser(id: NuphosUser.preview.id, email: NuphosUser.preview.email, name: $0,
                                                           username: NuphosUser.preview.username, avatarURL: "") } ?? .preview)
            if CommandLine.arguments.contains("-preview-saved-account") {
                try? savedAccounts.save(user: .preview, token: "preview-only", origin: NuphosAPI.baseURL.absoluteString)
            }
            return
        }
        #endif

        // A registry that cannot be read says nothing about who is signed in.
        if savedAccounts.error == nil {
            let signedIn = savedAccounts.accounts.filter { $0.token != nil }.map(\.id)
            MexericaOfflineSend.eraseUnclaimed(signedIn: signedIn)
            #if os(iOS) && !NUPHOS_SHARE_EXTENSION
            PlaceStore.standard.eraseUnclaimed(signedIn: signedIn)
            #endif
        }
        LaunchCache.dropExpired()
        BotWidgetSnapshot.forgetEarlierPosts()
        // The active account, or a token from before saved accounts. Both open
        // the same way, with no reset first: nothing is open to reset, and a
        // reset would drop the cache this launch paints from.
        let account = savedAccounts.active
        let saved: String
        if let account, let accountToken = account.token {
            saved = accountToken
            UserDefaults.standard.set(account.origin, forKey: NuphosAPI.baseURLKey)
            identityOrigin = account.origin
        } else if !savedAccounts.hasRegistry, savedAccounts.error == nil, let legacy = Keychain.read(Self.tokenKey) {
            saved = legacy
        } else {
            // Nobody is signed in, unless the accounts could not be read.
            if savedAccounts.error == nil { eraseKept() }
            state = .signedOut(error: nil)
            return
        }

        let expected = generation
        token = saved
        if let cached = LaunchCache.read(LaunchCache.User.self), cached.aiConsentVersion == AccountAPI.aiConsentVersion,
           account == nil || cached.user.id == account?.user.id {
            aiConsentAccepted = true
            aiConsentVersion = cached.aiConsentVersion
            if !legalConsentLoaded, LaunchCache.hasLists, LaunchCache.terms(token: saved, userId: cached.user.id)?.asked == true {
                legalConsentFromDevice = true
                legalConsentLoaded = true
                legalConsentError = nil
            }
            state = .signedIn(cached.user)
        }
        // Both consents are asked for beside the user, and told only once the user is confirmed:
        // until then neither an answer nor a failure of theirs decides anything.
        let changes = consentChanges
        let aiConsent = Task { try await readAIConsent(saved) }
        let legalConsent = Task { try await LegalConsentAPI.read(token: saved) }
        defer { aiConsent.cancel(); legalConsent.cancel() }
        // Except a "no" with Home already open from this device: it covers Home at once, whoever answers first.
        let refusals = legalConsentFromDevice ? [
            Task {
                guard let status = try? await legalConsent.value, !status.allAccepted,
                      generation == expected, token == saved, changes == consentChanges else { return }
                adopt(legalConsent: status)
            },
            Task {
                guard let answer = try? await aiConsent.value, !answer.accepted,
                      generation == expected, token == saved, changes == consentChanges else { return }
                aiConsentVersion = answer.version
                aiConsentAccepted = false
                eraseKept()
            },
        ] : []
        do {
            let user = try await NuphosAPI.currentUser(token: saved)
            guard generation == expected, token == saved else { return }
            if let account, user.id != account.user.id { throw NuphosAPI.Failure.unauthorized }
            try savedAccounts.save(user: user, token: saved, origin: identityOrigin)
            clearLegacyToken()
            // The AI consent first: the legal one opens Home, and a withdrawn consent must not see it.
            await loadAIConsent { token in try await early(aiConsent, changes) { try await readAIConsent(token) } }
            guard generation == expected, token == saved else { return }
            await loadLegalConsent(userAnswered: true) { token in try await early(legalConsent, changes) { try await LegalConsentAPI.read(token: token) } }
            // Home may already be open from the cache, so the user can sign
            // out, or in again, before this answers. That session wins.
            guard generation == expected, token == saved else { return }
            unverified = legalConsentFromDevice
            sharingLoginID = try? SharedShareSession.publishLogin(token: saved, accountID: user.id, backend: NuphosAPI.baseURL(for: saved))
            state = .signedIn(user)
        } catch NuphosAPI.Failure.unauthorized {
            guard generation == expected, token == saved else { return }
            clearToken()
            guard let account else { state = .signedOut(error: nil); return }
            do { try savedAccounts.invalidate(account.id) }
            catch { state = .signedOut(error: String(localized: "We could not remove the expired session. Try again.")); return }
            state = .signedOut(error: String(localized: "This account's session expired. Sign in again."))
        } catch {
            guard generation == expected, token == saved else { return }
            if self.user != nil {
                unverified = true
                for refusal in refusals { await refusal.value }
                guard generation == expected, token == saved else { return }
                if !legalConsentLoaded {
                    legalConsentError = String(localized: "We could not reach Mexerica. Check your connection and try again.")
                }
                return
            }
            token = nil
            state = .signedOut(error: String(localized: "We could not reach Mexerica. Check your connection and try again."))
        }
    }

    // MARK: - Sign in

    func dismissSignInError() {
        if case .signedOut(let error) = state, error != nil { state = .signedOut(error: nil) }
    }

    func signIn(provider: NuphosWeb.Provider) async {
        guard state != .signingIn else { return }
        let expected = generation
        let origin = NuphosAPI.baseURL.absoluteString
        state = .signingIn

        do {
            let verifier = try NuphosWeb.randomSecret()
            let clientState = try NuphosWeb.randomSecret()
            struct Registration: Decodable { let handle: String; let linkConfirmation: Bool? }
            let registration: Registration = try await AccountAPI.request("native/session", method: "POST", body: [
                "redirectUri": "\(NuphosWeb.callbackScheme)://google-callback", "codeChallenge": NuphosWeb.challenge(verifier),
                "codeChallengeMethod": "S256", "clientState": clientState
            ])
            guard generation == expected, NuphosAPI.baseURL.absoluteString == origin else { return }
            let callback = try await authenticate(url: NuphosWeb.loginURL(baseURL: NuphosAPI.baseURL, handle: registration.handle, provider: provider, linkConfirmation: registration.linkConfirmation == true))
            guard generation == expected, NuphosAPI.baseURL.absoluteString == origin else { return }
            switch NuphosWeb.parseCallback(callback, expectedState: clientState) {
            case .code(let code):
                let result: AccountAPI.SignIn = try await AccountAPI.request("native/session/redeem", method: "POST", body: [
                    "handle": registration.handle, "codeVerifier": verifier, "code": code
                ])
                try await complete(token: result.token, expected: expected, origin: origin)
            case .failure(let message): state = .signedOut(error: message)
            case nil: state = .signedOut(error: String(localized: "Unexpected sign-in response. Please try again."))
            }
        } catch let error as ASWebAuthenticationSessionError where error.code == .canceledLogin {
            if generation == expected { state = .signedOut(error: nil) }
        } catch NuphosAPI.Failure.mfaRequired(let challenge) {
            if generation == expected { askForMfa(challenge, origin: origin) }
        } catch {
            if generation == expected { state = .signedOut(error: error.localizedDescription) }
        }
    }

    /// Exchanges a fresh token for the user, and only then persists it: a
    /// token that cannot fetch its own user is not a session worth keeping.
    /// Throws, so the sign-in screen can say why rather than offer a spent code again.
    private func complete(token: String, expected: Int, origin: String) async throws {
        guard generation == expected, NuphosAPI.baseURL.absoluteString == origin else { return }
        guard NuphosAPI.rememberOrigin(origin, token: token) else { throw NuphosAPI.Failure.unauthorized }
        let user = try await NuphosAPI.currentUser(token: token)
        guard generation == expected, NuphosAPI.baseURL.absoluteString == origin else { return }
        await pushCleanup?.value
        guard generation == expected, NuphosAPI.baseURL.absoluteString == origin else { return }
        try savedAccounts.save(user: user, token: token, origin: origin)
        clearLegacyToken()
        self.token = token
        identityOrigin = origin
        addingAccount = false
        returnAccountID = nil
        await loadAIConsent()
        consentChanges += 1
        await loadLegalConsent(userAnswered: true) { try await LegalConsentAPI.read(token: $0) }
        guard generation == expected, self.token == token else { return }
        sharingLoginID = try? SharedShareSession.publishLogin(token: token, accountID: user.id, backend: NuphosAPI.baseURL(for: token))
        state = .signedIn(user)
        syncPickedLanguage(user: user)
        Analytics.shared.track("login")
    }

    /// Saves the language picked before sign-in on the account (MEP-402), so
    /// server errors and push follow it on every device. Best effort: the
    /// sign-in already succeeded, and a later launch retries from the pick.
    private func syncPickedLanguage(user: NuphosUser) {
        let picked = UserDefaults.standard.string(forKey: OnboardingLanguage.preferenceKey) ?? ""
        guard !picked.isEmpty,
              OnboardingLanguage.effectiveCode(picked) != OnboardingLanguage.effectiveCode(user.language)
        else { return }

        saveLanguage(picked)
    }

    /// Keep rapid changes ordered. A late reply must never replace the current profile.
    func saveLanguage(_ code: String) {
        guard let token else { return }
        let expected = generation
        let previous = languageWrite
        languageSyncFailed = false
        languageWrite = Task {
            await previous?.value
            guard expected == generation, self.token == token else { return }
            let result: AccountAPI.Empty? = try? await AccountAPI.request(
                "me", method: "PATCH", token: token, body: ["language": code]
            )
            guard expected == generation, self.token == token,
                  UserDefaults.standard.string(forKey: OnboardingLanguage.preferenceKey) == code else { return }
            languageSyncFailed = result == nil
        }
    }

    func addAccount() {
        returnAccountID = savedAccounts.active?.id
        addingAccount = true
        resetIdentity()
        state = .signedOut(error: nil)
    }

    func cancelAddAccount() async {
        let previous = returnAccountID
        addingAccount = false
        returnAccountID = nil
        if let previous { await selectAccount(previous) }
        else { resetIdentity(); state = .signedOut(error: nil) }
    }

    func selectAccount(_ id: String) async {
        guard let account = savedAccounts.accounts.first(where: { $0.id == id }) else { return }
        if account.token == nil {
            addAccount()
            UserDefaults.standard.set(account.origin, forKey: NuphosAPI.baseURLKey)
            return
        }
        guard let saved = account.token else { return }
        if savedAccounts.active?.id == id, token == saved, user?.id == account.user.id { return }
        do { try savedAccounts.select(id) }
        catch { accountError = String(localized: "We could not save the account selection. Try again."); return }
        resetIdentity()
        addingAccount = false
        returnAccountID = nil
        let expected = generation
        state = .restoring
        await pushCleanup?.value
        guard generation == expected else { return }
        UserDefaults.standard.set(account.origin, forKey: NuphosAPI.baseURLKey)
        identityOrigin = account.origin
        token = saved
        do {
            let user = try await NuphosAPI.currentUser(token: saved)
            guard generation == expected else { return }
            guard user.id == account.user.id else { throw NuphosAPI.Failure.unauthorized }
            try savedAccounts.save(user: user, token: saved, origin: account.origin)
            await loadAIConsent()
            await loadLegalConsent()
            guard generation == expected else { return }
            sharingLoginID = try? SharedShareSession.publishLogin(token: saved, accountID: user.id, backend: NuphosAPI.baseURL(for: saved))
            state = .signedIn(user)
        } catch NuphosAPI.Failure.unauthorized {
            guard generation == expected else { return }
            do { try savedAccounts.invalidate(id) }
            catch { state = .signedOut(error: String(localized: "We could not remove the expired session. Try again.")); return }
            token = nil
            state = .signedOut(error: String(localized: "This account's session expired. Sign in again."))
        } catch {
            guard generation == expected else { return }
            token = nil
            state = .signedOut(error: String(localized: "We could not open this account. Check your connection and try again."))
        }
    }

    func removeAccount(_ id: String) {
        guard let account = savedAccounts.accounts.first(where: { $0.id == id }) else { return }
        if savedAccounts.active?.id == id, token != nil { signOut(); return }
        do { try savedAccounts.remove(id) }
        catch { accountError = String(localized: "We could not remove this saved account. Try again."); return }
        MexericaOfflineSend.signedOut(id)
        erasePlaces(of: id)
        let cleanup = pushCleanup
        if let token = account.token { Task { await cleanup?.value; await AccountAPI.endSession(token: token) } }
    }

    private func erasePlaces(of account: String) {
        #if os(iOS) && !NUPHOS_SHARE_EXTENSION
        PlaceMonitor.shared.erase(account)
        #endif
    }

    private func resetIdentity() {
        languageWrite?.cancel()
        languageWrite = nil
        languageSyncFailed = false
        accountError = nil
        sharingLoginID = nil
        SharedShareSession.revoke()
        BotShareSuggestions.forgetAll()
        PushNotifications.shared.invalidateRouting()
        generation += 1
        unverified = false
        webSession?.cancel()
        webSession = nil
        let previous = pushCleanup
        let activation = pushActivation
        pushCleanup = Task { await previous?.value; await activation?.value; await PushNotifications.shared.deactivate() }
        token = nil
        aiConsentAccepted = false
        aiConsentVersion = nil
        aiConsentError = nil
        clearLegalConsent()
        MexericaOfflineSend.deactivate()
        eraseKept()
    }

    /// What this device kept to show the account that is leaving.
    private func eraseKept() {
        ComposerDrafts.clear()
        LaunchCache.clear()
        ResponseCache.clear()
        TransferFiles.clear()
        BotWidgetSnapshot.clear()
    }

    func activatePush() async {
        let expected = generation
        await pushCleanup?.value
        guard expected == generation, let token, user != nil else { return }
        let task = Task {
            guard self.generation == expected, self.token == token else { return }
            await PushNotifications.shared.activate(authToken: token)
        }
        pushActivation = task
        await task.value
    }

    private func authenticate(url: URL) async throws -> URL {
        try await withCheckedThrowingContinuation { continuation in
            let session = ASWebAuthenticationSession(
                url: url,
                callback: .customScheme(NuphosWeb.callbackScheme)
            ) { callbackURL, error in
                if let error {
                    continuation.resume(throwing: error)
                } else if let callbackURL {
                    continuation.resume(returning: callbackURL)
                } else {
                    continuation.resume(throwing: Failure.noCallback)
                }
            }
            session.presentationContextProvider = presentationContext
            // Shared cookies: a Google account already signed in on this
            // device is one tap away instead of a full credential entry.
            session.prefersEphemeralWebBrowserSession = false
            webSession = session

            if !session.start() {
                continuation.resume(throwing: Failure.couldNotStart)
            }
        }
    }

    /// A failed lookup keeps what is known: nothing on a fresh sign-in, the
    /// cached answer on a launch that already opened Home.
    ///
    /// The backend names the notice it is asking about and whether this account
    /// has accepted it, so both are taken as given. A backend older than this
    /// build answers with the previous notice, and comparing that answer against
    /// the notice this build ships would leave the account with no way to agree.
    func loadAIConsent() async {
        consentChanges += 1
        await loadAIConsent(readAIConsent)
    }

    private func readAIConsent(_ token: String) async throws -> AccountAPI.Consent {
        try await AccountAPI.request("ai-consent", token: token)
    }

    private func loadAIConsent(_ read: (String) async throws -> AccountAPI.Consent) async {
        aiConsentError = nil
        guard let token else { return }
        let expected = generation
        do {
            let result = try await read(token)
            guard generation == expected, self.token == token else { return }
            AccountAPI.keepConsentVersion(server: result.version)
            aiConsentVersion = result.version
            aiConsentAccepted = result.accepted
            if !result.accepted { LaunchCache.forgetUser() }
        } catch { if generation == expected, !Task.isCancelled { aiConsentError = error.localizedDescription } }
    }

    /// Answers for the notice the backend asked about, or, before it has
    /// answered at all, the one this build shows.
    func setAIConsent(accepted: Bool) async throws {
        guard let token else { throw NuphosAPI.Failure.unauthorized }
        let version = aiConsentVersion ?? AccountAPI.aiConsentVersion
        let expected = generation
        consentChanges += 1
        let result: AccountAPI.Consent = try await AccountAPI.request("ai-consent", method: "PUT", token: token, body: ["version": version, "accepted": accepted])
        guard generation == expected, self.token == token else { return }
        consentChanges += 1
        aiConsentAccepted = result.accepted
        if !accepted { eraseKept() }
    }

    /// What a launch asked for beside its user. After a change since then that answer is older, so the server is asked again.
    private func early<T: Sendable>(_ asked: Task<T, Error>, _ changes: Int, orAsk ask: () async throws -> T) async throws -> T {
        if changes == consentChanges {
            let answer = await asked.result
            if changes == consentChanges { return try answer.get() }
        }
        return try await ask()
    }

    /// Asks again for what the missing connection kept from being read.
    func reconnect() async {
        guard waitingForConnection || unverified, reconnectingAs != generation else { return }
        let expected = generation
        reconnectingAs = expected
        reconnectingCovers = waitingForConnection
        defer { if reconnectingAs == expected { reconnectingAs = nil } }
        if unverified { await restore() } else { await loadLegalConsent() }
    }

    func loadLegalConsent() async {
        consentChanges += 1
        await loadLegalConsent { try await LegalConsentAPI.read(token: $0) }
    }

    private func loadLegalConsent(userAnswered: Bool = false, _ read: (String) async throws -> LegalConsentStatus?) async {
        legalConsentError = nil
        guard let token else { return }
        let expected = generation
        do {
            let result = try await read(token)
            guard generation == expected, self.token == token else { return }
            adopt(legalConsent: result, userAnswered: userAnswered)
        } catch {
            if generation == expected, self.token == token, !Task.isCancelled {
                // Home opened from this device stays, and is asked about again.
                if legalConsentFromDevice { unverified = true; return }
                legalConsentError = String(localized: "We could not reach Mexerica. Check your connection and try again.")
            }
        }
    }

    /// Nil is a server that asks for no Terms, kept only if it also answered for the user just now:
    /// a network that answers for everything, such as a hotel's, does not count.
    private func adopt(legalConsent result: LegalConsentStatus?, userAnswered: Bool = false) {
        legalConsentSupported = result != nil
        legalConsentStatus = result
        legalConsentFromDevice = false
        legalConsentLoaded = true
        guard let token else { return }
        if let result, !result.allAccepted {
            termsToRemember = nil
            LaunchCache.forgetTerms()
        } else if result != nil || userAnswered {
            termsToRemember = (token, result != nil)
            rememberTerms()
        }
    }

    private func rememberTerms() {
        guard let kept = termsToRemember, let user, kept.token == token else { return }
        termsToRemember = nil
        LaunchCache.rememberTerms(token: kept.token, userId: user.id, asked: kept.asked)
    }

    /// The backend refused an open app for the missing acceptance: reads it again, so the screen
    /// opens now rather than on the next launch. Several requests are refused at once; one read answers.
    func legalConsentRefused(token refused: String) async {
        guard token == refused, legalConsentLoaded, legalConsentAccepted, !checkingLegalConsent else { return }
        checkingLegalConsent = true
        LaunchCache.forgetTerms()
        if legalConsentFromDevice {
            legalConsentFromDevice = false
            legalConsentLoaded = false
        }
        defer { checkingLegalConsent = false }
        await loadLegalConsent()
    }

    func acceptLegalConsent(termsVersion: String, privacyVersion: String) async throws {
        guard let token else { throw NuphosAPI.Failure.unauthorized }
        let expected = generation
        consentChanges += 1
        let result = try await LegalConsentAPI.save(
            token: token,
            termsVersion: termsVersion,
            termsAccepted: true,
            privacyVersion: privacyVersion,
            privacyAccepted: true
        )
        guard generation == expected, self.token == token else { return }
        consentChanges += 1
        adopt(legalConsent: result)
        legalConsentError = nil
    }

    func emailSignIn(email: String, credential: String, password: Bool, newPassword: String? = nil) async throws {
        guard state != .signingIn else { return }
        let expected = generation
        let origin = NuphosAPI.baseURL.absoluteString
        state = .signingIn
        do {
            var body = ["email": email]
            body[password ? "password" : "code"] = credential
            if let newPassword { body["password"] = newPassword }
            let path = newPassword != nil ? "password/set" : password ? "password/sign-in" : "email/verify-code"
            let result: AccountAPI.SignIn = try await AccountAPI.request(path, method: "POST", body: body)
            try await complete(token: result.token, expected: expected, origin: origin)
        } catch NuphosAPI.Failure.mfaRequired(let challenge) {
            if generation == expected { askForMfa(challenge, origin: origin) }
        } catch {
            if generation == expected { state = .signedOut(error: error.localizedDescription) }
            throw error
        }
    }

    private func askForMfa(_ challenge: String, origin: String) {
        mfaChallenge = (challenge, origin)
        state = .signedOut(error: nil)
    }

    /// The second step of a sign-in that asked for it: an authenticator or
    /// recovery code. Throws when the code is refused, so the screen can say so.
    func verifyMfa(code: String) async throws { try await verifyMfa(["code": code]) }

    /// The same step answered with a passkey (`Passkeys.answer`).
    func verifyMfa(passkey: [String: Any]) async throws { try await verifyMfa(["passkey": passkey]) }

    private func verifyMfa(_ answer: [String: Any]) async throws {
        guard let challenge = mfaChallenge, state != .signingIn else { return }
        let expected = generation
        state = .signingIn
        do {
            let result: AccountAPI.SignIn = try await AccountAPI.request(
                "mfa/verify", method: "POST", body: answer.merging(["mfaToken": challenge.token]) { a, _ in a }
            )
            mfaChallenge = nil
            try await complete(token: result.token, expected: expected, origin: challenge.origin)
        } catch {
            if generation == expected { state = .signedOut(error: nil) }
            throw error
        }
    }

    func cancelMfa() { mfaChallenge = nil }

    // MARK: - Signed in

    /// Re-fetches the user, e.g. on pull-to-refresh. A 401 signs out.
    func updateProfile(name: String, username: String, avatarURL: String) async throws {
        guard let token else { throw NuphosAPI.Failure.unauthorized }
        let expected = generation
        let user: NuphosUser = try await AccountAPI.request("me", method: "PATCH", token: token, body: ["name": name, "username": username, "avatarURL": avatarURL])
        guard generation == expected, self.token == token else { return }
        try savedAccounts.save(user: user, token: token, origin: identityOrigin)
        state = .signedIn(user)
    }

    /// Uploads a profile photo, or removes it with `nil`.
    func setAvatar(_ image: Data?) async throws {
        guard let token else { throw NuphosAPI.Failure.unauthorized }
        let expected = generation
        let user: NuphosUser = try await AccountAPI.request("me/avatar", method: image == nil ? "DELETE" : "PUT", token: token, upload: image)
        guard generation == expected, self.token == token else { return }
        try savedAccounts.save(user: user, token: token, origin: identityOrigin)
        state = .signedIn(user)
    }

    func refreshUser() async {
        guard let token, case .signedIn = state else { return }
        let expected = generation
        do {
            let user = try await NuphosAPI.currentUser(token: token)
            guard generation == expected, self.token == token else { return }
            try savedAccounts.save(user: user, token: token, origin: identityOrigin)
            state = .signedIn(user)
        } catch NuphosAPI.Failure.unauthorized {
            guard generation == expected, self.token == token else { return }
            signOut(error: NuphosAPI.Failure.unauthorized.localizedDescription)
        } catch {
            // Keep showing what we have; transient failures are not a reason
            // to drop a session.
        }
    }

    func signOut(error: String? = nil) {
        let ended = token
        if let id = savedAccounts.active?.id {
            do { try savedAccounts.remove(id) }
            catch { accountError = String(localized: "We could not sign out. Try again."); return }
            // An expired session keeps its unsent messages for the same account's next sign-in.
            if error == nil {
                MexericaOfflineSend.signedOut(id)
                erasePlaces(of: id)
            }
        }
        Analytics.shared.track("logout")
        resetIdentity()
        TransferFiles.clearLoose()
        addingAccount = false
        returnAccountID = nil
        clearLegacyToken()
        #if DEBUG
        if !PreviewIsolation.isActive { Keychain.delete("openai-api-key") }
        #else
        Keychain.delete("openai-api-key")
        #endif
        let cleanup = pushCleanup
        Task {
            await cleanup?.value
            if let ended { await AccountAPI.endSession(token: ended) }
        }
        state = .signedOut(error: error)
    }

    private func clearLegacyToken() {
        #if DEBUG
        guard !PreviewIsolation.isActive else { return }
        #endif
        Keychain.delete(Self.tokenKey)
    }

    private func clearToken() {
        sharingLoginID = nil
        SharedShareSession.revoke()
        BotShareSuggestions.forgetAll()
        clearLegacyToken()
        MexericaOfflineSend.deactivate()
        eraseKept()
        token = nil
        unverified = false
        aiConsentAccepted = false
        aiConsentVersion = nil
        clearLegalConsent()
    }

    private func clearLegalConsent() {
        legalConsentStatus = nil
        legalConsentSupported = true
        legalConsentLoaded = false
        legalConsentError = nil
        legalConsentFromDevice = false
        termsToRemember = nil
    }

    enum Failure: LocalizedError {
        case noCallback
        case couldNotStart

        var errorDescription: String? {
            switch self {
            case .noCallback: String(localized: "The sign-in window closed before finishing. Please try again.")
            case .couldNotStart: String(localized: "We could not open the sign-in window. Please try again.")
            }
        }
    }
}

/// Anchors a system web-authentication sheet to the app's key window. Shared
/// by sign-in and the connector connect flows.
final class WebAuthPresentationContext: NSObject, ASWebAuthenticationPresentationContextProviding {
    nonisolated func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        MainActor.assumeIsolated {
            #if NUPHOS_SHARE_EXTENSION
            return ASPresentationAnchor()
            #elseif os(macOS)
            return NSApplication.shared.keyWindow ?? NSApplication.shared.windows.first ?? ASPresentationAnchor()
            #else
            let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
            if let window = scenes.flatMap(\.windows).first(where: \.isKeyWindow) ?? scenes.first?.windows.first {
                return window
            }
            // Sign-in is only ever started from a button on screen, so a
            // scene exists; this is the last resort, not a code path.
            guard let scene = scenes.first else {
                preconditionFailure("Sign-in started with no window scene to present from")
            }
            return UIWindow(windowScene: scene)
            #endif
        }
    }
}
