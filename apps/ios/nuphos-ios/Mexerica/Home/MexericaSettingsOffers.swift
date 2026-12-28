import SwiftUI

/// Asks the server what Settings may list. It sits on the page, which always exists: the rows it feeds are
/// empty until the answer, so they cannot ask by themselves.
private struct SettingsOffersLoader: ViewModifier {
    @Environment(AuthSession.self) private var session
    @Binding var outsideCheckReads: Int?
    @Binding var pages: StorageCapabilities
    let teamId: String?

    func body(content: Content) -> some View {
        content
            .task(id: "\(session.token ?? "")|\(session.aiConsentAccepted)") {
                outsideCheckReads = nil
                guard let token = session.token, session.aiConsentAccepted else { return }
                let offered = try? await OutsideCheckAPI.readsPerDay(token: token)
                if !Task.isCancelled { outsideCheckReads = offered }
            }
            .task(id: session.token) {
                pages = .none
                guard let token = session.token else { return }
                let offered = await BotStorageAPI.capabilities(token: token, base: NuphosAPI.baseURL(for: token), consentVersion: session.aiConsentAccepted ? AccountAPI.aiConsentVersion : nil)
                if !Task.isCancelled { pages = offered }
            }
            .task(id: session.token) { await MexericaReactions.shared.refresh(token: session.token, teamId: teamId ?? "") }
    }
}

extension View {
    func mexericaSettingsOffers(outsideCheckReads: Binding<Int?>, pages: Binding<StorageCapabilities>, teamId: String?) -> some View {
        modifier(SettingsOffersLoader(outsideCheckReads: outsideCheckReads, pages: pages, teamId: teamId))
    }
}
