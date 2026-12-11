import SwiftUI

/// The iPhone home's frame (MEP-413): the floating bar in place of the system tab bar, Search over
/// the open tab, the account sheet, the Session sheets and the toasts. It reads what the server
/// offers on each team change and each return to the app. Wide layouts keep the system tabs.
struct MexericaHomeShell: ViewModifier {
    let enabled: Bool
    let page: HomePage
    let user: NuphosUser
    let inbox: OpenQuestions?
    let select: (HomePage) -> Void
    let openConversation: (String) -> Bool
    let account: (MexericaAccountSheet.Destination) -> Void
    @Environment(AgentStore.self) private var store
    @Environment(MexericaHome.self) private var home
    @Environment(\.scenePhase) private var scenePhase
    @State private var after: MexericaAccountSheet.Destination?

    func body(content: Content) -> some View {
        @Bindable var home = home
        content
            .overlay {
                if enabled, home.searchOpen {
                    MexericaSearchPage(
                        inbox: inbox,
                        openBot: { row in
                            if !openConversation(row.sessionId) { select(.chats) }
                        },
                        openTask: { row in _ = openConversation(row.sessionId) },
                        openQuestion: { question in
                            home.searchOpen = false
                            select(.inbox)
                            inbox?.selected = question.id
                        }
                    )
                    .safeAreaPadding(.bottom, 84)
                }
            }
            .overlay(alignment: .bottom) {
                if enabled {
                    VStack(spacing: 10) {
                        if let toast = home.toast {
                            MexericaToastView(toast: toast)
                                .transition(.move(edge: .bottom).combined(with: .opacity))
                        }
                        MexericaHomeBar(page: page, user: user, inboxCount: inbox?.waiting.count ?? 0, select: select)
                    }
                    .animation(.snappy, value: home.toast)
                } else if let toast = home.toast {
                    MexericaToastView(toast: toast).padding(.bottom, 16)
                }
            }
            .sheet(item: $home.sheet) { sheet in
                BotSectionSheet(sheet: sheet)
                    .environment(store)
                    .environment(home)
            }
            .sheet(isPresented: $home.showAccount, onDismiss: {
                if let after { account(after) }
                after = nil
            }) {
                MexericaAccountSheet(user: user) { destination in
                    after = destination
                    home.showAccount = false
                }
                .environment(store)
                .environment(home)
            }
            .task(id: scenePhase == .active ? store.selectedTeam?.id : nil) {
                guard scenePhase == .active, let team = store.selectedTeam?.id else { return }
                await home.refresh(token: store.token, teamId: team)
            }
    }
}

extension View {
    /// A tab under the floating bar: no system tab bar, and room at the bottom for the bar.
    @ViewBuilder
    func mexericaTab(_ enabled: Bool) -> some View {
        if enabled {
            toolbar(.hidden, for: .tabBar)
                .safeAreaPadding(.bottom, 84)
        } else {
            self
        }
    }
}
