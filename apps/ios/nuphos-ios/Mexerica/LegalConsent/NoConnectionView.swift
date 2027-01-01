// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
#if !NUPHOS_SHARE_EXTENSION
import SwiftUI

/// The app could not ask the server whether the Terms were accepted. Says what is missing, as Desktop
/// does, and opens the app by itself once the server answers.
struct NoConnectionView: View {
    @Environment(AuthSession.self) private var session
    let user: NuphosUser
    @State private var showAccount = false
    private let network = MexericaOfflineSend.shared

    var body: some View {
        ScrollView {
            VStack(spacing: 14) {
                Image("figurinha-berga-pensando")
                    .resizable()
                    .scaledToFit()
                    .frame(width: 84, height: 84)
                    .accessibilityHidden(true)
                Text(network.online ? "Could not reach the server" : "You are offline")
                    .font(.title3.weight(.semibold))
                    .foregroundStyle(Theme.heading)
                    .accessibilityAddTraits(.isHeader)
                    .accessibilityIdentifier("no-connection.title")
                Text(network.online
                    ? "Check your internet connection and try again."
                    : "Mexerica opens by itself when the internet comes back.")
                    .font(.footnote)
                    .foregroundStyle(Theme.body)
                Button { Task { await session.reconnect() } } label: {
                    Text("Try again")
                        .opacity(session.reconnecting ? 0 : 1)
                        .overlay { if session.reconnecting { ProgressView() } }
                }
                .buttonStyle(.bordered)
                .disabled(session.reconnecting)
                .padding(.top, 4)
                Button("Manage my account") { showAccount = true }
                    .font(.subheadline.weight(.medium))
                    .foregroundStyle(Theme.muted)
                    .frame(minHeight: 44)
            }
            .multilineTextAlignment(.center)
            .padding(24)
            .frame(maxWidth: 420)
            .frame(maxWidth: .infinity)
        }
        .defaultScrollAnchor(.center)
        .background(Theme.canvas)
        .modifier(AsksForConnection())
        .sheet(isPresented: $showAccount) { ProfileSheet(user: user) }
    }
}

/// Asks the server again when the network returns and every few seconds, until it answers.
struct AsksForConnection: ViewModifier {
    private static let askAgain: Duration = .seconds(15)

    @Environment(AuthSession.self) private var session
    @Environment(\.scenePhase) private var scenePhase
    private let network = MexericaOfflineSend.shared

    func body(content: Content) -> some View {
        content
            .onAppear { network.watchNetwork() }
            .onChange(of: network.online) { _, online in
                if online { Task { await session.reconnect() } }
            }
            // A system alert over the app, such as the notifications one, does not stop the waiting.
            .task(id: scenePhase == .background) {
                guard scenePhase != .background else { return }
                while (try? await Task.sleep(for: Self.askAgain)) != nil {
                    Task { await session.reconnect() }
                }
            }
    }
}
#endif
