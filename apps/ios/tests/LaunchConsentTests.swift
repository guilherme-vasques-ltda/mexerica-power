// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import Foundation

/// A launch with a saved account asks for the user and both consents together, and tells the
/// consents only after the user. Every request waits here until its test answers it.
@main @MainActor struct LaunchConsentTests {
    static func main() async {
        let tests: [(String, () async throws -> Void)] = [
            ("asks for the user and both consents together", asksForTheUserAndBothConsentsTogether),
            ("consents that answer late are still used", consentsThatAnswerLateAreStillUsed),
            ("a refused token drops consents refused first", { try await aRefusedToken(consents: .before(accepted: false)) }),
            ("a refused token drops consents refused later", { try await aRefusedToken(consents: .after(accepted: false)) }),
            ("a refused token drops consents accepted first", { try await aRefusedToken(consents: .before(accepted: true)) }),
            ("a refused token drops consents accepted later", { try await aRefusedToken(consents: .after(accepted: true)) }),
            ("a refused token waits for no consent", { try await aRefusedToken(consents: .never) }),
            ("another user drops the consents", anotherUserDropsTheConsents),
            ("an offline launch checks again on return", anOfflineLaunchChecksAgainOnReturn),
            ("an offline launch waits for the connection and opens Home", anOfflineLaunchWaitsForTheConnection),
            ("pending consent is never taken for a missing connection", pendingConsentIsNotAMissingConnection),
            ("a kept acceptance opens Home before the server answers", aKeptAcceptanceOpensHomeFirst),
            ("a kept acceptance opens Home offline and is confirmed later", aKeptAcceptanceOpensHomeOffline),
            ("Terms asked for cover Home though the user cannot be read", refusedTermsCoverHomeWithoutTheUser),
            ("AI consent withdrawn covers Home though the user cannot be read", withdrawnAIConsentCoversHomeWithoutTheUser),
            ("AI consent withdrawn stays known on the next launch", withdrawnAIConsentIsKnownOnTheNextLaunch),
            ("a refusal with Home open from the device covers it offline", aRefusalCoversHomeOpenedFromTheDevice),
            ("a kept acceptance needs lists to show, its account and a server that asks", aKeptAcceptanceIsNarrow),
            ("only the server's yes is kept", onlyTheServersYesIsKept),
            ("a server without Terms is noted only beside its user", aServerWithoutTermsIsNotedOnlyBesideItsUser),
            ("a refused session leaves nothing on the device", aRefusedSessionLeavesNothing),
            ("a launch without an account leaves nothing, unless accounts cannot be read", aLaunchWithoutAnAccountLeavesNothing),
            ("an offline launch without a cached user asks to retry", anOfflineLaunchWithoutACachedUserAsksToRetry),
            ("withdrawn AI consent known first never shows Home", withdrawnAIConsentKnownFirstNeverShowsHome),
            ("withdrawn AI consent that answers last never shows Home", withdrawnAIConsentThatAnswersLastNeverShowsHome),
            ("a legal consent failure shows its screen", aLegalConsentFailureShowsItsScreen),
            ("an AI consent failure keeps what is known", anAIConsentFailureKeepsWhatIsKnown),
            ("legal consent not accepted is asked for", legalConsentNotAcceptedIsAskedFor),
            ("an older server without legal consent opens Home", anOlderServerWithoutLegalConsentOpensHome),
            ("a consent read again on return wins", aConsentReadAgainOnReturnWins),
            ("legal consent accepted during the check wins", legalConsentAcceptedDuringTheCheckWins),
            ("a revocation during the check wins", aRevocationDuringTheCheckWins),
            ("a revocation while the early answer is waited for wins", aRevocationWhileTheEarlyAnswerIsWaitedForWins),
            ("a revocation sent before the check wins", aRevocationSentBeforeTheCheckWins),
            ("signing out during the check drops its answers", signingOutDuringTheCheckDropsItsAnswers),
            ("another account never takes this one's answers", anotherAccountNeverTakesThisOnesAnswers),
        ]
        var failed = 0
        for (name, test) in tests {
            do { try await test() } catch { failed += 1; print("FAIL: \(name): \(error)") }
            asked.forEach { $0.answer(.failure(offline)) }
            for _ in 0..<50 { await Task.yield() }
        }
        guard failed == 0 else { print("\(failed) of \(tests.count) launch consent checks failed"); exit(1) }
        print("Launch consent checks passed (\(tests.count))")
    }

    // MARK: - The server

    private static let me = "me", ai = "ai-consent", legal = "legal-consent", save = "save ai-consent"
    private static let refused = NuphosAPI.Failure.unauthorized
    private static let offline = URLError(.notConnectedToInternet)
    private static let expired = "This account's session expired. Sign in again."
    private static let unreachable = "We could not reach Mexerica. Check your connection and try again."

    /// One request. It ends when its test answers it or, as URLSession's do, when its task is cancelled.
    private final class Asked: Sendable {
        let path: String, token: String
        private(set) var cancelled = false
        private var waiting: CheckedContinuation<Any, Error>?
        init(_ path: String, _ token: String) { (self.path, self.token) = (path, token) }

        func answer(_ result: Result<Any, Error>) {
            nonisolated(unsafe) let result = result
            waiting?.resume(with: result)
            waiting = nil
        }
        func value<T>() async throws -> T {
            try await withTaskCancellationHandler {
                try await withCheckedThrowingContinuation { waiting = $0 }
            } onCancel: {
                Task { @MainActor in
                    self.cancelled = true
                    if !LaunchConsentTests.answersWhenCancelled { self.answer(.failure(URLError(.cancelled))) }
                }
            } as! T
        }
    }

    private static var asked: [Asked] = []
    /// Set, an answer already on its way arrives even after its request was cancelled.
    fileprivate static var answersWhenCancelled = false

    private static func ask<T>(_ path: String, _ token: String) async throws -> T {
        let request = Asked(path, token)
        asked.append(request)
        return try await request.value()
    }

    private static func user(_ id: String, name: String = "") -> NuphosUser {
        NuphosUser(id: id, email: "", name: name, username: "", avatarURL: "")
    }
    private static func aiConsent(_ accepted: Bool) -> AccountAPI.Consent { .init(version: AccountAPI.aiConsentVersion, accepted: accepted) }
    private static func legalConsent(_ accepted: Bool) -> Data {
        let doc: [String: Any] = ["requiredVersion": "v1", "accepted": accepted]
        return try! JSONSerialization.data(withJSONObject: ["version": "v1", "terms": doc, "privacy": doc, "allAccepted": accepted])
    }

    // MARK: - The launch

    private struct Failed: Error, CustomStringConvertible { let description: String }
    private static func check(_ condition: Bool, _ message: String) throws {
        if !condition { throw Failed(description: "\(message); asked: \(asked.map(\.path))") }
    }
    private static func until(_ what: String, _ condition: () -> Bool) async throws {
        let end = ContinuousClock.now + .seconds(2)
        while !condition() {
            try check(ContinuousClock.now < end, "still waiting for: \(what)")
            await Task.yield()
        }
    }
    /// Lets what was answered so far arrive, for checks that nothing changed.
    private static func settle() async { for _ in 0..<200 { await Task.yield() } }

    private static func count(_ path: String) -> Int { asked.count { $0.path == path } }
    /// Answers, or fails, the request number `nth` for `path`, once it is there.
    private static func answer(_ path: String, _ value: Any, nth: Int = 1) async throws {
        try await request(path, nth).answer(.success(value))
    }
    private static func fail(_ path: String, _ error: Error) async throws {
        try await request(path, 1).answer(.failure(error))
    }
    private static func request(_ path: String, _ nth: Int) async throws -> Asked {
        try await until("request \(nth) for \(path)") { count(path) >= nth }
        return asked.filter { $0.path == path }[nth - 1]
    }

    /// What RootView shows as Home.
    private static func home(_ session: AuthSession) -> Bool {
        session.user != nil && session.legalConsentError == nil && session.legalConsentLoaded
            && session.legalConsentAccepted && session.aiConsentAccepted
    }

    /// Alice, last of `accounts`, signed in on an earlier launch; the check of this one is under way.
    private static func launch(accounts: [String] = ["alice"], cached: Bool = true, kept: LaunchCache.Terms? = nil) async throws -> (AuthSession, Task<Void, Never>) {
        answersWhenCancelled = false
        Keychain.items = [:]
        LaunchCache.user = nil
        NuphosAPI.me = { user("u-\($0)") }
        AccountAPI.consentReply = nil
        AccountAPI.legalConsentReply = nil
        AccountAPI.sentConsent = nil
        let earlier = AuthSession()
        for name in accounts {
            if earlier.user != nil { earlier.addAccount() }
            AccountAPI.signInToken = name
            try await earlier.emailSignIn(email: "\(name)@example.com", credential: "123456", password: false)
        }
        if !cached { LaunchCache.user = nil }
        LaunchCache.kept = kept
        asked = []
        NuphosAPI.me = { try await ask(me, $0) }
        AccountAPI.consentReply = { token in
            let saving = AccountAPI.sentConsent != nil
            AccountAPI.sentConsent = nil
            return try await ask(saving ? save : ai, token)
        }
        AccountAPI.legalConsentReply = { try await ask(legal, $0) }
        let session = AuthSession()
        let restoring = Task { await session.restore() }
        try await until("the user is asked for") { count(me) == 1 }
        return (session, restoring)
    }

    private static func assertNothingToldYet(_ session: AuthSession) async throws {
        await settle()
        try check(session.state == .signedIn(user("u-alice")), "the check changed the state: \(session.state)")
        try check(session.aiConsentAccepted && session.aiConsentError == nil, "the AI consent was told before the user")
        try check(!session.legalConsentLoaded && session.legalConsentError == nil, "the legal consent was told before the user")
        try check(LaunchCache.user != nil, "the cache was changed before the user")
        try check(!home(session), "Home was shown before the user")
    }

    // MARK: - Tests

    private static func asksForTheUserAndBothConsentsTogether() async throws {
        let (session, restoring) = try await launch()
        try await until("three requests before the first answer") { asked.count == 3 }
        try check(Set(asked.map(\.path)) == [me, ai, legal] && asked.allSatisfy { $0.token == "alice" }, "asked for something else")
        try await answer(ai, aiConsent(true))
        try await answer(legal, legalConsent(true))
        try await assertNothingToldYet(session)
        try await answer(me, user("u-alice", name: "Alice"))
        await restoring.value
        try check(home(session) && session.user?.name == "Alice", "Home did not open on the confirmed user")
        try check(asked.count == 3, "something was asked twice")
        try check(SharedShareSession.publishedToken == "alice", "the share sheet was not given the session")
    }

    private static func consentsThatAnswerLateAreStillUsed() async throws {
        let (session, restoring) = try await launch()
        try await answer(me, user("u-alice"))
        try await answer(legal, legalConsent(true))
        await settle()
        try check(!home(session), "Home opened before the AI consent was known")
        try await answer(ai, aiConsent(true))
        await restoring.value
        try check(home(session) && asked.count == 3, "the late answers were not used")
    }

    /// Whether the consents answer before or after the user, and with an acceptance or a refusal.
    private enum Consents { case before(accepted: Bool), after(accepted: Bool), never }

    private static func aRefusedToken(consents: Consents) async throws {
        let (session, restoring) = try await launch()
        try await until("both consents are asked for") { asked.count == 3 }
        func answerConsents(_ accepted: Bool) async throws {
            if accepted {
                try await answer(ai, aiConsent(true))
                try await answer(legal, legalConsent(true))
            } else {
                try await fail(ai, NuphosAPI.Failure.http(401, message: nil, serverCode: nil))
                try await fail(legal, NuphosAPI.Failure.http(401, message: nil, serverCode: nil))
            }
        }
        if case .before(let accepted) = consents {
            try await answerConsents(accepted)
            try await assertNothingToldYet(session)
        }
        if case .after = consents { answersWhenCancelled = true }
        try await fail(me, refused)
        try await until("signed out") { session.state != .signedIn(user("u-alice")) }
        try assertRefusedAsBefore(session)
        if case .after(let accepted) = consents { try await answerConsents(accepted) }
        await restoring.value
        await settle()
        try assertRefusedAsBefore(session)
        if case .never = consents { try check(asked.filter(\.cancelled).map(\.path) == [ai, legal], "the consents were left waiting") }
    }

    private static func assertRefusedAsBefore(_ session: AuthSession) throws {
        try check(session.state == .signedOut(error: expired), "ended as \(session.state)")
        try check(session.token == nil && session.savedAccounts.accounts.map(\.token) == [nil], "the refused token was kept")
        try check(LaunchCache.user == nil && SharedShareSession.publishedToken == nil, "the refused session was kept on the device")
        try check(!session.aiConsentAccepted && session.aiConsentVersion == nil && session.aiConsentError == nil, "an AI consent was told")
        try check(!session.legalConsentLoaded && session.legalConsentStatus == nil && session.legalConsentError == nil, "a legal consent was told")
        try check(asked.count == 3, "something else was asked")
    }

    private static func anotherUserDropsTheConsents() async throws {
        let (session, restoring) = try await launch()
        try await answer(ai, aiConsent(true))
        try await answer(legal, legalConsent(true))
        try await assertNothingToldYet(session)
        try await answer(me, user("u-grace"))
        await restoring.value
        try assertRefusedAsBefore(session)
    }

    private static func anOfflineLaunchChecksAgainOnReturn() async throws {
        let (session, restoring) = try await launch()
        // Even when only the user could not be read, the consents are not told without it.
        try await answer(legal, legalConsent(true))
        try await assertNothingToldYet(session)
        try await fail(me, offline)
        // The AI consent never answers: what the device does offline does not wait for it.
        try await until("unverified") { session.unverified }
        await restoring.value
        try check(session.state == .signedIn(user("u-alice")) && session.token == "alice", "going offline signed out")
        try check(session.aiConsentAccepted && session.aiConsentError == nil && LaunchCache.user != nil, "going offline dropped what was known")
        try check(!session.legalConsentLoaded && session.legalConsentError == unreachable, "the retry screen did not show")
        try check(asked.count == 3, "something else was asked")

        let again = Task { await session.restore() }
        try await answer(ai, aiConsent(true), nth: 2)
        try await answer(legal, legalConsent(true), nth: 2)
        try await answer(me, user("u-alice"), nth: 2)
        await again.value
        try check(home(session) && !session.unverified && asked.count == 6, "the next check did not open Home")
    }

    private static func anOfflineLaunchWaitsForTheConnection() async throws {
        let (session, restoring) = try await launch()
        try await fail(me, offline)
        await restoring.value
        try check(session.waitingForConnection && !session.reconnecting, "the waiting screen did not show")

        let failing = Task { await session.reconnect() }
        try await until("asking again") { session.reconnecting }
        await session.reconnect()
        try await request(me, 2).answer(.failure(offline))
        await failing.value
        try check(session.waitingForConnection && !session.reconnecting && count(me) == 2, "a failed retry left the waiting screen")

        let answered = Task { await session.reconnect() }
        try await answer(ai, aiConsent(true), nth: 3)
        try await answer(legal, legalConsent(true), nth: 3)
        try await answer(me, user("u-alice"), nth: 3)
        await answered.value
        try check(home(session) && !session.waitingForConnection && !session.reconnecting, "the connection did not open Home")
    }

    private static func pendingConsentIsNotAMissingConnection() async throws {
        let (session, restoring) = try await launch()
        try await answer(ai, aiConsent(true))
        try await answer(legal, legalConsent(false))
        try await answer(me, user("u-alice"))
        await restoring.value
        let again = Task { await session.loadLegalConsent() }
        try await request(legal, 2).answer(.failure(offline))
        await again.value
        try check(session.legalConsentError == unreachable && !session.waitingForConnection, "the documents to accept were hidden")
        try check(!home(session), "Home was shown")
    }

    private static func launchKept(asked asks: Bool = true, user id: String = "u-alice") async throws -> (AuthSession, Task<Void, Never>) {
        try await launch(kept: .init(token: "alice", userId: id, asked: asks))
    }

    private static func aKeptAcceptanceOpensHomeFirst() async throws {
        let (session, restoring) = try await launchKept()
        try check(home(session) && session.legalConsentFromDevice, "Home waited for the server")
        try await answer(ai, aiConsent(true))
        try await answer(legal, legalConsent(true))
        try await answer(me, user("u-alice"))
        await restoring.value
        try check(home(session) && !session.legalConsentFromDevice && !session.unverified, "the server's answer was not adopted")
    }

    private static func aKeptAcceptanceOpensHomeOffline() async throws {
        let (session, restoring) = try await launchKept()
        try await fail(me, offline); try await fail(ai, offline); try await fail(legal, offline)
        await restoring.value
        try check(home(session) && session.unverified && !session.waitingForConnection && !session.reconnecting, "Home did not stay open")
        try check(LaunchCache.kept != nil, "a missing connection dropped the acceptance")
        let again = Task { await session.reconnect() }
        try await answer(me, user("u-alice"), nth: 2)
        try await answer(ai, aiConsent(true), nth: 2)
        try await request(legal, 2).answer(.failure(offline))
        await again.value
        try check(home(session) && session.unverified, "Terms still unread were taken as confirmed")
        let last = Task { await session.reconnect() }
        try await answer(me, user("u-alice"), nth: 3)
        try await answer(ai, aiConsent(true), nth: 3)
        try await answer(legal, legalConsent(true), nth: 3)
        await last.value
        try check(home(session) && !session.unverified && !session.legalConsentFromDevice, "the session was not confirmed")
    }

    private static func refusedTermsCoverHomeWithoutTheUser() async throws {
        let (session, restoring) = try await launchKept()
        try await answer(legal, legalConsent(false))
        try await until("the Terms cover Home") { !home(session) }
        try check(session.legalConsentStatus?.allAccepted == false && LaunchCache.kept == nil, "the documents are not shown")
        try await fail(ai, offline); try await fail(me, offline)
        await restoring.value
        try check(!home(session) && !session.waitingForConnection, "the documents were hidden")
    }

    private static func withdrawnAIConsentCoversHomeWithoutTheUser() async throws {
        let (session, restoring) = try await launchKept()
        try await answer(ai, aiConsent(false))
        try await until("the notice covers Home") { !home(session) }
        try await fail(legal, offline); try await fail(me, offline)
        await restoring.value
        try check(!session.aiConsentAccepted && LaunchCache.user == nil && LaunchCache.kept == nil, "what was kept stayed")
    }

    private static func withdrawnAIConsentIsKnownOnTheNextLaunch() async throws {
        let (_, restoring) = try await launch()
        try await answer(ai, aiConsent(false))
        try await answer(legal, legalConsent(true))
        try await answer(me, user("u-alice"))
        await restoring.value
        asked = []
        let later = AuthSession()
        let again = Task { await later.restore() }
        try await fail(ai, offline); try await fail(legal, offline); try await fail(me, offline)
        await again.value
        try check(!home(later), "Home opened on a consent the server had said was withdrawn")
    }

    private static func aRefusalCoversHomeOpenedFromTheDevice() async throws {
        let (session, restoring) = try await launchKept()
        let refused = Task { await session.legalConsentRefused(token: "alice") }
        try await request(legal, 2).answer(.failure(offline))
        await refused.value
        try check(!home(session) && LaunchCache.kept == nil, "the refusal was ignored")
        try await fail(ai, offline); try await fail(legal, offline); try await fail(me, offline)
        await restoring.value
        try check(!home(session) && session.waitingForConnection, "Home came back without an answer")
    }

    private static func aKeptAcceptanceIsNarrow() async throws {
        for (asks, id, lists) in [(false, "u-alice", true), (true, "u-other", true), (true, "u-alice", false)] {
            LaunchCache.hasLists = lists
            defer { LaunchCache.hasLists = true }
            let (session, restoring) = try await launchKept(asked: asks, user: id)
            try check(!home(session), "Home opened on asked=\(asks) user=\(id) lists=\(lists)")
            asked.forEach { $0.answer(.failure(offline)) }
            await restoring.value
        }
    }

    private static func onlyTheServersYesIsKept() async throws {
        for accepted in [true, false] {
            let (_, restoring) = try await launch()
            try await answer(ai, aiConsent(true))
            try await answer(legal, legalConsent(accepted))
            try await answer(me, user("u-alice"))
            await restoring.value
            try check((LaunchCache.kept?.asked == true) == accepted, "an answer of \(accepted) was kept as \(String(describing: LaunchCache.kept))")
        }
    }

    private static func aServerWithoutTermsIsNotedOnlyBesideItsUser() async throws {
        let missing = NuphosAPI.Failure.http(404, message: nil, serverCode: nil)
        let (session, restoring) = try await launch()
        try await answer(ai, aiConsent(true))
        try await fail(legal, missing)
        try await answer(me, user("u-alice"))
        await restoring.value
        try check(LaunchCache.kept?.asked == false, "the car would never open on this server")
        LaunchCache.kept = nil
        let again = Task { await session.loadLegalConsent() }
        try await request(legal, 2).answer(.failure(missing))
        await again.value
        try check(LaunchCache.kept == nil, "a 404 without the user was noted")
    }

    private static func aRefusedSessionLeavesNothing() async throws {
        let (_, restoring) = try await launchKept()
        let before = (LaunchCache.clears, ResponseCache.clears)
        try await fail(me, refused)
        await restoring.value
        try check(LaunchCache.clears > before.0 && ResponseCache.clears > before.1 && LaunchCache.kept == nil, "copies stayed after a refused session")
    }

    private static func aLaunchWithoutAnAccountLeavesNothing() async throws {
        for readable in [true, false] {
            let (_, restoring) = try await launch()
            asked.forEach { $0.answer(.failure(offline)) }
            await restoring.value
            Keychain.items = [:]
            if !readable { Keychain.loadFailure = offline }
            defer { Keychain.loadFailure = nil }
            let before = (LaunchCache.clears, ResponseCache.clears)
            await AuthSession().restore()
            try check((LaunchCache.clears > before.0) == readable && (ResponseCache.clears > before.1) == readable,
                      readable ? "copies stayed with nobody signed in" : "accounts that could not be read cost the copies")
        }
    }

    private static func anOfflineLaunchWithoutACachedUserAsksToRetry() async throws {
        let (session, restoring) = try await launch(cached: false)
        try await answer(ai, aiConsent(true))
        try await answer(legal, legalConsent(true))
        await settle()
        try check(session.state == .restoring && !session.aiConsentAccepted && !session.legalConsentLoaded, "something was told before the user")
        try await fail(me, offline)
        await restoring.value
        try check(session.state == .signedOut(error: unreachable) && session.token == nil, "ended as \(session.state)")
        try check(!session.aiConsentAccepted && !session.legalConsentLoaded, "a consent was told")
        try check(session.savedAccounts.active?.token == "alice", "the account was lost")
    }

    private static func withdrawnAIConsentKnownFirstNeverShowsHome() async throws {
        let (session, restoring) = try await launch()
        try await answer(ai, aiConsent(false))
        try await answer(legal, legalConsent(true))
        try await assertNothingToldYet(session)
        try await answer(me, user("u-alice"))
        try await until("the legal consent") { !home(session) && session.legalConsentLoaded }
        await restoring.value
        try check(!home(session) && !session.aiConsentAccepted && session.legalConsentAccepted, "Home was shown")
    }

    private static func withdrawnAIConsentThatAnswersLastNeverShowsHome() async throws {
        let (session, restoring) = try await launch()
        try await answer(legal, legalConsent(true))
        try await answer(me, user("u-alice"))
        await settle()
        try check(!session.legalConsentLoaded, "the legal consent was told before the AI one, which opens Home")
        try await answer(ai, aiConsent(false))
        await restoring.value
        try check(!home(session) && !session.aiConsentAccepted && session.legalConsentAccepted && asked.count == 3, "Home was shown")
    }

    private static func aLegalConsentFailureShowsItsScreen() async throws {
        let (session, restoring) = try await launch()
        try await answer(ai, aiConsent(true))
        try await fail(legal, NuphosAPI.Failure.http(500, message: nil, serverCode: nil))
        try await assertNothingToldYet(session)
        try await answer(me, user("u-alice"))
        await restoring.value
        try check(session.user != nil && session.legalConsentError == unreachable && !session.legalConsentLoaded, "the failure was not told")
    }

    private static func anAIConsentFailureKeepsWhatIsKnown() async throws {
        let (session, restoring) = try await launch()
        try await fail(ai, offline)
        try await answer(legal, legalConsent(true))
        try await assertNothingToldYet(session)
        try await answer(me, user("u-alice"))
        await restoring.value
        try check(home(session) && session.aiConsentError != nil && asked.count == 3, "the failure changed what was known")
    }

    private static func legalConsentNotAcceptedIsAskedFor() async throws {
        let (session, restoring) = try await launch()
        try await answer(ai, aiConsent(true))
        try await answer(legal, legalConsent(false))
        try await assertNothingToldYet(session)
        try await answer(me, user("u-alice"))
        await restoring.value
        try check(session.legalConsentLoaded && !session.legalConsentAccepted && session.legalConsentStatus != nil, "the Terms were not asked for")
    }

    private static func anOlderServerWithoutLegalConsentOpensHome() async throws {
        let (session, restoring) = try await launch()
        try await answer(ai, aiConsent(true))
        try await fail(legal, NuphosAPI.Failure.http(404, message: nil, serverCode: nil))
        try await assertNothingToldYet(session)
        try await answer(me, user("u-alice"))
        await restoring.value
        try check(home(session) && !session.legalConsentSupported && asked.count == 3, "an older server did not open Home")
    }

    private static func aConsentReadAgainOnReturnWins() async throws {
        let (session, restoring) = try await launch()
        try await answer(ai, aiConsent(true))
        try await answer(legal, legalConsent(false))
        try await assertNothingToldYet(session)
        let returning = Task { await session.loadLegalConsent() }
        try await answer(legal, legalConsent(true), nth: 2)
        await returning.value
        try check(session.legalConsentAccepted, "the newer read was not told")

        // As before, the confirmed user asks once more; the launch's own answers are older, and dropped.
        try await answer(me, user("u-alice"))
        try await answer(ai, aiConsent(true), nth: 2)
        try await until("the legal consent asked again") { count(legal) == 3 }
        try check(session.legalConsentAccepted, "the older answer was told")
        try await answer(legal, legalConsent(true), nth: 3)
        await restoring.value
        try check(home(session), "Home did not open")
    }

    private static func legalConsentAcceptedDuringTheCheckWins() async throws {
        let (session, restoring) = try await launch()
        try await answer(ai, aiConsent(true))
        try await answer(legal, legalConsent(false))
        try await assertNothingToldYet(session)
        let accepting = Task { try await session.acceptLegalConsent(termsVersion: "v1", privacyVersion: "v1") }
        try await until("the acceptance is sent") { count(legal) == 2 }
        // Saved only after the user is confirmed: the answer from before it is older all the same.
        try await answer(me, user("u-alice"))
        try await answer(legal, legalConsent(true), nth: 2)
        try await accepting.value
        try await answer(ai, aiConsent(true), nth: 2)
        try await until("the legal consent asked again") { count(legal) == 3 }
        try check(session.legalConsentAccepted, "the older answer was told")
        try await answer(legal, legalConsent(true), nth: 3)
        await restoring.value
        try check(home(session), "Home did not open")
    }

    private static func aRevocationDuringTheCheckWins() async throws {
        let (session, restoring) = try await launch()
        try await answer(ai, aiConsent(true))
        try await answer(legal, legalConsent(true))
        try await assertNothingToldYet(session)
        let revoking = Task { try await session.setAIConsent(accepted: false) }
        try await answer(save, aiConsent(false))
        try await revoking.value
        try check(!session.aiConsentAccepted && LaunchCache.user == nil, "the revocation was not told")
        try await answer(me, user("u-alice"))
        try await until("the AI consent asked again") { count(ai) == 2 }
        await settle()
        try check(!session.aiConsentAccepted, "the older answer accepted AI again")
        try await answer(ai, aiConsent(false), nth: 2)
        try await answer(legal, legalConsent(true), nth: 2)
        await restoring.value
        try check(!home(session) && !session.aiConsentAccepted && LaunchCache.user == nil, "Home was shown after the revocation")
    }

    private static func aRevocationWhileTheEarlyAnswerIsWaitedForWins() async throws {
        let (session, restoring) = try await launch()
        try await answer(legal, legalConsent(true))
        try await answer(me, user("u-alice"))
        await settle()
        let revoking = Task { try await session.setAIConsent(accepted: false) }
        try await answer(save, aiConsent(false))
        try await revoking.value
        try await answer(ai, aiConsent(true))
        try await until("the AI consent asked again") { count(ai) == 2 }
        await settle()
        try check(!session.aiConsentAccepted, "the older answer accepted AI again")
        try await answer(ai, aiConsent(false), nth: 2)
        try await answer(legal, legalConsent(true), nth: 2)
        await restoring.value
        try check(!home(session) && !session.aiConsentAccepted, "Home was shown after the revocation")
    }

    private static func aRevocationSentBeforeTheCheckWins() async throws {
        let (session, restoring) = try await launch()
        try await fail(me, offline)
        await restoring.value
        let revoking = Task { try await session.setAIConsent(accepted: false) }
        try await until("the revocation is sent") { count(save) == 1 }
        let again = Task { await session.restore() }
        try await answer(ai, aiConsent(true), nth: 2)
        try await answer(legal, legalConsent(true), nth: 2)
        try await answer(save, aiConsent(false))
        try await revoking.value
        try await answer(me, user("u-alice"), nth: 2)
        try await until("the AI consent asked again") { count(ai) == 3 }
        try check(!session.aiConsentAccepted, "the older answer accepted AI again")
        try await answer(ai, aiConsent(false), nth: 3)
        try await answer(legal, legalConsent(true), nth: 3)
        await again.value
        try check(!home(session) && !session.aiConsentAccepted, "Home was shown after the revocation")
    }

    private static func signingOutDuringTheCheckDropsItsAnswers() async throws {
        let (session, restoring) = try await launch()
        try await answer(ai, aiConsent(true))
        try await answer(legal, legalConsent(true))
        try await assertNothingToldYet(session)
        session.signOut()
        try await answer(me, user("u-alice"))
        await restoring.value
        try check(session.state == .signedOut(error: nil) && session.token == nil && LaunchCache.user == nil, "the session came back")
        try check(!session.aiConsentAccepted && !session.legalConsentLoaded && session.legalConsentStatus == nil, "a consent was told")
        try check(asked.count == 3, "something else was asked")
    }

    /// Alice is confirmed, and Bob is picked while her AI consent is still on its way.
    private static func anotherAccountNeverTakesThisOnesAnswers() async throws {
        let (session, restoring) = try await launch(accounts: ["bob", "alice"])
        answersWhenCancelled = true
        let bob = session.savedAccounts.accounts.first { $0.token == "bob" }!.id
        try await answer(legal, legalConsent(true))
        try await answer(me, user("u-alice"))
        await settle()
        let selecting = Task { await session.selectAccount(bob) }
        try await until("Bob is asked for") { asked.contains { $0.path == me && $0.token == "bob" } }
        try await answer(ai, aiConsent(true))
        await restoring.value
        await settle()
        try check(session.state == .restoring && session.token == "bob", "Alice's launch changed Bob's: \(session.state)")
        try check(!session.aiConsentAccepted && !session.legalConsentLoaded, "Bob took Alice's consents")
        try await answer(me, user("u-bob"), nth: 2)
        try await answer(ai, aiConsent(false), nth: 2)
        try await answer(legal, legalConsent(false), nth: 2)
        await selecting.value
        try check(session.user?.id == "u-bob" && !session.aiConsentAccepted && !session.legalConsentAccepted, "Bob's own answers were not used")
    }
}
