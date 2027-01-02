// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import SwiftUI
import UIKit

private enum HomeVerticalBarKey: UITraitBridgedEnvironmentKey {
    static let defaultValue = false

    static func read(from traitCollection: UITraitCollection) -> Bool {
        if #available(iOS 27.1, *) {
            return traitCollection.verticalBarEdge != .unspecified
        }
        return false
    }

    static func write(to mutableTraits: inout UIMutableTraits, value: Bool) {}
}

private extension EnvironmentValues {
    var homeHasVerticalBar: Bool { self[HomeVerticalBarKey.self] }
}


/// The signed-in shell shares its stores across three native home tabs.
/// The split view keeps conversation navigation and its keyboard behavior intact.
struct HomeView: View {
    @Environment(AuthSession.self) private var session
    let user: NuphosUser
    var firstBotChat: PushTarget? = nil

    @State private var page: HomePage = Self.initialPage
    @State private var chooseStart = true
    @State private var showTeamPicker = false
    @State private var sideTabBar = false
    @State private var showProfile = false
    @State private var resumeTwoFactor = false
    @State private var showNewBot = false
    @State private var showPrivateRoom = false
    @State private var privateRoomEnabled = false
    @State private var showNewTask = false
    @State private var showNewGroupChat = false
    @State private var openAfterSheet: AgentPage.OpenChat?
    @State private var projectExit: MexericaProjectsExit?
    @State private var workspacePage: HomePage? = Self.initialWorkspacePage
    @State private var mexericaSheet: MexericaAccountSheet.Destination?
    @State private var store: AgentStore?
    @State private var plans: PlansStore?
    @State private var connectors: ConnectorsStore?
    /// The selected team's open questions: the Inbox page and its badge.
    @State private var inbox: OpenQuestions?
    @State private var reviewingQuestion: BotQuestion?
    @State private var openChat: AgentPage.OpenChat?
    private enum Panel { case bots, tower }
    @State private var panel: Panel?
    @State private var quickBerga = QuickBerga()
    /// Sessions, Search, the Agenda and the floating bar (MEP-413).
    /// Keep the system's vertical side tab rail active on iPhone Duo's folded Cover Display.
    @State private var home = MexericaHome()
    private var usesMexericaBar: Bool { sizeClass != .regular && !hasVerticalBar && !coverHeader }
    /// Search has a full-width field and its own close button in place of the tab header.
    private var hidesHomeHeader: Bool { coverHeader || (usesMexericaBar && home.searchOpen) }

    init(user: NuphosUser, firstBotChat: PushTarget? = nil) {
        self.user = user
        self.firstBotChat = firstBotChat
        #if DEBUG
        if CommandLine.arguments.contains("-page") {
            _chooseStart = State(initialValue: false)
        }
        #endif
        if firstBotChat != nil {
            _page = State(initialValue: .chats)
            _chooseStart = State(initialValue: false)
        }
    }
    @State private var botTask: ChatSession?
    @State private var showBotTask = false
    /// A desktop shows beside the open conversation, with the list put away meanwhile.
    @State private var desktopOpen = false
    @State private var portraitWindow = false
    @State private var visibleColumns: NavigationSplitViewVisibility = .all
    private var sidebarLayout: HomeSidebarLayout {
        HomeSidebarLayout(isPhone: UIDevice.current.userInterfaceIdiom == .phone,
                          isRegularWidth: sizeClass == .regular,
                          isPortrait: portraitWindow,
                          hasVerticalBar: hasVerticalBar)
    }
    private var usesCompactWorkspaceSwitcher: Bool { sidebarLayout == .duoLandscape && !desktopOpen }
    private var usesConversationDrawer: Bool {
        sidebarLayout.usesDrawer(hasConversation: openChat != nil, desktopOpen: desktopOpen)
    }
    private var canToggleSidebar: Bool {
        usesConversationDrawer || (usesCompactWorkspaceSwitcher && openChat != nil)
    }
    private var columns: Binding<NavigationSplitViewVisibility> {
        NavigationSplitViewVisibility.homeSidebar($visibleColumns, allowsToggle: canToggleSidebar)
    }
    /// Collapsed, an open chat or question is on top even before a list is on screen to select it.
    private var compactColumn: Binding<NavigationSplitViewColumn> {
        Binding(get: { openChat != nil || (page == .inbox && inbox?.selected != nil) ? .detail : .sidebar }) { column in
            // Back from a Bot's Task also reports the sidebar; it returns to the Bot chat.
            guard column == .sidebar, !showBotTask else { return }
            openChat = nil
            inbox?.selected = nil
        }
    }
    private var desktopBeside: ((Bool) -> Void)? {
        guard sizeClass == .regular else { return nil }
        return { open in desktopOpen = open }
    }
    /// The window's, not a column's: a split view's columns report compact.
    @Environment(\.horizontalSizeClass) private var sizeClass
    @Environment(\.verticalSizeClass) private var verticalSizeClass
    @Environment(\.homeHasVerticalBar) private var hasVerticalBar
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    /// Read the open chat and agent conversation. Here, not on their views:
    /// collapsed, SwiftUI ends a view's appearance while it stays on screen (#1440).
    @State private var chatReader = UUID()
    @State private var conversationReader = UUID()

    private struct BergaWatch: Equatable {
        let team: String?
        let responding: Bool
    }

    private var bergaWatch: BergaWatch {
        BergaWatch(team: scenePhase == .active ? store?.selectedTeam?.id : nil,
                   responding: openChat?.id == home.berga.chatId && openChat?.session?.isStreaming == true)
    }

    // Each part of Home is its own `AnyView`. Together they are one type so deep that reading it at
    // launch used up the main thread's stack, 1 MB on an iPhone, and the app closed (0.84.0).
    private var sidebarRoot: AnyView {
        AnyView(
            Group {
                if let store, let plans, let connectors {
                    pageContent
                        .sheet(item: Bindable(PushNotifications.shared).pendingPlan) { target in
                            PlanLinkSheet(target: target) { PushNotifications.shared.pendingPlan = nil }
                        }
                        .sheet(item: Bindable(PushNotifications.shared).pendingDrive) { page in
                            MexericaDriveLinkView(token: store.token, userId: user.id, page: page, capabilities: home.storage) {
                                PushNotifications.shared.pendingDrive = nil
                            }
                            .toggleStyle(SwitchColor())
                        }
                        .environment(store)
                        .environment(plans)
                        .environment(connectors)
                        // The root content reappears after a pushed chat is
                        // popped; the enclosing NavigationStack never left.
                        .onAppear {
                            Analytics.shared.screen(page.rawValue, teamID: store.selectedTeam?.id)
                        }
                } else {
                    Theme.canvas
                }
            }
        )
    }

    private var sidebarBar: AnyView {
        AnyView(
            sidebarRoot
            .navigationSplitViewColumnWidth(min: 380, ideal: 400, max: 500)
            // The title and workspace actions stay above the native home tabs.
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .navigationTitle(Text(pageTitle))
            .toolbar(removing: canToggleSidebar ? nil : .sidebarToggle)
            .toolbar {
                if !hidesHomeHeader, usesMexericaBar, page == .areas, !home.searchOpen {
                    ToolbarItem(placement: .principal) {
                        Text(pageTitle)
                            .modifier(MexericaType(24, relativeTo: .title2, weight: 880, spacing: -0.045))
                            .lineLimit(1)
                            .foregroundStyle(Theme.heading)
                            .accessibilityAddTraits(.isHeader)
                    }
                }
                if !hidesHomeHeader, usesMexericaBar, page == .berga || page == .areas || page == .you {
                    ToolbarItem(placement: .topBarLeading) { searchButton }
                } else if !hidesHomeHeader {
                    ToolbarItem(placement: .topBarLeading) {
                        Button {
                            if reduceMotion { home.railOpen = true }
                            else { withAnimation(.snappy(duration: 0.24)) { home.railOpen = true } }
                        } label: {
                            Image(systemName: "line.3.horizontal")
                                .font(.system(size: 16, weight: .medium))
                                .frame(width: 44, height: 44)
                                .contentShape(Circle())
                        }
                        .accessibilityLabel("Shortcuts")
                        .accessibilityIdentifier("home.shortcuts.button")
                    }
                }
                if !hidesHomeHeader, sizeClass != .regular || openChat != nil || usesCompactWorkspaceSwitcher {
                    if usesCompactWorkspaceSwitcher || usesConversationDrawer {
                        ToolbarItem(placement: .topBarTrailing) {
                            HStack(spacing: 0) { homeActions }.buttonStyle(.plain)
                                .glass(interactive: true, in: Capsule())
                        }
                        .sharedBackgroundHidden()
                    } else {
                        ToolbarItem(placement: .topBarTrailing) {
                            HStack(spacing: 0) { homeActions }.buttonStyle(.plain)
                        }
                    }
                }
            }
            .toolbar(hidesHomeHeader ? .hidden : .automatic, for: .navigationBar)
            .toolbarBackground(usesMexericaBar && !home.searchOpen && !hidesHomeHeader ? .hidden : .automatic, for: .navigationBar)
        )
    }

    private var sidebar: AnyView {
        AnyView(
            sidebarBar
            #if DEBUG
            .onAppear { if ProcessInfo.processInfo.arguments.contains("-show-app-icons") { showProfile = true } }
            #endif
            .sheet(isPresented: $showPrivateRoom) {
                if let store {
                    MexericaPrivateRoomView(token: store.token, ownerId: store.userId, bots: store.botsList)
                }
            }
            .sheet(isPresented: $showNewTask, onDismiss: {
                if let openAfterSheet {
                    openChat = openAfterSheet
                    self.openAfterSheet = nil
                }
            }) {
                NavigationStack {
                    VStack(spacing: 0) {
                        ScrollView {
                            NewTaskWelcome(name: user.name)
                        }
                        .defaultScrollAnchor(.center, for: .alignment)
                        .frame(maxHeight: .infinity)
                        NewChatComposer(autoFocus: true, openChat: Binding(get: { nil }, set: { chat in
                            guard let chat else { return }
                            openAfterSheet = chat
                            showNewTask = false
                        }))
                        .readableWidth()
                    }
                    .background(Theme.chatCanvas)
                    .navigationTitle("New Task")
                    .navigationBarTitleDisplayMode(.inline)
                    .toolbar {
                        ToolbarItem(placement: .cancellationAction) {
                            Button("Cancel") { showNewTask = false }
                        }
                    }
                }
                .environment(store)
                .toggleStyle(SwitchColor())
                .presentationDetents([.large])
            }
            // The new chat opens on Bots, where it is listed, once the sheet is gone.
            .sheet(isPresented: $showNewGroupChat, onDismiss: {
                if let openAfterSheet {
                    show(.chats)
                    openChat = openAfterSheet
                    self.openAfterSheet = nil
                }
            }) {
                NewGroupChatSheet { openAfterSheet = .init(channel: $0) }
                    .environment(store)
            }
            .onAppear { if TwoFactorView.takeResume() { resumeTwoFactor = true; showProfile = true } }
            // Asked for from Areas and from the shortcuts drawer.
            .sheet(isPresented: $showTeamPicker) {
                if let store {
                    TeamSwitcherPopover(store: store)
                        .presentationDetents([.medium, .large])
                        .presentationDragIndicator(.visible)
                        .presentationBackground(.ultraThinMaterial)
                }
            }
            .mexericaApprovalNotice(store?.approvalDefault) { showProfile = true }
            #if DEBUG
            .overlay {
                if CommandLine.arguments.contains("-preview-logos") { LogoPreviewGrid() }
            }
            #endif
        )
    }

    private var split: AnyView {
        // Collapses to a single stack when compact; side by side when wide,
        // such as iPhone Duo's inner display and iPad.
        AnyView(NavigationSplitView(columnVisibility: columns, preferredCompactColumn: compactColumn) {
            sidebar
        } detail: {
            // One stable root. Collapsed, swapping the column's root between
            // these views made a reopened chat appear and vanish at once: its
            // tasks were cancelled while it stayed on screen, never loading.
            NavigationStack {
                conversationColumn
            }
        }
        // Wide, the list stays beside the detail. The automatic style overlays
        // it on a portrait-shaped window, where picking a chat put it away.
        .navigationSplitViewStyle(.automatic))
    }

    private var conversationColumn: AnyView {
        AnyView(ZStack {
            if let channel = openChat?.channel {
                ChannelView(
                    channel: channel,
                    topicPicker: topicPicker,
                    onboardingTarget: firstBotChat.flatMap {
                        $0.sessionId == channel.channelId && $0.teamId == channel.teamId ? $0 : nil
                    },
                    openTask: { task, title in
                        guard let store else { return }
                        botTask = store.session(sessionId: task, title: title, teamId: channel.teamId)
                        showBotTask = true
                    },
                    onLeft: {
                        openChat = nil
                        Task { await store?.reload(afterChange: true) }
                    }
                )
                    .id(channel.channelId)
                    .toolbar { newAgentItem }
            } else if let openChat, let chatSession = openChat.session {
                ConversationView(session: chatSession, initialPrompt: openChat.prompt, onArchived: { self.openChat = nil },
                                 sourcePage: page.rawValue, startWriting: openChat.startWriting,
                                 openTower: { showPanel(.tower) }, openSwitcher: openSwitcher,
                                 topic: openChat.topic, topicPicker: topicPicker)
                    .id(openChat.id)
                    // Wide layouts expose the same task-creation sheet.
                    .toolbar { newAgentItem }
            } else if page == .inbox, let inbox, let question = inbox.list.first(where: { $0.id == inbox.selected }) {
                InboxQuestionView(inbox: inbox, question: question, store: store)
                    .id([inbox.teamId, session.user?.id ?? "", question.id, String(question.request.revision ?? 0)])
            } else {
                Theme.canvas.ignoresSafeArea()
            }
        }
        .toolbar {
            if let current = switcherChat {
                ToolbarItem(placement: .topBarLeading) {
                    BotSwitcherButton(current: current) { showPanel(.bots) }
                }
            }
            if sizeClass == .regular, openChat == nil, !usesCompactWorkspaceSwitcher {
                ToolbarItemGroup(placement: .topBarTrailing) { homeActions }
            }
        }
        .navigationDestination(isPresented: $showBotTask) {
            if let botTask {
                ConversationView(session: botTask, onArchived: { showBotTask = false; self.botTask = nil; openChat = nil })
                    .onAppear { store?.follow(botTask) }
                    .onDisappear { store?.follow(scenePhase == .active ? openChat?.session : nil) }
            }
        })
    }

    private var arrangedSplit: AnyView {
        AnyView(split
        .accessibilityHidden(panel != nil)
        .overlay { quickPanel }
        .quickBerga(quickBerga, current: switcherChat)
        .onChange(of: switcherChat) { _, current in
            if current == nil, panel == .bots { panel = nil }
        }
        .onGeometryChange(for: Bool.self) { proxy in
            proxy.size.height > proxy.size.width
        } action: { isPortrait in
            portraitWindow = isPortrait
        }
        .onChange(of: sidebarLayout, initial: true) { _, _ in resetSidebarVisibility() }
        .onChange(of: desktopOpen) { _, _ in resetSidebarVisibility() })
    }

    private var panels: AnyView {
        AnyView(arrangedSplit
        // On the split view itself, so the detail column and pushed
        // destinations see the store too — not only pageContent.
        .sheet(item: $mexericaSheet) { destination in
            if let store {
                mexericaDestinationView(destination, store: store)
                    .environment(home)
                    .toggleStyle(SwitchColor())
            }
        }
        .sheet(isPresented: $showProfile, onDismiss: { resumeTwoFactor = false }) {
            ProfileSheet(user: user, openTwoFactor: resumeTwoFactor, places: home.capabilities.placeAutomations)
        }
        .sheet(item: workspaceSheet) { destination in
            NavigationStack {
                workspaceContent(destination)
                    .navigationTitle(destination == .runtimes ? Text("Computers & runtimes") : Text("Connectors"))
                    .navigationBarTitleDisplayMode(.inline)
                    .toolbar {
                        ToolbarItem(placement: .cancellationAction) {
                            Button { workspacePage = nil } label: { LucideIcon("x") }
                                .accessibilityLabel("Close")
                        }
                    }
            }
            .environment(store)
            .environment(connectors)
            .toggleStyle(SwitchColor())
        }
        .projectPresentation(compact: usesMexericaBar, route: Bindable(home).projectsRoute, onDismiss: leaveProjects) { route in
            if let store {
                MexericaProjectsSheet(route: route, inboxCount: inboxCount, showBar: usesMexericaBar) { projectExit = $0 }
                    .environment(home)
                    .environment(store)
                    .toggleStyle(SwitchColor())
            }
        }
        .mexericaBerga(home.berga, openSession: openFromTower)
        .task(id: bergaWatch) {
            guard let team = bergaWatch.team, let store else { return }
            await home.berga.poll(token: store.token, teamId: team, responding: bergaWatch.responding)
        }
        .environment(store)
        .environment(plans)
        .environment(connectors)
        .environment(home)
        // Wide, a conversation shows its desktop beside it, with the list put away meanwhile.
        .environment(\.desktopBeside, desktopBeside)
        .tint(Theme.brandAccent))
    }

    private var connectedHome: AnyView {
        AnyView(panels
        .onAppear {
            var token = session.token
            #if DEBUG
            if token == nil, CommandLine.arguments.contains("-preview-home") { token = "" }
            #endif
            if store == nil, let token {
                #if DEBUG && targetEnvironment(simulator)
                store = AgentStore(token: token, loadsHistory: !CommandLine.arguments.contains("-share-verification"))
                #else
                store = AgentStore(token: token)
                #endif
                store?.me = ChatMessage.Sender(name: user.name, avatarURL: user.avatarURL)
                store?.userId = user.id
                plans = PlansStore(token: token)
                connectors = ConnectorsStore(token: token)
                if let firstBotChat, let store {
                    openChat = .init(channel: store.channel(
                        sessionId: firstBotChat.sessionId, title: firstBotChat.title, teamId: firstBotChat.teamId
                    ))
                }
            }
            if let loginID = session.sharingLoginID, let token = session.token {
                store?.bindSharingLogin(loginID, token: token)
            }
        }
        .onChange(of: session.sharingLoginID, initial: true) { _, loginID in
            guard session.user?.id == user.id, let loginID, let token = session.token else { return }
            store?.bindSharingLogin(loginID, token: token)
        }
        // While a chat is open and the app active, it is read up to its newest
        // post, and it alone polls; becoming active again reads it at once.
        .onChange(of: scenePhase == .active ? openChat?.channel?.channelId : nil, initial: true) { _, id in
            store?.unread.setReading(id != nil, reader: chatReader,
                                                 team: openChat?.channel?.teamId ?? "", session: id ?? "")
            store?.poll(id == nil ? nil : openChat?.channel)
        }
        // An agent's conversation the same way: read and polled while it is open and the app active.
        .onChange(of: scenePhase == .active ? openChat?.session?.sessionId : nil, initial: true) { _, id in
            store?.unread.setReading(id != nil, reader: conversationReader,
                                                 team: openChat?.session?.teamId ?? "", session: id ?? "")
            store?.follow(id == nil ? nil : openChat?.session)
        }
        .mexericaOfflineSend(store, active: scenePhase == .active)
        .focusedSceneValue(\.newChat) {
            show(.agent)
            showNewTask = true
        }
        // Tasks lists no chat (#2708), and compact opens one by selecting its row, so a chat
        // opened from Tasks, as "Make this a Bot" opens one, opens on Bots instead.
        .onChange(of: openChat?.channel?.channelId) { _, id in
            guard id != nil, page == .agent else { return }
            page = .chats
        }
        .onChange(of: openChat?.id) { _, _ in
            panel = nil
            if usesConversationDrawer || openChat == nil { resetSidebarVisibility() }
            showBotTask = false
            botTask = nil
        }
        // Unfolded or turned wide, the bar goes and its Areas tab with it.
        .onChange(of: usesMexericaBar, initial: true) { _, bar in
            if !bar, page == .areas || page == .berga || page == .you { page = .chats }
        }
        .onChange(of: home.berga.checked, initial: true) { _, checked in
            // Only a cold start may choose the first tab. A slow capability
            // response must never displace an opened link, draft or selection.
            guard checked, chooseStart else { return }
            chooseStart = false
            if usesMexericaBar, home.berga.enabled, page == .chats, openChat == nil,
               home.botQuery.isEmpty, !home.searchOpen, !home.railOpen, !showNewBot, !showNewTask, !showProfile {
                page = .berga
            }
        }
        .onChange(of: home.berga.enabled) { _, offered in
            if !offered, page == .berga { page = .chats }
        }
        .onChange(of: page) { oldPage, newPage in
            showBotTask = false
            botTask = nil
            if newPage != .inbox { inbox?.selected = nil }
            UIEventLog.pageTransition(from: oldPage.rawValue, to: newPage.rawValue)
            Analytics.shared.screen(newPage.rawValue, teamID: store?.selectedTeam?.id)
        }
        // Polled while the app is active, as the desktop's badge is, so the count stays current on every page.
        .task(id: scenePhase == .active ? store?.selectedTeam?.id : nil) {
            guard scenePhase == .active, let store, let team = store.selectedTeam?.id else { return }
            if inbox?.teamId != team {
                inbox = OpenQuestions(token: store.token, teamId: team)
            }
            while !Task.isCancelled {
                await inbox?.refresh()
                try? await Task.sleep(for: .seconds(15))
            }
        })
    }

    var body: some View {
        connectedHome
        // This capability belongs to the account. Read it once instead of on each tab.
        .task(id: store != nil) {
            guard let store else { return }
            let enabled = await MexericaPrivateRoomAPI.capabilities(token: store.token)
            if !Task.isCancelled { privateRoomEnabled = enabled }
        }
        // The workspace loads with the shell, not with one tab: a page opened first needs it too (#4040).
        // Read again once a Home opened offline is confirmed.
        .task(id: "\(store != nil)/\(session.unverified)") { await loadWorkspace() }
        .onChange(of: store?.selectedTeam?.id) { _, teamID in
            panel = nil
            // Another team, or none left: the old team's questions leave the badge and the detail.
            Analytics.shared.screen(page.rawValue, teamID: teamID)
            // The polling above replaces the Inbox only when there is a team: with none left, the
            // last one's questions would stay on its badge and an open question.
            if inbox?.teamId != teamID { inbox = nil }
        }
        // The widgets show what the Bots page shows, written whenever it changes (#5803).
        .onChange(of: store?.channelsLoaded == true ? store?.widgetBots : nil, initial: true) { _, bots in if let bots { store?.publishWidgets(bots) } }
        // Off the lists, a notification or link opens over the list it is on: Tasks lists no Bot,
        // chat or Bot's Task (#2708), so anything but a listed Task returns to Bots.
        .onChange(of: PushNotifications.shared.pendingTarget, initial: true) { _, target in
            guard let target else { return }
            // What covers the whole screen would hide the chat it opens; a form being filled stays.
            reviewingQuestion = nil
            if !home.writingInProjects { home.projectsRoute = nil }
            guard !page.isHomeList else { return }
            page = store?.listedConversations.contains { $0.sessionId == target.sessionId } == true ? .agent : .chats
        }
        .onChange(of: PushNotifications.shared.pendingConversations, initial: true) { _, show in
            guard show else { return }
            PushNotifications.shared.pendingConversations = false
            page = .agent
            openChat = nil
        }
    }

    private func loadWorkspace() async {
        guard let store else { return }
        await store.loadTeams()
        guard !Task.isCancelled, let firstBotChat,
              let team = store.teams.first(where: { $0.id == firstBotChat.teamId }) else { return }
        store.select(team: team)
    }

    private func resetSidebarVisibility() {
        visibleColumns = sidebarLayout.initialVisibility(hasConversation: openChat != nil, desktopOpen: desktopOpen)
    }

    /// Create another task without replacing the current conversation first.
    @ToolbarContentBuilder
    private var newAgentItem: some ToolbarContent {
        if sizeClass == .regular {
            ToolbarItem(placement: usesConversationDrawer ? .topBarTrailing : .topBarLeading) {
                DesignButton("New task", image: "lucide-square-pen") { showNewTask = true }
            }
        }
    }

    /// iOS 27 puts the tab bar beside the content on iPhone Duo's folded cover screen (each
    /// tab measured an 84 pt trailing safe-area inset there, none on an iPhone in portrait) and
    /// moves the navigation bar's trailing items into a column next to it, where Account hung
    /// past the screen's edge (#3433). There the header sits on top of the content instead. An
    /// iPhone in landscape insets the sides too, but its height is compact.
    private var coverHeader: Bool { sizeClass != .regular && verticalSizeClass == .regular && sideTabBar }

    /// The header the navigation bar holds everywhere else.
    @ViewBuilder
    private func withCoverHeader(_ content: some View) -> some View {
        let measured = content.onGeometryChange(for: Bool.self) {
            $0.safeAreaInsets.leading + $0.safeAreaInsets.trailing > 0
        } action: { sideTabBar = $0 }
        if coverHeader {
            measured.safeAreaInset(edge: .top) {
                HStack(spacing: 8) {
                    Button {
                        if reduceMotion { home.railOpen = true }
                        else { withAnimation(.snappy(duration: 0.24)) { home.railOpen = true } }
                    } label: {
                        Image(systemName: "line.3.horizontal")
                            .font(.system(size: 16, weight: .medium))
                            .frame(width: 44, height: 44)
                    }
                    .buttonStyle(.plain)
                    .glass(interactive: true, in: Circle())
                    .accessibilityLabel("Shortcuts")
                    .accessibilityIdentifier("home.shortcuts.button")
                    Spacer(minLength: 4)
                    Text(pageTitle)
                        .font(.headline.weight(.semibold))
                        .foregroundStyle(Theme.heading)
                        .lineLimit(1)
                    Spacer(minLength: 4)
                    HStack(spacing: 0) { homeActions }.buttonStyle(.plain).padding(.horizontal, 4)
                        .glass(interactive: true, in: Capsule())
                }
                .padding([.horizontal, .top], 16)
            }
        } else {
            measured
        }
    }

    private var pageTitle: LocalizedStringKey {
        if usesMexericaBar, page == .berga { return "" }
        if usesMexericaBar, home.searchOpen { return "Search" }
        return page.title
    }

    /// DEBUG: allow UI checks to open a specific tab.
    private static var initialPage: HomePage {
        #if DEBUG
        let args = CommandLine.arguments
        if let i = args.firstIndex(of: "-page"), i + 1 < args.count, let page = HomePage(rawValue: args[i + 1]),
           page.isHomeList || page == .inbox || page == .areas || page == .you {
            return page
        }
        #endif
        return .chats
    }

    @ViewBuilder
    private var searchButton: some View {
        Button { chooseStart = false; home.searchOpen = true } label: {
            MexericaIcon("search", size: 18).frame(width: 44, height: 44)
        }
        .accessibilityLabel("Search")
        .accessibilityIdentifier("home.search")
    }

    @ViewBuilder
    private var homeActions: some View {
        if usesMexericaBar, page == .berga || page == .areas || page == .you {
            Button {
                if page == .areas { show(.you) } else { showProfile = true }
            } label: {
                MexericaIcon("settings", size: 18).frame(width: 44, height: 44)
            }
            .accessibilityLabel("Settings")
            .accessibilityIdentifier("home.settings")
        } else {
            if usesMexericaBar { searchButton }
            // "+" makes what its tab lists: on Tasks a Task at once, on Bots a Bot or a group
            // chat, and on Inbox, which lists neither, any of them.
            if page == .agent {
                Button { showNewTask = true } label: {
                    LucideIcon("plus", size: 16).frame(width: 44, height: 44)
                }
                .accessibilityLabel("New Task")
                .disabled(store?.canStartTask != true)
            } else {
                Menu {
                    if page == .chats, privateRoomEnabled {
                        Button { showPrivateRoom = true } label: {
                            Label("Nova conversa privada", systemImage: "lock")
                        }
                        .accessibilityIdentifier("home.new-private-chat")
                    }
                    Group {
                        // The sheet lives on the Bots page, where the new Bot is listed (#3947).
                        Button { show(.chats); showNewBot = true } label: {
                            Label("New Bot", image: "home-tab-bots")
                        }
                        if home.showsSections, home.sections.count < BotSections.maxSections {
                            Button { home.searchOpen = false; show(.chats); home.sheet = .create(withSessionId: nil) } label: {
                                Label("New Session", image: "mx-session-add")
                            }
                        }
                        // As on Desktop, a team with no Bot yet starts with one.
                        if store?.botsList.isEmpty == false {
                            Button { showNewGroupChat = true } label: {
                                Label("New Group Chat", image: "lucide-users")
                            }
                        }
                        if page == .inbox || usesMexericaBar {
                            Button { showNewTask = true } label: {
                                Label("New Task", image: "home-tab-tasks")
                            }
                        }
                    }
                    .disabled(store?.canStartTask != true)
                } label: {
                    LucideIcon("plus", size: 16).frame(width: 44, height: 44)
                }
                .accessibilityLabel("Create")
                .disabled(store?.canStartTask != true && !(page == .chats && privateRoomEnabled))
            }
        }
        // Wide layouts expose account and computer controls directly.
        if !usesMexericaBar {
            Button { workspacePage = .runtimes } label: {
                LucideIcon("monitor", size: 16).frame(width: 44, height: 44)
            }
            .accessibilityLabel("Computers & runtimes")
            .disabled(store == nil)
            Button { showProfile = true } label: {
                AvatarView(user: user, size: 24).frame(width: 44, height: 44)
            }
            .accessibilityLabel("Account")
        }
    }

    /// The viewer moving to another page closes the open chat, but a Bot's stays on Bots. A link
    /// that moves the page sets it directly: it keeps the chat it opened, whichever lands first (#5389).
    private func show(_ newPage: HomePage) {
        chooseStart = false
        home.searchOpen = false
        if newPage != page, newPage != .chats || openChat?.channel == nil { openChat = nil }
        page = newPage
    }

    private var inboxCount: Int { (inbox?.waiting.count ?? 0) + home.inboxExtras }

    private var bergaLanding: AnyView {
        AnyView(BergaHomePage(berga: home.berga, inboxCount: inboxCount, open: askBerga, select: show, openWork: openFromTower,
                      question: inbox?.waiting.first, openQuestion: { question in
                          guard inbox?.waiting.contains(where: { $0.id == question.id }) == true else { return }
                          reviewingQuestion = question
                      }, compose: { openBergaChat("", writing: true) }, inboxLoaded: inbox?.loaded == true, tower: { showPanel(.tower) })
            // A refused answer selects its question, which would open when the Inbox does.
            .sheet(item: $reviewingQuestion, onDismiss: { if page != .inbox { inbox?.selected = nil } }) { pending in
                if let inbox {
                    let current = inbox.waiting.first { $0.id == pending.id }
                    let sending = inbox.submitting.contains(pending.id)
                    NavigationStack {
                        if let question = current ?? (sending ? pending : nil) {
                            InboxQuestionView(inbox: inbox, question: question, store: store)
                                .id([inbox.teamId, question.id, String(question.request.revision ?? 0)])
                                .disabled(sending)
                                .overlay { if sending { ProgressView() } }
                                .toolbar {
                                    ToolbarItem(placement: .cancellationAction) {
                                        Button("Close") { reviewingQuestion = nil }
                                    }
                                }
                        }
                    }
                    .onChange(of: !sending && current == nil, initial: true) { _, done in
                        if done { reviewingQuestion = nil }
                    }
                    .presentationDetents([.medium, .large])
                    .presentationDragIndicator(.visible)
                }
            }
            .onChange(of: store?.selectedTeam?.id) { reviewingQuestion = nil }
            .simultaneousGesture(DragGesture(minimumDistance: 20).onEnded { swipe in
                let left = -swipe.translation.width
                if left > 60 && left > abs(swipe.translation.height) * 1.5 { showPanel(.tower) }
            })
            .accessibilityAction(named: Text("Control Tower")) { showPanel(.tower) })
    }

    private var pageContent: AnyView {
        // UIKit puts a sixth tab behind a second navigation bar, even when the
        // system tab strip is hidden. Areas and You share one native slot.
        AnyView(TabView(selection: Binding(get: { page == .you ? HomePage.areas : page }, set: show)) {
            if usesMexericaBar, home.berga.enabled {
                Tab("Berga", image: "mexeriquinha-berga", value: HomePage.berga) {
                    bergaLanding.mexericaTab(true)
                }
            }
            Tab("Conversations", image: "mx-bots", value: HomePage.chats) {
                withCoverHeader(homeList(.chats)).mexericaTab(usesMexericaBar)
            }
            Tab("Tasks", image: "mx-tasks", value: HomePage.agent) {
                withCoverHeader(homeList(.agent)).mexericaTab(usesMexericaBar)
            }
            .badge(store?.unreadTaskCount ?? 0)
            Tab("Inbox", image: "mx-inbox", value: HomePage.inbox) {
                withCoverHeader(InboxPage(inbox: inbox, wide: sizeClass == .regular, userId: user.id) { openAccount(.vault) }).mexericaTab(usesMexericaBar)
            }
            .badge((inbox?.waiting.count ?? 0) + home.inboxExtras)
            // The iPhone's bar only: wider, the account and computers sit in the toolbar.
            if usesMexericaBar {
                Tab("Areas", image: "mx-plugins", value: HomePage.areas) {
                    if page == .you {
                        MexericaAccountSheet(user: user, go: openAccount).mexericaTab(true)
                    } else {
                        MexericaAreasPage(go: openAccount, select: show, inboxCount: inboxCount).mexericaTab(true)
                    }
                }
            }
        }
        .modifier(MexericaHomeShell(enabled: usesMexericaBar, showBar: openChat == nil, page: page, user: user, inbox: inbox,
                                    select: show, openConversation: openListed, openMessage: openFound, account: openAccount, openBerga: openSearchedBerga,
                                    startedSearch: { chooseStart = false })))
    }

    /// Opens a conversation the lists already hold, as picking its row does; nothing else (MEP-413).
    private func openListed(_ id: String) -> Bool {
        guard let store else { return false }
        if let channel = store.channels.first(where: { $0.sessionId == id || $0.botId == id }) {
            show(.chats)
            openChat = .init(channel: store.channel(for: channel))
        } else if store.botsById[id] != nil || store.historyById[id]?.isBot == true {
            show(.chats)
            openBot(id, in: store)
        } else if let row = store.historyById[id] {
            openChat = .init(session: store.session(for: row))
        } else {
            return false
        }
        return true
    }

    private func openBot(_ id: String, in store: AgentStore) {
        let before = openChat?.id
        let team = store.selectedTeam?.id
        Task {
            do {
                guard let channel = try await store.botChannel(botId: id), team == store.selectedTeam?.id,
                      before == openChat?.id, page == .chats else { return }
                openChat = .init(channel: channel)
            } catch {
                guard team == store.selectedTeam?.id, before == openChat?.id else { return }
                store.rowActionFailure = .init(title: String(localized: "Couldn't open chat"), message: KeptChats.unread(error)) {
                    openBot(id, in: store)
                }
            }
        }
    }

    private var topicPicker: AgentTopicButton? {
        guard let store, let chat = openChat, let channel = chat.channel ?? chat.topic?.main,
              let bot = channel.botId, store.selectedTeam?.id == channel.teamId else { return nil }
        let source = chat.id
        return AgentTopicButton(main: channel, current: source, token: store.token) { next, number in
            guard openChat?.id == source, store.selectedTeam?.id == channel.teamId,
                  channel.botId == bot, !channel.readOnly else { return }
            guard let next else {
                openChat = .init(channel: channel)
                return
            }
            let title = next.label(number: number)
            let origin = TopicRoute(main: channel, botId: bot,
                                    name: channel.agents.first { $0.sessionId == bot }?.title ?? channel.title,
                                    title: title)
            let session = store.session(sessionId: next.sessionId, title: title, teamId: channel.teamId)
            openChat = .init(session: session, topic: origin)
        }
    }

    private var switcherChat: String? {
        guard usesMexericaBar, !showBotTask, !desktopOpen, let openChat,
              let team = store?.selectedTeam?.id else { return nil }
        if let channel = openChat.channel ?? openChat.topic?.main, channel.teamId == team { return channel.channelId }
        if let chat = openChat.session, chat.teamId == team, chat.sessionId == home.berga.chatId { return chat.sessionId }
        return nil
    }

    private var openSwitcher: (() -> Void)? {
        guard switcherChat != nil else { return nil }
        return { showPanel(.bots) }
    }

    private func showPanel(_ next: Panel?) {
        #if !NUPHOS_SHARE_EXTENSION
        UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
        #endif
        withAnimation(reduceMotion ? nil : .snappy(duration: 0.22)) { panel = next }
    }

    @ViewBuilder private var quickPanel: some View {
        if panel == .tower, let store, let team = store.selectedTeam {
            BergaTowerPanel(token: store.token, teamId: team.id, openSession: openFromTower,
                            close: { showPanel(nil) })
                .id(team.id)
                .transition(reduceMotion ? .opacity : .move(edge: .trailing))
        } else if panel == .bots, let current = switcherChat, let store {
            BotSwitcher(user: user, current: current, close: { showPanel(nil) },
                        select: { id in _ = openListed(id) },
                        berga: { openBergaChat("", writing: false) },
                        quickBerga: { quickBerga.present(from: current, in: store) },
                        openTask: { row in
                            guard row.teamId == nil || row.teamId == store.selectedTeam?.id else { return }
                            botTask = store.session(for: row)
                            showBotTask = true
                        },
                        profile: { showProfile = true },
                        connectors: { workspacePage = .connectors },
                        inboxCount: inboxCount,
                        selectPage: { target in
                            showPanel(nil)
                            openChat = nil
                            show(target)
                        },
                        automations: { showPanel(nil); openAccount(.automations) })
                .onChange(of: home.projectsRoute) { _, route in
                    if route != nil { showPanel(nil) }
                }
                .transition(reduceMotion ? .opacity : .move(edge: .leading))
        }
    }

    private func leaveProjects() {
        guard let exit = projectExit else {
            if scenePhase == .active, let session = openChat?.session { store?.follow(session) }
            return
        }
        projectExit = nil
        switch exit {
        case .tab(let destination): show(destination)
        case .automations: openAccount(.automations)
        case .bot(let id):
            _ = openListed(id)
        case .newTask(let chat):
            show(.agent)
            openChat = chat
        }
    }

    private func openFromTower(_ id: String) {
        guard let store, id != openChat?.id, !openListed(id) else { return }
        let title = id == home.berga.chatId ? bergaName : String(localized: "Conversation")
        openChat = .init(session: store.session(sessionId: id, title: title))
    }

    /// Opens a message the search found (MEP-1743): the conversation it is in, listed or not, at the message.
    private func openFound(_ hit: MessageHit) {
        guard let store else { return }
        MessageTargets.shared.pending[hit.sessionId] = hit.target
        if hit.isChannel { show(.chats) }
        guard openChat?.id != hit.sessionId else { return }
        if hit.isChannel {
            openChat = .init(channel: store.channels.first { $0.sessionId == hit.sessionId }.map(store.channel(for:))
                ?? store.channel(sessionId: hit.sessionId, title: hit.conversationTitle))
        } else {
            openChat = .init(session: (store.conversations + store.bots).first { $0.sessionId == hit.sessionId }.map(store.session(for:))
                ?? store.session(sessionId: hit.sessionId, title: hit.conversationTitle))
        }
    }

    /// Search calls this after Berga has opened and the draft is ready to review.
    private func openSearchedBerga(_ sessionId: String) {
        guard let store else { return }
        let chat = quickBerga.session(for: sessionId, in: store)
        show(.berga)
        openChat = .init(session: chat, startWriting: true)
    }

    /// Opening the home tab only reads activity. Only an explicit tap opens the private conversation.
    private func askBerga(_ text: String) { openBergaChat(text, writing: !text.isEmpty) }

    private func openBergaChat(_ text: String, writing: Bool) {
        guard let store, home.berga.enabled, !home.berga.opening else { return }
        let origin = page
        let previous = openChat?.id
        Task {
            guard let sessionId = await home.berga.open(locale: Locale.current.identifier(.bcp47)),
                  origin == page, previous == openChat?.id, !home.searchOpen else { return }
            let chat = quickBerga.session(for: sessionId, in: store)
            if !text.isEmpty {
                let draft = ComposerDrafts.text(team: chat.teamId, session: sessionId, identity: store.token)
                let next = [draft, text].filter { !$0.isEmpty }.joined(separator: "\n\n")
                ComposerDrafts.set(next, team: chat.teamId, session: sessionId, identity: store.token)
            }
            show(usesMexericaBar ? .berga : .chats)
            openChat = .init(session: chat, startWriting: writing)
        }
    }

    private func openAccount(_ destination: MexericaAccountSheet.Destination) {
        switch destination {
        case .agenda:
            guard home.showsAgenda else { return }
            home.searchOpen = false
            home.tasksView = .agenda
            show(.agent)
        case .runtimes: workspacePage = .runtimes
        case .plugins: workspacePage = .connectors
        case .automations, .mcp, .mail, .drive, .notes, .people, .tower, .vault: mexericaSheet = destination
        case .switchTeam: showTeamPicker = true
        case .settings: showProfile = true
        case .signOut: session.signOut()
        }
    }

    @ViewBuilder
    private func mexericaDestinationView(_ destination: MexericaAccountSheet.Destination, store: AgentStore) -> some View {
        let teamId = store.selectedTeam?.id ?? ""
        switch destination {
        #if os(iOS) && !NUPHOS_SHARE_EXTENSION
        case .automations:
            AutomationsView(
                token: store.token,
                teamId: teamId,
                places: home.capabilities.placeAutomations,
                bots: store.automationBots,
                title: { store.automationTarget($0) },
                openAgenda: { mexericaSheet = nil; openAccount(.agenda) },
                openConversation: { id in
                    mexericaSheet = nil
                    if !openListed(id) {
                        openChat = .init(session: store.session(sessionId: id, title: store.automationTarget(id) ?? String(localized: "Conversation")))
                    }
                }
            ) { mexericaSheet = nil }
        #endif
        case .mcp:
            MexericaMcpView(
                token: store.token,
                teamId: teamId,
                openPlugins: { workspacePage = .connectors }
            ) { mexericaSheet = nil }
        case .mail:
            if let mail = home.mail {
                MexericaMailView(store: mail, openConnectors: { mexericaSheet = nil; workspacePage = .connectors }) { mexericaSheet = nil }
                    .id(ObjectIdentifier(mail))
            }
        case .drive:
            MexericaDriveView(token: store.token, teamId: teamId, userId: user.id, capabilities: home.storage) { mexericaSheet = nil }
                .id(teamId)
        case .notes:
            MexericaNotesView(token: store.token, teamId: teamId, userId: user.id) { mexericaSheet = nil }
        case .people:
            MexericaPeopleView(
                token: store.token,
                teamId: teamId,
                userId: user.id,
                openConversation: { sessionId in
                    if !openListed(sessionId) {
                        openChat = .init(session: store.session(sessionId: sessionId, title: String(localized: "Conversation")))
                    }
                }
            ) { mexericaSheet = nil }
        case .tower:
            MexericaTowerView(
                token: store.token,
                teamId: teamId,
                openSession: openFromTower,
                onClose: { mexericaSheet = nil }
            )
        case .vault:
            NavigationStack {
                VaultView(token: store.token, userId: user.id)
                    .toolbar {
                        ToolbarItem(placement: .cancellationAction) {
                            Button { mexericaSheet = nil } label: { MexericaIcon("x", size: 17) }
                                .accessibilityLabel("Close")
                        }
                    }
            }
        default:
            EmptyView()
        }
    }

    private func homeList(_ tab: HomePage) -> AnyView {
        let list = AgentPage(page: .constant(tab),
                  openChat: $openChat, showNewBot: tab == .chats ? $showNewBot : .constant(false),
                  insetSelection: usesCompactWorkspaceSwitcher, separateBerga: usesMexericaBar)
        if tab == .agent {
            return AnyView(MexericaTasksPage(openConversation: openListed) { list })
        }
        return AnyView(list)
    }

    @ViewBuilder
    private func workspaceContent(_ destination: HomePage) -> some View {
        switch destination {
        case .runtimes: RuntimesPage()
        default: ConnectorsPage()
        }
    }

    /// The workspace sheet is handed the store, so it waits for one: opened from the
    /// toolbar there always is, but `-page` asks for it before the store is built.
    private var workspaceSheet: Binding<HomePage?> {
        Binding(get: { store == nil ? nil : workspacePage }, set: { workspacePage = $0 })
    }

    private static var initialWorkspacePage: HomePage? {
        #if DEBUG
        let args = CommandLine.arguments
        if let i = args.firstIndex(of: "-page"), i + 1 < args.count,
           let page = HomePage(rawValue: args[i + 1]), page == .runtimes || page == .connectors {
            return page
        }
        #endif
        return nil
    }

}

/// Splits trailing controls into separate glass groups. Before iOS 26
/// there are no glass groups to split.
private struct GlassGroupSpacer: ToolbarContent {
    var body: some ToolbarContent {
        if #available(iOS 26, *) {
            ToolbarSpacer(.fixed, placement: .topBarTrailing)
        }
    }
}

extension ToolbarContent {
    /// Drops the shared glass behind an item that draws its own (iOS 26).
    @ToolbarContentBuilder
    func sharedBackgroundHidden() -> some ToolbarContent {
        if #available(iOS 26, *) {
            sharedBackgroundVisibility(.hidden)
        } else {
            self
        }
    }
}

#Preview {
    HomeView(user: .preview).environment(AuthSession())
}

#if DEBUG
/// `-preview-logos`: the icon of every AI and service, to look at them together.
private struct LogoPreviewGrid: View {
    private var names: [String] {
        let runtimes = ["claude", "openai", "grok", "antigravity", "opencode", "deepseek", "hermes", "pi", "cursor", "codebuddy", "minimax"]
        return runtimes.map { "logo-" + $0 } + ConnectAiCards.cards.compactMap(\.asset) + StorageService.allCases.map(\.asset)
            + Connector.all.map(\.logo) + ["logo-gmail", "logo-instagram", "logo-google-calendar", "logo-google-drive"]
            + MexericaOfficialMcp.known.map(\.logo)
    }

    var body: some View {
        ScrollView {
            LazyVGrid(columns: Array(repeating: GridItem(.flexible()), count: 3), spacing: 20) {
                ForEach(names, id: \.self) { name in
                    VStack(spacing: 6) {
                        BrandLogo(name: name, size: 40).foregroundStyle(Theme.heading)
                        Text(ServiceMarks.id(name)).font(.system(size: 11)).foregroundStyle(Theme.muted)
                    }
                }
            }
            .padding(24)
        }
        .background(Theme.canvas)
    }
}
#endif
