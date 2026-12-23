import SwiftUI

/// The iOS home shell: compact 44 pt Liquid Glass floating bar (with separated Search lens),
/// leading-edge swipe-to-open Atalhos drawer (works on iPhone, iPhone Duo, and iPad), Search over
/// the open tab, the Account sheet, Session sheets, and toasts.
struct MexericaHomeShell: ViewModifier {
    let enabled: Bool
    let page: HomePage
    let user: NuphosUser
    let inbox: OpenQuestions?
    let select: (HomePage) -> Void
    let openConversation: (String) -> Bool
    let openMessage: (MessageHit) -> Void
    let account: (MexericaAccountSheet.Destination) -> Void
    @Environment(AgentStore.self) private var store
    @Environment(MexericaHome.self) private var home
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.layoutDirection) private var layoutDirection
    @State private var after: MexericaAccountSheet.Destination?

    func body(content: Content) -> some View {
        @Bindable var home = home
        content
            // Leading-edge swipe toward content opens the Atalhos drawer on Meus Agentes (LTR & RTL).
            .overlay(alignment: .leading) {
                if page == .chats, !home.searchOpen, !home.railOpen {
                    Color.clear
                        .frame(width: 24)
                        .frame(maxHeight: .infinity)
                        .contentShape(Rectangle())
                        .gesture(
                            DragGesture(minimumDistance: 16)
                                .onEnded { value in
                                    let towardContent = layoutDirection == .rightToLeft
                                        ? -value.translation.width
                                        : value.translation.width
                                    let isOpenSwipe = towardContent > 36
                                        && abs(value.translation.width) > abs(value.translation.height) * 1.4
                                    guard isOpenSwipe else { return }
                                    if reduceMotion {
                                        home.railOpen = true
                                    } else {
                                        withAnimation(.snappy(duration: 0.24)) { home.railOpen = true }
                                    }
                                }
                        )
                        .accessibilityHidden(true)
                }
            }
            .overlay {
                if enabled, home.searchOpen {
                    MexericaSearchPage(
                        inbox: inbox,
                        openBot: { row in
                            if !openConversation(row.sessionId) { select(.chats) }
                        },
                        openTask: { row in _ = openConversation(row.sessionId) },
                        openMessage: openMessage,
                        openQuestion: { question in
                            home.searchOpen = false
                            select(.inbox)
                            inbox?.selected = question.id
                        }
                    )
                    .safeAreaPadding(.bottom, 70)
                }
            }
            .overlay(alignment: .bottom) {
                if enabled, !home.railOpen {
                    VStack(spacing: 10) {
                        if let toast = home.toast {
                            MexericaToastView(toast: toast)
                                .transition(.move(edge: .bottom).combined(with: .opacity))
                        }
                        MexericaHomeBar(page: page, user: user, inboxCount: inbox?.waiting.count ?? 0, select: select)
                    }
                    .animation(reduceMotion ? nil : .snappy(duration: 0.24), value: home.toast)
                } else if !enabled, let toast = home.toast {
                    MexericaToastView(toast: toast).padding(.bottom, 16)
                }
            }
            .overlay {
                if home.railOpen {
                    MexericaRailDrawer(
                        page: page,
                        user: user,
                        inboxCount: inbox?.waiting.count ?? 0,
                        select: select,
                        account: account,
                        close: {
                            if reduceMotion {
                                home.railOpen = false
                            } else {
                                withAnimation(.snappy(duration: 0.22)) { home.railOpen = false }
                            }
                        }
                    )
                    .transition(reduceMotion ? .opacity : .move(edge: .leading).combined(with: .opacity))
                }
            }
            .onChange(of: page) { _, _ in home.railOpen = false }
            .onChange(of: home.searchOpen) { _, open in if open { home.railOpen = false } }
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
    /// A tab under the floating bar: no system tab bar, and room at the bottom for the 50 pt dock.
    @ViewBuilder
    func mexericaTab(_ enabled: Bool) -> some View {
        if enabled {
            toolbar(.hidden, for: .tabBar)
                .safeAreaPadding(.bottom, 70)
        } else {
            self
        }
    }
}
