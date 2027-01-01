import Observation
import SwiftUI

/// What this server offers for voice, fetched once per sign-in and shared by every voice view.
/// Nothing is asked until the person accepted AI sharing on this account.
@MainActor @Observable
final class VoiceOffer {
    static let shared = VoiceOffer()
    private var capabilities: VoiceCapabilities?
    private var standard: Bool?
    /// Whether this iPhone recognizes its language offline, checked once per offer.
    private var deviceReady = false
    /// The person's saved keys, read only when the server takes keys.
    private var keys: [VoiceKey] = []
    /// The keys could not be read with this offer: never shown as "no key", read again on the next refresh.
    private var keysFailed = false
    private var session: String?
    /// The account of the sign-in the offer was read for, so dictation follows that person's pick only.
    private var account: (token: String, userID: String)?
    /// Bumped on every sign-in change, so a reply asked for an earlier one, even with the same token, is dropped.
    private var generation = 0
    private var loaded = false
    private var loadedAt = Date.distantPast
    private var loading: Task<Void, Never>?

    /// One request per sign-in at a time. A reply counts only while its sign-in is still the current one,
    /// and only a definite answer is kept, so a network error is retried on the next refresh.
    func refresh(token: String?, consent: Bool, force: Bool = false) async {
        guard let token, consent else { clear(); return }
        if session != token { clear(); session = token }
        if !force, loaded, Date().timeIntervalSince(loadedAt) < 300 { return }
        if !force, let loading { await loading.value; return }
        let task = Task { [generation] in await load(token, generation: generation) }
        loading = task
        await task.value
        if loading == task { loading = nil }
    }

    /// Keys saved on this sign-in, read with the session alone so they can be removed even where voice
    /// is off or AI sharing was withdrawn. A server without voice answers with an error, read as none.
    private var saved: [VoiceKey] = []
    private var savedOffline = false
    private var savedSession: String?

    /// A server that refuses, like one without voice, has no keys to show; a server error or a read that
    /// never reached it keeps the last list of this sign-in and offers a retry.
    func refreshSaved(token: String?) async {
        guard let token else { saved = []; savedOffline = false; savedSession = nil; return }
        if savedSession != token { saved = []; savedOffline = false }
        savedSession = token
        var fresh: [VoiceKey]?
        var refusedStatus: Int?
        do { fresh = try await VoiceAPI.keys(token: token) } catch let refused as VoiceAPI.Refused { refusedStatus = refused.status } catch {}
        guard savedSession == token else { return }
        (saved, savedOffline) = VoiceKey.afterRead(previous: saved, read: fresh, refusedStatus: refusedStatus)
    }

    func savedKeys(for token: String?) -> [VoiceKey] {
        guard let token, savedSession == token else { return [] }
        return saved
    }

    func savedKeysOffline(for token: String?) -> Bool {
        guard let token, savedSession == token else { return false }
        return savedOffline
    }

    /// The offer for this sign-in only; another account's offer is never shown while this one loads.
    func capabilities(for token: String?, consent: Bool) -> VoiceCapabilities? {
        guard let token, consent, session == token else { return nil }
        return capabilities
    }

    /// The provider that turns this sign-in's dictation into text, or nil for the server's own dictation.
    /// Waits for a read already on its way, so a take right after opening the app uses the saved key.
    /// A provider the person picked that cannot be used now is refused, never swapped.
    /// One that never arrived is asked for again: without it, a server with no dictation would be sent the recording.
    func dictationProvider(for token: String, consent: Bool) async throws -> String? {
        if session == token, let loading { await loading.value }
        if consent, account?.token == token, session != token || !loaded { await refresh(token: token, consent: consent) }
        let confirmed = account?.token == token
        let chosen = confirmed ? VoiceToText.chosen(for: VoiceToText.account(account?.userID, token: token)) : nil
        let read = session == token && loaded
        switch VoiceToTextChoice.route(confirmed: confirmed, read: read, chosen: chosen,
                                       offered: read ? capabilities : nil, keys: read ? keys : [],
                                       onlyDevice: onlyDevice(for: token)) {
        case .server: return nil
        case .provider(let provider): return provider
        case .device: return VoiceToTextChoice.device
        case .unconfirmed:
            throw Whisper.Failure(errorDescription: String(localized: "Could not reach the voice provider. Try again."), canRetry: true)
        case .lost:
            throw Whisper.Failure(errorDescription: String(localized: "The voice key you chose is not working. Change it in Settings > Voice."))
        }
    }

    /// This sign-in's server takes no recording at all, so dictation happens on this iPhone.
    func onlyDevice(for token: String?) -> Bool {
        token != nil && session == token && VoiceToTextChoice.onlyDevice(read: loaded, offered: capabilities, standard: standard)
    }

    /// Nobody can turn a recording into text here: no microphone is offered.
    func cannotDictate(for token: String?) -> Bool { onlyDevice(for: token) && !deviceReady }

    /// When this sign-in's offer was last read from the server, nil when it never was.
    func readAt(for token: String?) -> Date? {
        guard let token, session == token, loaded else { return nil }
        return loadedAt
    }

    /// This sign-in's saved keys for a live call or dictation: loading until the offer and its keys are read.
    func keysRead(for token: String?, consent: Bool) -> VoiceKeysRead {
        guard capabilities(for: token, consent: consent) != nil, loaded else { return .loading }
        return keysFailed ? .failed : .read(keys)
    }

    /// Why a chat without a team cannot dictate now with this sign-in, nil when it can.
    func personalDictationHold(for token: String?, consent: Bool) -> PersonalDictationHold? {
        if onlyDevice(for: token), account?.token == token { return nil }
        let offer = capabilities(for: token, consent: consent)
        let confirmed = token != nil && account?.token == token
        let chosen = confirmed ? VoiceToText.chosen(for: VoiceToText.account(account?.userID, token: token)) : nil
        return VoiceToTextChoice.personalHold(offered: offer, confirmed: confirmed, chosen: chosen, keys: keysRead(for: token, consent: consent))
    }

    /// Whether this sign-in's server turns dictation into text with the person's own key.
    func offersDictation(for token: String) -> Bool {
        session == token && capabilities?.stt.isEmpty == false
    }

    func signedIn(_ userID: String?, token: String?) {
        if let userID, let token, !userID.isEmpty { account = (token, userID) } else { account = nil }
    }

    /// What this sign-in's server offers for transcription; reading it needs no AI sharing notice.
    private var transcriptionOffer = TranscriptionOfferSlot()

    func refreshTranscription(token: String?) async {
        let asked = transcriptionOffer.ask(token)
        guard let token else { return }
        let offer = await TranscriptionAPI.capabilities(token: token)
        let saved = offer?.personalKey == true ? nil : (try? await TranscriptionAPI.key(token: token))
        transcriptionOffer.answer(offer, saved: saved, token: token, generation: asked)
    }

    func transcription(for token: String?) -> TranscriptionCapabilities? {
        transcriptionOffer.offer(for: token)
    }

    func transcriptionKeyToRemove(for token: String?) -> VoiceKey? {
        transcriptionOffer.keyToRemove(for: token)
    }

    /// The saved keys of this sign-in only.
    func keys(for token: String?, consent: Bool) -> [VoiceKey] {
        capabilities(for: token, consent: consent) == nil ? [] : keys
    }

    private func load(_ token: String, generation asked: Int) async {
        let offered: VoiceCapabilities?, says: Bool?
        do { (offered, says) = try await VoiceAPI.capabilities(token: token) } catch { return }
        guard session == token, generation == asked else { return }
        var saved = VoiceKeysRead.read([])
        if offered?.keys.isEmpty == false {
            do { saved = try await .read(VoiceAPI.keys(token: token)) } catch let refused as VoiceAPI.Refused {
                saved = .after(read: nil, refusedStatus: refused.status)
            } catch { saved = .failed }
        }
        let ready = await OnDeviceSpeech.checkAvailable()
        guard session == token, generation == asked else { return }
        capabilities = offered
        standard = says
        deviceReady = ready
        keys = saved.keys ?? []
        keysFailed = saved.keys == nil
        loaded = true
        loadedAt = Date()
    }

    private func clear() {
        generation += 1
        capabilities = nil
        standard = nil
        keys = []
        keysFailed = false
        session = nil
        loaded = false
        loading = nil
    }
}

private struct VoiceOfferLoader: ViewModifier {
    @Environment(AuthSession.self) private var session

    func body(content: Content) -> some View {
        content
        #if os(iOS) && !NUPHOS_SHARE_EXTENSION
            .onChange(of: session.token) { _, token in LiveCallDiagnostics.sessionChanged(to: token) }
        #endif
            .task(id: "\(session.token ?? "")|\(session.aiConsentAccepted)|\(session.user?.id ?? "")") {
                VoiceOffer.shared.signedIn(session.user?.id, token: session.token)
                await VoiceOffer.shared.refresh(token: session.token, consent: session.aiConsentAccepted)
                let offer = VoiceOffer.shared.capabilities(for: session.token, consent: session.aiConsentAccepted)
                if offer?.keys.isEmpty != false { await VoiceOffer.shared.refreshSaved(token: session.token) }
                await VoiceOffer.shared.refreshTranscription(token: session.token)
            }
    }
}

extension View {
    /// Keeps the voice offer current for this view's sign-in; put it on a view that always exists.
    func mexericaVoiceOffer() -> some View { modifier(VoiceOfferLoader()) }
}
