import AuthenticationServices
import Foundation

/// The Mexerica Plugins sign-in sheet (MEP-159): the provider's page in the system's web sheet, over
/// the app. A key is typed on that hosted page too, never in the app. The server's return page ends
/// it with `mexerica://composio-connection?state=…`; the card checks that state is its own.
@MainActor
final class MexericaChatConnectLogin {
    enum Outcome: Equatable {
        case returned(URL)
        case cancelled
        case failed
    }

    private let presentationContext = WebAuthPresentationContext()
    /// `ASWebAuthenticationSession` must outlive `open(_:)`.
    private var session: ASWebAuthenticationSession?

    func open(_ url: URL) async -> Outcome {
        guard MexericaChatConnect.isConnectLink(url) else { return .failed }
        return await withCheckedContinuation { continuation in
            let session = ASWebAuthenticationSession(url: url, callback: .customScheme("mexerica")) { callback, error in
                if let callback {
                    continuation.resume(returning: .returned(callback))
                } else {
                    let cancelled = (error as? ASWebAuthenticationSessionError)?.code == .canceledLogin
                    continuation.resume(returning: cancelled ? .cancelled : .failed)
                }
            }
            session.presentationContextProvider = presentationContext
            session.prefersEphemeralWebBrowserSession = false
            self.session = session
            if !session.start() {
                self.session = nil
                continuation.resume(returning: .failed)
            }
        }
    }
}
