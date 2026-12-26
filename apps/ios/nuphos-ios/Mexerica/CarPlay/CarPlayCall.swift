#if os(iOS) && canImport(CarPlay) && !NUPHOS_SHARE_EXTENSION
import Foundation
import Observation

/// What the voice screen is at: an ordinary call, or one that reads what waits.
enum CarPlayScreen: Equatable {
    case voice(CarPlayVoiceState)
    case ask(CarPlayAsk.Shown)
    case over

    /// The id of the state in the screen's template.
    var id: String {
        switch self {
        case .voice(let state): state.rawValue
        case .ask(let shown): shown.rawValue
        case .over: CarPlayVoiceState.ended.rawValue
        }
    }
}

/// One call from the car: the same live call the phone places, owned by the car's scene instead of a
/// screen, so it goes on while the iPhone is locked and while the car shows the tabs, until the person hangs up.
@MainActor
final class CarPlayCall {
    enum Exit { case hangUp, disconnected, screenUnavailable }

    private let account: CarPlayAccount
    private let row: CarPlayRow
    private let attempt: LiveCallAttempt
    /// The state to show, and why the call is over when it failed.
    private let changed: (CarPlayScreen, CarPlayFailure?) -> Void
    /// Set while the call reads what waits.
    private var ask: CarPlayAsk?
    /// What is read was opened inside this call, which goes on after it.
    private var joined = false
    /// The voice screen is not shown, so the microphone waits.
    private var held = false
    /// Something else waits on the person now, told while an ordinary call goes on.
    var waitingChanged: (() -> Void)?
    private var live: LiveCall?
    /// What the call needs from the server, asked while the voice screen opens.
    private var finding: Task<Result<Found, Stop>, Never>?
    private var opening: Task<Void, Never>?
    private var over = false

    private struct Found {
        let teamId: String, sessionId: String, provider: String
        let silence: Int?
        let readsBot: Bool
    }

    /// Why there is no call, held until the voice screen is there to close.
    private struct Stop: Error {
        let failure: CarPlayFailure
        let reason: LiveCallAttempt.Failure
    }

    init(account: CarPlayAccount, row: CarPlayRow, attempt: LiveCallAttempt,
         changed: @escaping (CarPlayScreen, CarPlayFailure?) -> Void) {
        if case .waiting(_, _, let kind) = row.target { ask = CarPlayAsk(kind: kind) }
        self.account = account
        self.row = row
        self.attempt = attempt
        self.changed = changed
    }

    /// Asks the server for what the call needs. Opens no microphone and shows nothing.
    func prepare() {
        guard finding == nil, !over else { return }
        finding = Task {
            do throws(Stop) { return .success(try await find()) } catch { return .failure(error) }
        }
    }

    var started: Bool { opening != nil }

    /// The voice screen is shown: the call may open.
    func start() {
        guard opening == nil, !over else { return }
        prepare()
        opening = Task { await open() }
    }

    /// A button of the voice screen while a request is read: a yes or a no, sent to the server.
    func press(_ button: CarPlayAsk.Button) {
        guard !over, let answer = ask?.answer(button) else { return }
        live?.answer(card: answer.card, allow: answer.allow)
    }

    /// Whether a row of what waits may be read inside this call now.
    var opensOthers: Bool { !over && ask == nil && live?.opensOthers == true && live?.state.phase == .live }

    /// Reads what waits in another conversation, inside this call.
    func open(_ row: CarPlayRow) -> Bool {
        guard opensOthers, let live, case .waiting(_, let session, let kind) = row.target else { return false }
        ask = CarPlayAsk(kind: kind)
        joined = true
        live.readWaiting(in: session)
        followAsk(live)
        return true
    }

    /// Leaves the request read inside this call as it stands, and goes on with the call.
    func leave() {
        guard joined, let live else { return }
        joined = false
        ask = nil
        live.readWaiting(in: nil)
        show(live)
    }

    /// Apple lets the microphone work only with the voice screen shown.
    func hold(_ on: Bool) {
        held = on
        live?.hold(on)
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
        finding?.cancel()
        opening?.cancel()
        live?.hangUp()
        live = nil
    }

    /// The sign-in this call was opened with is still the active one on the iPhone, read again now.
    private var holds: Bool { CarPlayGate.holds(account.signIn, active: CarPlayAccount.current()?.signIn) }

    private func find() async throws(Stop) -> Found {
        let token = account.token
        let asked = Date()
        var toBerga = false
        if case .berga = row.target { toBerga = true }
        // Berga is called on an offer read for this call, never on one kept from before.
        await VoiceOffer.shared.refresh(token: token, consent: true, force: toBerga)
        guard holds else { throw Stop(failure: .signedOut, reason: .signedOut) }
        let offer = VoiceOffer.shared.capabilities(for: token, consent: true)
        let keys = VoiceOffer.shared.keysRead(for: token, consent: true)
        switch LiveCallModel.blocker(offer: offer, keys: keys) {
        case .insecure, .off: throw Stop(failure: .unavailable, reason: .unavailable)
        case .keysLoading, .keysFailed: throw Stop(failure: .offline, reason: .transport)
        case .key: throw Stop(failure: .notSetUp, reason: .notSetUp)
        case nil: break
        }
        let providers = LiveCallModel.providers(offer: offer, keys: keys.keys ?? [])
        guard let provider = LiveCallChoice.provider(for: account.userID, offered: providers)
        else { throw Stop(failure: .notSetUp, reason: .notSetUp) }

        let teamId: String, sessionId: String
        switch row.target {
        case .bot(let team, let botId):
            teamId = team
            sessionId = botId
        case .waiting(let team, let session, _):
            teamId = team
            sessionId = session
        case .berga(let team):
            // A server that does not offer a call with the Berga is never asked for one.
            guard CarPlayGate.bergaOffered(offer?.relay?.berga, readAt: VoiceOffer.shared.readAt(for: token), asked: asked)
            else { throw Stop(failure: .noComputer, reason: .noComputer) }
            do {
                sessionId = try await MexericaBergaAPI(token: token, teamId: team).openChat(locale: Locale.current.identifier(.bcp47))
                teamId = team
            } catch BergaSourceError.needsComputer {
                throw Stop(failure: .noComputer, reason: .noComputer)
            } catch BergaSourceError.unavailable {
                throw Stop(failure: .unavailable, reason: .unavailable)
            } catch NuphosAPI.Failure.unauthorized {
                throw Stop(failure: .signedOut, reason: .signedOut)
            } catch {
                throw Stop(failure: .offline, reason: .transport)
            }
        }
        return Found(teamId: teamId, sessionId: sessionId, provider: provider,
                     silence: LiveCallModel.silence(saved: LiveCallChoice.silence(for: account.userID), offer: offer?.relay),
                     readsBot: LiveCallModel.readsGeminiBot(provider: provider, offer: offer?.relay))
    }

    private func open() async {
        guard let answer = await finding?.value, !Task.isCancelled else { return }
        let found: Found
        switch answer {
        case .failure(let stop): return finish(stop.failure, reason: stop.reason)
        case .success(let place): found = place
        }
        // Read again: the iPhone may have changed account since the row was tapped.
        guard holds else { return finish(.signedOut, reason: .signedOut) }
        let chat = ChatSession(token: account.token, teamId: found.teamId, sessionId: found.sessionId, title: row.title)
        chat.userId = account.userID
        Task { await chat.load() }
        let call = place(chat, provider: found.provider, silence: found.silence, readsBot: found.readsBot)
        live = call
        call.onCard = { [weak self, weak call] in self?.heard($0, from: call) }
        if held { call.hold(true) }
        call.start()
        watch(call)
        guardSignIn(call)
        if ask != nil { followAsk(call) }
    }

    /// The live call of any row of the car, which tells the server that it is in the car.
    func place(_ chat: ChatSession, provider: String, silence: Int?, readsBot: Bool) -> LiveCall {
        LiveCall(chat: chat, token: account.token, provider: provider, userID: account.userID, silenceSeconds: silence,
                 readsBot: readsBot, carPlayAttempt: attempt, readsWaiting: ask != nil)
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

    /// What the server says of the card it reads.
    private func heard(_ message: LiveCallServerMessage, from call: LiveCall?) {
        guard let call, live === call, !over else { return }
        guard ask != nil else {
            if case .card = message { waitingChanged?() }
            return
        }
        switch message {
        case .card(let id, _): ask?.reads(id)
        case .cardState(let id, let state): ask?.became(state, of: id, at: .now)
        default: return
        }
        showAsk(call)
    }

    /// Closes the call by itself once what waited is answered and the voice is done, or nothing waits.
    private func followAsk(_ call: LiveCall) {
        Task { [weak self, weak call] in
            while let self, let call, self.live === call, !self.over, self.ask != nil {
                if call.shown != .connecting { self.ask?.live(at: .now) }
                self.ask?.tick(speaking: call.shown == .speaking, at: .now)
                self.showAsk(call)
                try? await Task.sleep(for: .milliseconds(500))
            }
        }
    }

    private func showAsk(_ call: LiveCall) {
        guard let ask, live === call, !over else { return }
        guard let end = ask.end else { return changed(.ask(ask.shown), nil) }
        if joined { return leave() }
        attempt.finish(.local, at: .local)
        call.hangUp()
        finish(end == .nothingWaits ? .nothingWaits : nil)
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
        // What the card is at moves that screen, not who is talking.
        if ask != nil, call.shown != .ended { return watch(call) }
        if call.shown == .ended { return finish(CarPlayFailure(code: call.endCode, status: call.endStatus)) }
        show(call)
        watch(call)
    }

    /// Who is talking in an ordinary call.
    private func show(_ call: LiveCall) {
        switch call.shown {
        case .connecting: changed(.voice(.connecting), nil)
        case .listening: changed(.voice(.listening), nil)
        case .speaking: changed(.voice(.speaking), nil)
        case .botWorking, .approvalWaiting: changed(.voice(.working), nil)
        case .ended: break
        }
    }

    private func finish(_ failure: CarPlayFailure?, reason: LiveCallAttempt.Failure? = nil) {
        guard !over else { return }
        if let reason { attempt.finish(.failed(reason)) }
        over = true
        live = nil
        changed(.over, failure)
    }
}
#endif
