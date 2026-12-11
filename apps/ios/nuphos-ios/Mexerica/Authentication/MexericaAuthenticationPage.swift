import Observation
import SwiftUI

/// Account → Authentication: every way to sign in, then two-factor authentication as a block of the
/// same page. Matches Desktop's `AuthenticationSection`.
struct MexericaAuthenticationPage: View {
    @Environment(AuthSession.self) private var session
    /// Signs out so the person can sign back in; the next sign-in reopens this page.
    let onSignOut: () -> Void
    @State private var model = MexericaSignInMethodsModel()

    var body: some View {
        TwoFactorView(leading: AnyView(MexericaSignInMethodsSection(model: model, email: session.user?.email ?? "", onSignOut: onSignOut)),
                      title: "Authentication", onSignOut: onSignOut)
            .task { await model.refresh(token: session.token) }
            .confirmationDialog(model.removing.map { String(localized: "Remove \($0.name) sign-in?") } ?? "", isPresented: Binding(
                get: { model.removing != nil }, set: { if !$0 { model.removing = nil } }
            ), titleVisibility: .visible, presenting: model.removing) { method in
                Button("Remove", role: .destructive) { Task { await model.remove(method, token: session.token) } }
                Button("Cancel", role: .cancel) {}
            } message: { method in
                Text("You can still sign in with the email code, and connect \(method.name) again whenever you want.")
            }
    }
}

@MainActor @Observable
final class MexericaSignInMethodsModel {
    /// nil while loading, or on a server without account links: nothing is shown then.
    private(set) var links: MexericaSignInMethods.Links?
    private(set) var busy = false
    private(set) var signInAgain = false
    private(set) var error: LocalizedStringKey?
    var removing: MexericaSignInMethods.Method?
    @ObservationIgnored private let browser = ConnectorOAuth()

    func refresh(token: String?) async {
        guard let token else { return }
        do {
            links = try await MexericaSignInMethodsAPI(token: token).links()
        } catch {
            // A cancelled request throws URLError(.cancelled), not CancellationError.
            guard !Task.isCancelled else { return }
            links = nil
        }
    }

    func connect(_ method: MexericaSignInMethods.Method, token: String?) async {
        await run(token, failed: "Could not connect sign-in method") {
            try await MexericaSignInMethodsAPI(token: $0).connect(method.provider, browser: self.browser)
        }
    }

    func remove(_ method: MexericaSignInMethods.Method, token: String?) async {
        await run(token, failed: "Could not remove sign-in method") {
            try await MexericaSignInMethodsAPI(token: $0).remove(method.provider)
        }
    }

    private func run(_ token: String?, failed: LocalizedStringKey, _ work: (String) async throws -> Void) async {
        guard let token, !busy else { return }
        busy = true
        error = nil
        do {
            try await work(token)
        } catch {
            switch MexericaSignInMethods.failure(error) {
            case .signInAgain: signInAgain = true
            case .cancelled: break
            case .failed: self.error = failed
            }
        }
        busy = false
        await refresh(token: token)
    }
}

private struct MexericaSignInMethodsSection: View {
    @Environment(AuthSession.self) private var session
    let model: MexericaSignInMethodsModel
    let email: String
    let onSignOut: () -> Void

    var body: some View {
        if let links = model.links {
            Section {
                if model.signInAgain {
                    VStack(alignment: .leading, spacing: 4) {
                        Text("Sign out and sign in again to change sign-in methods.").foregroundStyle(Theme.heading)
                        Text("For your security, this needs a sign-in from the last 10 minutes.")
                            .font(.footnote).foregroundStyle(Theme.muted)
                    }
                    .padding(.vertical, 4)
                    Button("Sign out and sign in again", action: onSignOut)
                }
                row(name: Text("Email code"), detail: Text("Always available. A code is sent to \(email).")) { EmptyView() }
                ForEach(links.providers) { method in
                    row(name: Text(verbatim: method.name),
                        detail: Text(method.linked ? LocalizedStringKey("Connected") : LocalizedStringKey("Not connected"))) {
                        if !method.linked {
                            Button("Connect") { Task { await model.connect(method, token: session.token) } }
                        } else if links.removable(method) {
                            Button("Remove", role: .destructive) { model.removing = method }
                        }
                    }
                }
                if let error = model.error { Text(error).font(.footnote).foregroundStyle(.red) }
            } footer: {
                Text("The ways you can sign in to this account.")
            }
        }
    }

    private func row(name: Text, detail: Text, @ViewBuilder action: () -> some View) -> some View {
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                name.foregroundStyle(Theme.heading)
                detail.font(.footnote).foregroundStyle(Theme.muted)
            }
            Spacer()
            action().buttonStyle(.borderless).disabled(model.busy)
        }
        .padding(.vertical, 2)
    }
}
