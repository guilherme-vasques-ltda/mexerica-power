import SwiftUI

/// The iOS home shell: the bottom bar, the leading-edge swipe-to-open Atalhos drawer (works on
/// iPhone, iPhone Duo, and iPad), Search over the open tab, Session sheets, and toasts.
struct MexericaHomeShell: ViewModifier {
    let enabled: Bool
    var showBar = true
    let page: HomePage
    let user: NuphosUser
    let inbox: OpenQuestions?
    let select: (HomePage) -> Void
    let openConversation: (String) -> Bool
    let openMessage: (MessageHit) -> Void
    let account: (MexericaAccountSheet.Destination) -> Void
    let openBerga: (String) -> Void
    let startedSearch: () -> Void
    @Environment(AgentStore.self) private var store
    @Environment(MexericaHome.self) private var home
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.layoutDirection) private var layoutDirection
    /// The bar gives its place to the keyboard: above it, it would cover the list being searched.
    @State private var typing = false
    // Keyboard notifications can arrive late, or never arrive with a hardware keyboard.
    @FocusedValue(\.mexericaListSearch) private var searching

    func body(content: Content) -> some View {
        @Bindable var home = home
        content
            // Leading-edge swipe toward content opens the Atalhos drawer on any primary tab (LTR & RTL).
            .overlay(alignment: .leading) {
                if enabled, showBar, !home.searchOpen, !home.railOpen {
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
                        },
                        openProject: { id in
                            home.searchOpen = false
                            home.tasksView = .list
                            select(.agent)
                            home.projectsRoute = .project(id)
                        },
                        openArea: account,
                        openBerga: openBerga
                    )
                }
            }
            .overlay(alignment: .bottom) {
                if enabled, showBar, !home.railOpen, !home.searchOpen {
                    VStack(spacing: 10) {
                        if let toast = home.toast {
                            MexericaToastView(toast: toast)
                                .transition(.move(edge: .bottom).combined(with: .opacity))
                        }
                        if !typing, searching != true {
                            MexericaHomeBar(page: page, inboxCount: (inbox?.waiting.count ?? 0) + home.inboxExtras, select: select,
                                            automations: { account(.automations) })
                        }
                    }
                    .padding(.bottom, typing || searching == true ? 10 : 0)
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
                        inboxCount: (inbox?.waiting.count ?? 0) + home.inboxExtras,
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
            .onChange(of: searching) { _, focused in
                if focused == true { startedSearch() }
            }
            .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillShowNotification)) { _ in typing = true }
            .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillHideNotification)) { _ in typing = false }
            .onChange(of: page) { _, _ in home.railOpen = false }
            .onChange(of: home.searchOpen) { _, open in if open { home.railOpen = false } }
            .sheet(item: $home.sheet) { sheet in
                BotSectionSheet(sheet: sheet)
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
    /// A tab under the bottom bar: no system tab bar, and room at the bottom for ours.
    @ViewBuilder
    func mexericaTab(_ enabled: Bool) -> some View {
        if enabled { modifier(MexericaTabRoom()) } else { self }
    }
}

private struct MexericaTabRoom: ViewModifier {
    /// The bar is gone while the keyboard is up, and its room with it: a search sits right above the keys.
    @State private var typing = false

    func body(content: Content) -> some View {
        content
            .toolbar(.hidden, for: .tabBar)
            .safeAreaInset(edge: .top, spacing: 0) { HomeOrchard() }
            .safeAreaPadding(.bottom, typing ? 0 : MexericaHomeBar.room)
            .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillShowNotification)) { _ in typing = true }
            .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillHideNotification)) { _ in typing = false }
    }
}
