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
    private var loadedFor: String?
    private var loadedAt = Date.distantPast

    func refresh(token: String?, consent: Bool, force: Bool = false) async {
        guard let token, consent else { capabilities = nil; keys = []; loadedFor = nil; return }
        if !force, loadedFor == token, Date().timeIntervalSince(loadedAt) < 300 { return }
        let offered = try? await VoiceAPI.capabilities(token: token)
        let saved = offered?.keys.isEmpty == false ? (try? await VoiceAPI.keys(token: token)) ?? [] : []
        loadedFor = token
        loadedAt = Date()
        capabilities = offered
        keys = saved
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
