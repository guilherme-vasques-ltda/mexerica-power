#if os(iOS) && canImport(CarPlay) && !NUPHOS_SHARE_EXTENSION
import Foundation
import Observation

/// One call from the car: the same live call the phone places, owned by the car's scene instead of a
/// screen, so it goes on while the iPhone is locked and ends when the car's voice screen closes.
@MainActor
final class CarPlayCall {
    private let account: CarPlayAccount
    private let row: CarPlayRow
    /// The state to show, and why the call is over when it failed.
    private let changed: (CarPlayVoiceState, CarPlayFailure?) -> Void
    private var live: LiveCall?
    private var opening: Task<Void, Never>?
    private var over = false

    init(account: CarPlayAccount, row: CarPlayRow, changed: @escaping (CarPlayVoiceState, CarPlayFailure?) -> Void) {
        self.account = account
        self.row = row
        self.changed = changed
    }

    func start() {
        guard opening == nil, !over else { return }
        opening = Task { await open() }
    }

    /// The person closed the voice screen, or the car went away: nothing more is shown.
    func end() {
        over = true
        opening?.cancel()
        live?.hangUp()
        live = nil
    }

    private func open() async {
        let token = account.token
        await VoiceOffer.shared.refresh(token: token, consent: true)
        guard !Task.isCancelled else { return }
        let offer = VoiceOffer.shared.capabilities(for: token, consent: true)
        let keys = VoiceOffer.shared.keysRead(for: token, consent: true)
        switch LiveCallModel.blocker(offer: offer, keys: keys) {
        case .insecure, .off: return finish(.unavailable)
        case .keysLoading, .keysFailed: return finish(.offline)
        case .key: return finish(.notSetUp)
        case nil: break
        }
        let providers = LiveCallModel.providers(offer: offer, keys: keys.keys ?? [])
        guard let provider = LiveCallChoice.provider(for: account.userID, offered: providers) else { return finish(.notSetUp) }

        let teamId: String, sessionId: String
        switch row.target {
        case .bot(let team, let botId):
            teamId = team
            sessionId = botId
        case .berga(let team):
            // A server that does not offer a call with the Berga is never asked for one.
            guard offer?.relay?.berga == VoiceRelayOffer.bergaVersion else { return finish(.noComputer) }
            do {
                sessionId = try await MexericaBergaAPI(token: token, teamId: team).openChat(locale: Locale.current.identifier(.bcp47))
                teamId = team
            } catch BergaSourceError.needsComputer {
                return finish(.noComputer)
            } catch BergaSourceError.unavailable {
                return finish(.unavailable)
            } catch {
                return finish(.offline)
            }
        }
        guard !Task.isCancelled else { return }
        let chat = ChatSession(token: token, teamId: teamId, sessionId: sessionId, title: row.title)
        chat.userId = account.userID
        Task { await chat.load() }
        let silence = LiveCallModel.silence(saved: LiveCallChoice.silence(for: account.userID), offer: offer?.relay)
        let call = LiveCall(chat: chat, token: token, provider: provider, userID: account.userID, silenceSeconds: silence,
                            readsBot: LiveCallModel.readsGeminiBot(provider: provider, offer: offer?.relay))
        live = call
        call.start()
        watch(call)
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
            call.hangUp()
            return finish(.consent)
        }
        switch call.shown {
        case .connecting: changed(.connecting, nil)
        case .listening: changed(.listening, nil)
        case .speaking: changed(.speaking, nil)
        case .botWorking, .approvalWaiting: changed(.working, nil)
        case .ended: return finish(CarPlayFailure(code: call.endCode))
        }
        watch(call)
    }

    private func finish(_ failure: CarPlayFailure?) {
        guard !over else { return }
        over = true
        live = nil
        changed(.ended, failure)
    }
}
#endif
