#if os(iOS) && canImport(CarPlay) && !NUPHOS_SHARE_EXTENSION
import Foundation
import Observation

/// One call from the car: the same live call the phone places, owned by the car's scene instead of a
/// screen, so it goes on while the iPhone is locked and ends when the car's voice screen closes.
@MainActor
final class CarPlayCall {
    enum Exit { case hangUp, disconnected, screenUnavailable }

    private let account: CarPlayAccount
    private let row: CarPlayRow
    private let attempt: LiveCallAttempt
    /// The state to show, and why the call is over when it failed.
    private let changed: (CarPlayVoiceState, CarPlayFailure?) -> Void
    private var live: LiveCall?
    private var opening: Task<Void, Never>?
    private var over = false

    init(account: CarPlayAccount, row: CarPlayRow, attempt: LiveCallAttempt,
         changed: @escaping (CarPlayVoiceState, CarPlayFailure?) -> Void) {
        self.account = account
        self.row = row
        self.attempt = attempt
        self.changed = changed
    }

    func start() {
        guard opening == nil, !over else { return }
        opening = Task { await open() }
    }

    /// The person closed the voice screen, or the car went away: nothing more is shown.
    func end(_ exit: Exit = .hangUp) {
        guard !over else { return }
        switch exit {
        case .hangUp: attempt.finish(.local, at: .local)
        case .disconnected: attempt.finish(.disconnected, at: .local)
        case .screenUnavailable: attempt.finish(.failed(.screenUnavailable))
        }
        over = true
        opening?.cancel()
        live?.hangUp()
        live = nil
    }

    /// The sign-in this call was opened with is still the active one on the iPhone, read again now.
    private var holds: Bool { CarPlayGate.holds(account.signIn, active: CarPlayAccount.current()?.signIn) }

    private func open() async {
        let token = account.token
        let asked = Date()
        var toBerga = false
        if case .berga = row.target { toBerga = true }
        // Berga is called on an offer read for this call, never on one kept from before.
        await VoiceOffer.shared.refresh(token: token, consent: true, force: toBerga)
        guard !Task.isCancelled else { return }
        guard holds else { return finish(.signedOut, reason: .signedOut) }
        let offer = VoiceOffer.shared.capabilities(for: token, consent: true)
        let keys = VoiceOffer.shared.keysRead(for: token, consent: true)
        switch LiveCallModel.blocker(offer: offer, keys: keys) {
        case .insecure, .off: return finish(.unavailable, reason: .unavailable)
        case .keysLoading, .keysFailed: return finish(.offline, reason: .transport)
        case .key: return finish(.notSetUp, reason: .notSetUp)
        case nil: break
        }
        let providers = LiveCallModel.providers(offer: offer, keys: keys.keys ?? [])
        guard let provider = LiveCallChoice.provider(for: account.userID, offered: providers)
        else { return finish(.notSetUp, reason: .notSetUp) }

        let teamId: String, sessionId: String
        switch row.target {
        case .bot(let team, let botId):
            teamId = team
            sessionId = botId
        case .berga(let team):
            // A server that does not offer a call with the Berga is never asked for one.
            guard CarPlayGate.bergaOffered(offer?.relay?.berga, readAt: VoiceOffer.shared.readAt(for: token), asked: asked)
            else { return finish(.noComputer, reason: .noComputer) }
            do {
                sessionId = try await MexericaBergaAPI(token: token, teamId: team).openChat(locale: Locale.current.identifier(.bcp47))
                teamId = team
            } catch BergaSourceError.needsComputer {
                return finish(.noComputer, reason: .noComputer)
            } catch BergaSourceError.unavailable {
                return finish(.unavailable, reason: .unavailable)
            } catch NuphosAPI.Failure.unauthorized {
                return finish(.signedOut, reason: .signedOut)
            } catch {
                return finish(.offline, reason: .transport)
            }
        }
        guard !Task.isCancelled else { return }
        guard holds else { return finish(.signedOut, reason: .signedOut) }
        let chat = ChatSession(token: token, teamId: teamId, sessionId: sessionId, title: row.title)
        chat.userId = account.userID
        Task { await chat.load() }
        let silence = LiveCallModel.silence(saved: LiveCallChoice.silence(for: account.userID), offer: offer?.relay)
        let call = LiveCall(chat: chat, token: token, provider: provider, userID: account.userID, silenceSeconds: silence,
                            readsBot: LiveCallModel.readsGeminiBot(provider: provider, offer: offer?.relay), carPlayAttempt: attempt)
        live = call
        call.start()
        watch(call)
        guardSignIn(call)
    }

    /// The iPhone changed account, signed out or took AI sharing back: the call ends at once. Read
    /// from what the iPhone keeps, every two seconds, only while the call is open.
    private func guardSignIn(_ call: LiveCall) {
        Task { [weak self] in
            while self?.signedIn(call) == true { try? await Task.sleep(for: .seconds(2)) }
        }
    }

    /// false once this call is over, which it is from here when its sign-in is no longer the active one.
    private func signedIn(_ call: LiveCall) -> Bool {
        guard live === call, !over else { return false }
        guard holds else {
            attempt.finish(.failed(.signedOut), at: .local)
            call.hangUp()
            finish(.signedOut)
            return false
        }
        return true
    }

    private func watch(_ call: LiveCall) {
        withObservationTracking {
            _ = (call.shown, call.needsTerms, call.asksBot)
        } onChange: { [weak self] in
            Task { @MainActor in self?.read(call) }
        }
    }

    private func read(_ call: LiveCall) {
        guard live === call, !over else { return }
        // An agreement is read and accepted on the iPhone, never asked for on the car's screen.
        if call.needsTerms || call.asksBot {
            attempt.finish(.failed(.consent))
            call.hangUp()
            return finish(.consent)
        }
        switch call.shown {
        case .connecting: changed(.connecting, nil)
        case .listening: changed(.listening, nil)
        case .speaking: changed(.speaking, nil)
        case .botWorking, .approvalWaiting: changed(.working, nil)
        case .ended: return finish(CarPlayFailure(code: call.endCode, status: call.endStatus))
        }
        watch(call)
    }

    private func finish(_ failure: CarPlayFailure?, reason: LiveCallAttempt.Failure? = nil) {
        guard !over else { return }
        if let reason { attempt.finish(.failed(reason)) }
        over = true
        live = nil
        changed(.ended, failure)
    }
}
#endif
