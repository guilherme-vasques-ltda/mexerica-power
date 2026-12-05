import Observation
import SwiftUI

/// What this server offers for voice, fetched once per sign-in and shared by every voice view.
/// Nothing is asked until the person accepted AI sharing on this account.
@MainActor @Observable
final class VoiceOffer {
    static let shared = VoiceOffer()
    private(set) var capabilities: VoiceCapabilities?
    /// The person's saved keys, read only when the server takes keys.
    private(set) var keys: [VoiceKey] = []
    private var session: String?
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
        let task = Task { await load(token) }
        loading = task
        await task.value
        if loading == task { loading = nil }
    }

    private func load(_ token: String) async {
        let offered: VoiceCapabilities?
        do { offered = try await VoiceAPI.capabilities(token: token) } catch { return }
        guard session == token else { return }
        let saved = offered?.keys.isEmpty == false ? (try? await VoiceAPI.keys(token: token)) ?? [] : []
        guard session == token else { return }
        capabilities = offered
        keys = saved
        loaded = true
        loadedAt = Date()
    }

    private func clear() {
        capabilities = nil
        keys = []
        session = nil
        loaded = false
        loading = nil
    }
}

private struct VoiceOfferLoader: ViewModifier {
    @Environment(AuthSession.self) private var session

    func body(content: Content) -> some View {
        content.task(id: "\(session.token ?? "")|\(session.aiConsentAccepted)") {
            await VoiceOffer.shared.refresh(token: session.token, consent: session.aiConsentAccepted)
        }
    }
}

extension View {
    /// Keeps the voice offer current for this view's sign-in; put it on a view that always exists.
    func mexericaVoiceOffer() -> some View { modifier(VoiceOfferLoader()) }
}
