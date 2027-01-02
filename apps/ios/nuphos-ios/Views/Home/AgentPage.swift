// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import SwiftUI

/// Conversation history for the selected team. Task creation lives in a sheet.
struct AgentPage: View {
    @Environment(AgentStore.self) private var store
    @Environment(\.scenePhase) private var scenePhase
    @Environment(MexericaHome.self) private var home: MexericaHome?
    @Binding var page: HomePage
    /// The chat shown beside (or, when compact, on top of) the list.
    @Binding var openChat: OpenChat?
    @Binding var showNewBot: Bool
    var insetSelection = false
    var separateBerga = false

    /// Whether the keyboard on screen is this page's composer's.
    @State private var ownsKeyboard = false
    @State private var taskQuery = ""
    @State private var showRuntimeSetup = false
    @State private var showWorkspaceSetup = false
    /// Invitations to join a team that this account has not answered, listed on the Bots tab.
    @State private var invitations: [TeamInvitation] = []
    @State private var showInvitations = false
    @State private var renaming: AgentConversation?
    @State private var archivingBot: AgentConversation?
    @State private var showArchived = false
    @State private var ownBerga = MexericaBergaStore()
    /// The Bots page shares it with the Inbox, which lists its proposals.
    private var berga: MexericaBergaStore { page == .chats ? home?.berga ?? ownBerga : ownBerga }
    @State private var renamedTitle = ""
    @State private var refreshing = false
    @State private var pulling = false
    /// The unlisted chat a link names while its kind is being read.
    @State private var openingLink: String?
    #if DEBUG
    /// `-preview-agent-login`: the authorization-code step with a canned attempt.
    @State private var previewLogin = false
    #endif
    #if DEBUG
    @State private var didHandleLaunchAction = false
    #endif

    /// A chat to show, with the prompt a new one starts with. Keyed by
    /// session id, so the list highlights its row once it is listed.
    struct OpenChat: Identifiable {
        /// An agent's conversation, or else a chat.
        var session: ChatSession?
        var prompt: ComposerSubmission?
        var channel: ChannelSession?
        var startWriting = false
        var topic: TopicRoute?
        var id: String { channel?.channelId ?? session?.sessionId ?? "" }
    }

    var body: some View {
        @Bindable var store = store

        content
            .safeAreaInset(edge: .top, spacing: 0) {
                if page == .chats {
                    VStack(spacing: 0) {
                        if let notice = store.joinedTeamNotice {
                            Button { store.joinedTeamNotice = nil } label: {
                                HStack { Text(notice); Spacer(); LucideIcon("x") }.padding(12)
                            }.buttonStyle(.plain).accessibilityHint("Close")
                        }
                        if !invitations.isEmpty { TeamInvitationsBanner(invitations: invitations) { showInvitations = true } }
                        TeamNoticeBanner()
                        if !separateBerga, berga.enabled, !filteringBots {
                            MexericaBergaRow(berga: berga,
                                            responding: openChat?.id == berga.chatId && openChat?.session?.isStreaming == true) {
                                openBerga()
                            }
                            .background(selectionBackground(for: berga.chatId))
                            .background(Theme.chatCanvas)
                        }
                    }
                }
            }
            .overlay { if openingLink != nil { ProgressView().tint(Theme.muted) } }
            // On the switch, so the empty and error states refresh too.
            .refreshable {
                // An alert shown before the pull has settled leaves the spinner running for good.
                refreshing = true
                pulling = true
                defer { pulling = false }
                // Its own task: a read that redraws this page (an empty state does) hands SwiftUI
                // a new refresh action, and SwiftUI cancels the pull it replaces.
                await Task { if store.selectedTeam == nil { await store.loadTeams() } else { await store.reload() } }.value
            }
            // SwiftUI ends the pull only after its task returns, and this runs only when the
            // phase changes, so the first idle after `pulling` ends follows that end at any speed.
            .onScrollPhaseChange { _, phase in
                if phase == .idle, !pulling { refreshing = false }
            }
            .sheet(isPresented: $showRuntimeSetup) { RuntimeSetupGuide().environment(store) }
            .sheet(isPresented: $showArchived) {
                ArchivedList { row in
                    showArchived = false
                    openChat = OpenChat(session: store.session(for: row))
                }
            }
            .sheet(isPresented: $showWorkspaceSetup, onDismiss: reloadInvitations) { WorkspaceSetupSheet() }
            .sheet(isPresented: $showInvitations, onDismiss: reloadInvitations) { TeamInvitationsSheet(invitations: $invitations).environment(store) }
            .sheet(isPresented: $showNewBot) {
                NewBotSheet(hasRuntime: { store.newConversationRuntime != nil }) { title, avatar in
                    guard let bot = try await store.createBot(title: title, avatar: avatar) else { return }
                    await openBotChat(bot)
                }
            }
            .alert(
                LocalizedStringKey(store.rowActionFailure?.title ?? ""),
                isPresented: Binding(get: { store.rowActionFailure != nil && !refreshing }, set: { if !$0 { store.rowActionFailure = nil } }),
                presenting: store.rowActionFailure
            ) { failure in
                Button("OK", role: .cancel) {}
                Button("Try again") { Task { await failure.retry() } }
            } message: { failure in
                Text(failure.message)
            }
            // Archiving a Bot, from its chat's row or its own, archives its chat too.
            .alert("Archive Bot?", isPresented: Binding(get: { archivingBot != nil }, set: { if !$0 { archivingBot = nil } }), presenting: archivingBot) { conversation in
                Button("Cancel", role: .cancel) {}
                Button("Archive Bot", role: .destructive) { Task { await store.archive(sessionId: conversation.sessionId, teamId: conversation.teamId) } }
            } message: { conversation in
                Text("“\(store.title(of: conversation))” and your chats with it are archived together.")
            }
            .alert(renaming?.isBot == true ? "Rename Bot" : "Rename task", isPresented: Binding(get: { renaming != nil }, set: { if !$0 { renaming = nil } }), presenting: renaming) { conversation in
                let title = renamedTitle.trimmingCharacters(in: .whitespacesAndNewlines)
                TextField("Title", text: $renamedTitle)
                Button("Cancel", role: .cancel) {}
                Button("Save") { Task { await store.rename(conversation, title: title) } }
                    .disabled(title.isEmpty || title.count > 120)
            }
            #if DEBUG
            .sheet(isPresented: $previewLogin) {
                if let team = store.selectedTeam {
                    AgentSetupSheet(
                        team: team,
                        runtime: RuntimeInstance(id: "preview", provider: .claudeCode, label: "Claude Code", status: .active, kind: "managed", local: nil),
                        login: WorkspaceAPI.Login(attemptId: "preview", state: "awaiting_authorization", authorizationUrl: "https://claude.ai/oauth/authorize", verificationUri: nil, userCode: nil, error: nil, codeSubmitted: false)
                    )
                }
            }
            #endif
            // Let the list follow the keyboard from the first frame of a search.
            // Only ignore a different chat's keyboard during a back swipe or in split view.
            .ignoresSafeArea(openChat != nil && !ownsKeyboard ? .keyboard : [], edges: .bottom)
            .onPreferenceChange(ComposerOwnsKeyboard.self) { ownsKeyboard = $0 }
            .task(id: store.selectedTeam?.id) { await store.loadCredentialOptions() }
            .task(id: store.selectedTeam?.id) { await loadInvitations() }
            // A runtime that joined while the app was away shows when it comes back.
            .onChange(of: scenePhase) { _, phase in
                if phase == .active { store.listChanges.touch(); Task { await store.loadRuntimes() }; Task { await loadInvitations() } }
            }
            .onChange(of: store.teamsPhase) { _, phase in if phase == .loaded { openPushTarget() } }
            .onChange(of: PushNotifications.shared.pendingTarget) { _, _ in openPushTarget() }
            .task {
                // The poller is what keeps the list fresh while a chat is on
                // top, so coming back needs no reload. Started here so a first
                // chat from an empty list shows up too.
                store.startPolling()
                await store.loadTeams()
                openPushTarget()
                #if DEBUG
                // Returning from a destination starts this task again. Launch
                // actions must not reopen chats (or resend a preview prompt).
                guard !didHandleLaunchAction, !Task.isCancelled else { return }
                didHandleLaunchAction = true
                if CommandLine.arguments.contains("-open-first-chat") {
                    openChat = store.conversations.first.map { OpenChat(session: store.session(for: $0)) }
                }
                if CommandLine.arguments.contains("-show-new-bot") { showNewBot = true }
                if CommandLine.arguments.contains("-preview-agent-login") { previewLogin = true }
                // `-preview-approval`: a canned tool run + pending approval, for UI work.
                if CommandLine.arguments.contains("-preview-approval") {
                    let session = store.newSession() ?? ChatSession.fresh(token: "", teamId: "preview")
                    let now = Date.now.timeIntervalSince1970 * 1000
                    func done(_ id: String, _ name: String, _ input: [String: JSONValue], start: Double, end: Double, error: String? = nil) -> ChatPart.ToolPart {
                        var t = ChatPart.ToolPart(toolCallId: id, toolName: name, isDynamic: false, state: error == nil ? .outputAvailable : .outputError)
                        t.input = .object(input)
                        t.output = error == nil ? .string("ok") : nil
                        t.errorText = error
                        t.startedAt = now - start; t.completedAt = now - end
                        return t
                    }
                    var tool = ChatPart.ToolPart(toolCallId: "toolu_preview", toolName: "rm -rf /tmp/build-cache", isDynamic: false, state: .approvalRequested)
                    tool.input = .object(["command": .string("rm -rf /tmp/build-cache"), "description": .string("Clear the build cache")])
                    tool.approval = .init(id: "openab:preview", source: "openab")
                    tool.authorization = .object(["decision": .string("require_auth")])
                    tool.startedAt = now
                    var reasoning = ChatPart.ReasoningPart(text: "The user wants the cache cleared. That is a destructive delete, so I should ask before running it.", state: .done)
                    reasoning.startedAt = Date.now.addingTimeInterval(-7); reasoning.endedAt = Date.now
                    var assistant = ChatMessage(role: .assistant, parts: [
                        .reasoning(reasoning),
                        .tool(done("t1", "Read /workspace/README.md", ["file_path": .string("/workspace/README.md")], start: 9000, end: 8200)),
                        .text(.init(text: "The README says the cache lives under `/tmp/build-cache`. Let me check its size first.", state: .done)),
                        .tool(done("t2", "Terminal", ["command": .string("du -sh /tmp/build-cache")], start: 8000, end: 5100)),
                        .tool(done("t3", "Terminal", ["command": .string("ls /tmp/build-cache/manifest.json")], start: 5000, end: 4800, error: "No such file or directory")),
                        .text(.init(text: "It is 1.2 GB. Clearing it needs your go-ahead:", state: .done)),
                        .tool(tool),
                    ])
                    assistant.createdAt = .now
                    var earlier = ChatMessage(role: .assistant, parts: [
                        .tool(done("e1", "Grep", ["pattern": .string("build-cache")], start: 90000, end: 88000)),
                        .tool(done("e2", "Read /workspace/Makefile", ["file_path": .string("/workspace/Makefile")], start: 88000, end: 87000)),
                        .text(.init(text: "The Makefile writes build output to `/tmp/build-cache`.", state: .done)),
                    ])
                    earlier.createdAt = .now.addingTimeInterval(-90)
                    session.seedForPreview([.user("Where does the build cache live?"), earlier, .user("Clear the build cache please"), assistant])
                    openChat = OpenChat(session: session)
                }
                // `-new-chat "<prompt>"`: start a conversation with that text.
                let args = CommandLine.arguments
                await store.loadCredentialOptions()
                if let i = args.firstIndex(of: "-new-chat"), i + 1 < args.count, let session = store.newSession() {
                    openChat = OpenChat(session: session, prompt: ComposerSubmission(text: args[i + 1], attachments: []))
                }
                #endif
            }
    }

    /// A Bot opens in its 1:1 chat, made the first time. A failure is
    /// reported over the list, and trying again opens the chat (#1738).
    private func openBotChat(_ botId: String) async {
        do {
            if let channel = try await store.botChannel(botId: botId) {
                openChat = OpenChat(channel: channel)
                store.unread.readAll(team: channel.teamId, session: botId)
            }
        } catch {
            store.rowActionFailure = .init(title: String(localized: "Couldn't open chat"), message: KeptChats.unread(error)) {
                await openBotChat(botId)
            }
        }
    }

    private func openPushTarget() {
        guard let target = PushNotifications.shared.pendingTarget, store.teamsPhase == .loaded else { return }
        PushNotifications.shared.pendingTarget = nil
        // The chat on screen already has this session loaded. A new session
        // with the same id keeps the view's identity, so it would never load.
        guard target.sessionId != openChat?.id, target.sessionId != openingLink else { return }
        if let team = store.teams.first(where: { $0.id == target.teamId }) { store.select(team: team) }
        endEditing()
        // A Bot's notification opens the Bot's chat, not the Task it started.
        if let botId = target.botId {
            Task { await openBotChat(botId) }
            return
        }
        if let channel = store.channels.first(where: { $0.sessionId == target.sessionId }) {
            openChat = OpenChat(channel: store.channel(for: channel))
            return
        }
        // Not listed yet: learn whether it is a chat or a Task, and open that screen
        // directly (#5799). The read is cached, so the screen then shows at once. A failed
        // read falls back to the last one kept on this device.
        let before = openChat?.id
        openingLink = target.sessionId
        Task {
            let detail = try? await NuphosAPI.conversationDetail(token: store.token, teamId: target.teamId, sessionId: target.sessionId, displayed: false)
            defer { if openingLink == target.sessionId { openingLink = nil } }
            // Another link or chat may have opened while this read was on its way.
            guard openingLink == target.sessionId, openChat?.id == before else { return }
            let known = detail ?? NuphosAPI.cachedConversationDetail(token: store.token, sessionId: target.sessionId)
            openChat = known?.isChannel == true
                ? OpenChat(channel: store.channel(sessionId: target.sessionId, title: target.title, teamId: target.teamId))
                : OpenChat(session: store.session(sessionId: target.sessionId, title: target.title, teamId: target.teamId))
        }
    }

    @ViewBuilder
    private var content: some View {
        switch store.phase {
        // Bots always lists, so its "+" can make the first one.
        case .loaded where page == .chats ? store.selectedTeam != nil && (conversationsScreen == .list || conversationsScreen == .listWithCard) : !store.work.isEmpty:
            list
        default:
            // A scroll view even for the non-list states: with plain
            // content the bar paints an opaque system-black edge.
            ScrollView {
                VStack(spacing: 0) {
                    // Centred on the whole page, as the Inbox's states are.
                    status
                        .containerRelativeFrame(.vertical)
                }
            }
            // The canvas, as the Inbox's empty state.
            .background(Theme.canvas)
        }
    }

    private var noComputer: Bool { store.runtimesLoaded && store.runtimes.isEmpty }

    private var conversationsScreen: ConversationsScreen {
        .of(noComputer: noComputer, chatsLoaded: store.channelsLoaded,
            hasRows: !store.botsList.isEmpty || !store.pins.isEmpty, narrowed: unreadOnly || searchingBots)
    }

    /// An empty workspace may already have a Box on its way, as a new account's free one is.
    private var startingBox: AgentDevice? { store.agentDevices.first(where: \.isStarting) }

    /// Each sheet that answers invitations keeps its own list, so this one is read again behind it.
    private func reloadInvitations() { Task { await loadInvitations() } }

    /// A read that fails keeps what is listed: a bar that came and went with the network would flicker.
    private func loadInvitations() async {
        guard let pending = try? await NuphosAPI.pendingInvitations(token: store.token) else { return }
        invitations = pending
    }

    @ViewBuilder
    private var status: some View {
        switch store.phase {
        case .loaded where store.selectedTeam == nil:
            SetupEmptyState(title: "Welcome to Mexerica", message: "Create or join a team to get started.", actionTitle: "Set up a team") { showWorkspaceSetup = true }
        case .loaded where noComputer && (page != .chats || conversationsScreen == .prompt):
            if let box = startingBox {
                BoxStartingState(label: box.label)
            } else {
                SetupEmptyState(title: "Connect your first runtime", message: "Connect a computer so your Bots and tasks have a place to work.", actionTitle: "Set up a computer") { showRuntimeSetup = true }
                    // An empty workspace may already have a Box on its way, as a new account's free one is.
                    .task(id: store.selectedTeam?.id) { await store.loadAgentDevices(metrics: false) }
            }
        case .idle, .loading:
            ProgressView("Loading tasks…")
                .tint(Theme.muted)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
        case .failed(let message):
            ContentUnavailableView {
                Label("Couldn't load tasks", image: "lucide-wifi-off")
            } description: {
                Text(message)
            } actions: {
                Button("Try again") { Task { await store.loadTeams() } }
                    .prominentButton()
            }
        case .loaded where page == .chats && !store.channelsLoaded:
            ProgressView("Loading chats…")
                .tint(Theme.muted)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
        case .loaded where store.work.isEmpty:
            PageEmptyState(image: "home-tab-tasks",
                           title: store.search.isEmpty ? "No tasks yet" : "No matches",
                           message: store.search.isEmpty
                               ? "Tasks you start show up here. Tap + to start one."
                               : "No tasks match your search.",
                           identifier: "tasks.empty") {
                // With no live Tasks the list, and its Archived row, is gone.
                if page != .chats, store.search.isEmpty, !store.archived.isEmpty || store.archivedFailed {
                    Button { showArchived = true } label: {
                        Label { Text("Archived") } icon: { LucideIcon("archive") }
                            .font(Theme.Text.label.weight(.medium))
                            .foregroundStyle(Theme.muted)
                            .frame(minHeight: 44)
                    }
                    .buttonStyle(.plain)
                }
            }
        case .loaded:
            EmptyView()
        }
    }

    /// One row: a Task with the threads it opened under it, or on Bots a chat or a Bot.
    @ViewBuilder
    private func agentRow(_ item: NestedConversation) -> some View {
        let conversation = item.conversation
        // A Bot's chat acts for the Bot, as on Desktop; a group chat has no actions here.
        let acted = conversation.isChannel ? store.bot(of: conversation) : conversation
        let row = Group {
            if conversation.isChannel {
                NavigationLink(value: conversation.sessionId) { ChannelRow(channel: conversation) }
                    .navigationLinkIndicatorVisibility(.hidden)
            } else if conversation.isBot {
                // A Bot with no 1:1 chat yet: the list stays while it is made.
                // A Button, not a link: picking a link would show the chat before it exists, and
                // hide the list that reports a failure (#1738).
                Button { Task { await openBotChat(conversation.sessionId) } } label: {
                    ChannelRow(channel: conversation, busy: store.creatingBot)
                }
                .buttonStyle(.plain)
                .disabled(store.creatingBot)
            } else {
                taskLink(item)
            }
        }
        .modifier(AgentRowPlacement(background: selectionBackground(for: conversation.sessionId)))
        if page == .chats {
            row.conversationSwipeActions(
                row: ConversationSwipeRowCapabilities(
                    canPin: conversation.isChannel || conversation.isBot,
                    canArchive: acted?.canArchive ?? false,
                    isBot: acted?.isBot ?? false
                ),
                pin: { pinAction(conversation, swipe: true) },
                archive: { confirm in
                    guard let acted else { return }
                    if confirm { archivingBot = acted }
                    else { Task { await store.archive(sessionId: acted.sessionId, teamId: acted.teamId) } }
                }
            )
            .contextMenu {
                pinAction(conversation)
                if item.depth == 0 { BotSectionsMoveMenu(sessionId: conversation.sessionId, title: store.title(of: conversation)) }
                if item.depth == 0, let acted, acted.isBot { MexericaBotProjectMenu(bot: acted, title: store.title(of: conversation)) }
                if let acted { rowActions(acted, tinted: false) }
            } preview: {
                BotConversationPreview(conversation: conversation, title: store.title(of: conversation))
            }
        } else {
            row.swipeActions(edge: .trailing, allowsFullSwipe: false) { archiveAction(acted) }
                .contextMenu { if let acted { rowActions(acted, tinted: false) } }
        }
    }

    /// A row of the Tasks list, which can hold hundreds. It is always one view, with no `if` around it,
    /// so the `List` builds only the rows on screen; `agentRow` makes it build every one to count them.
    private func taskRow(_ item: NestedConversation) -> some View {
        taskLink(item)
            .modifier(AgentRowPlacement(background: selectionBackground(for: item.id)))
            .swipeActions(edge: .trailing, allowsFullSwipe: false) { archiveAction(item.conversation) }
            .contextMenu { rowActions(item.conversation, tinted: false) }
    }

    private func taskLink(_ item: NestedConversation) -> some View {
        NavigationLink(value: item.id) {
            ConversationRow(conversation: item.conversation, hidden: item.hidden, depth: item.depth) {
                // Under a project, the line already says which.
                if item.depth == 0 { MexericaProjectTag(projectId: item.conversation.mexericaProjectId) }
                threads(item)
            }
            .background(alignment: .leading) {
                ThreadTree(trail: item.trail, expanded: item.hasChildren && !store.isFolded(item.id))
            }
        }
        .navigationLinkIndicatorVisibility(.hidden)
    }

    @ViewBuilder
    private func archiveAction(_ row: AgentConversation?) -> some View {
        if let row, row.canArchive {
            Button {
                if row.isBot { archivingBot = row }
                else { Task { await store.archive(sessionId: row.sessionId, teamId: row.teamId) } }
            } label: { Label("Archive", image: "lucide-archive") }
            .tint(Theme.swipeAction)
        }
    }

    /// A Task's thread count, so it never reads as the row's own disclosure chevron.
    @ViewBuilder
    private func threads(_ item: NestedConversation) -> some View {
        if item.hasChildren {
            let folded = store.isFolded(item.id)
            Button { store.toggleFolded(item.id) } label: {
                HStack(spacing: 3) {
                    Text("\(item.threads)")
                    LucideIcon(systemName: folded ? "chevron.down" : "chevron.up")
                        .font(Theme.Text.caption.weight(.semibold))
                }
                .font(Theme.Text.label.weight(.medium))
                .foregroundStyle(Theme.muted)
                .padding(.horizontal, 8)
                .frame(height: 24)
                .background(Capsule().fill(Theme.muted.opacity(0.12)))
                .contentShape(Rectangle())
            }
            .buttonStyle(.borderless)
            .accessibilityLabel(folded ? "Show sub-tasks" : "Hide sub-tasks")
        }
    }

    /// Pin or unpin a Bot or chat, kept in the favorites Desktop shares.
    @ViewBuilder
    private func pinAction(_ row: AgentConversation, swipe: Bool = false) -> some View {
        if row.isChannel || row.isBot {
            let pinned = store.isPinned(row)
            // Mexerica (MEP-1435): the swipe button is narrow and says what the swipe settings say.
            let bot = !swipe && (row.isBot || row.botId != nil)
            let title = pinned
                ? (bot ? String(localized: "Unpin Bot") : String(localized: "Unpin"))
                : (bot ? String(localized: "Pin Bot") : String(localized: "Pin"))
            Button {
                Task { await store.setPinned(!pinned, row) }
            } label: {
                Label(title, image: pinned ? "lucide-pin-off" : "lucide-pin")
            }
        }
    }

    private func sectionHeader<Action: View>(_ title: String, @ViewBuilder action: () -> Action = { EmptyView() }) -> some View {
        HStack {
            Text(title).font(Theme.Text.label.weight(.semibold)).foregroundStyle(Theme.muted)
            Spacer()
            action().foregroundStyle(Theme.muted)
        }
    }

    @ViewBuilder
    private func rowActions(_ conversation: AgentConversation, tinted: Bool = true) -> some View {
        if conversation.canArchive { Button {
            if conversation.isBot { archivingBot = conversation; return }
            Task { await store.archive(sessionId: conversation.sessionId, teamId: conversation.teamId) }
        } label: {
            Label("Archive", image: "lucide-archive")
        }
        .tint(tinted ? .orange : nil) }
        if conversation.ownsChat, !conversation.isChannel {
            Button {
                Task {
                    if await store.setBot(!conversation.isBot, conversation: conversation), !conversation.isBot {
                        await openBotChat(conversation.sessionId)
                    }
                }
            } label: {
                Label(conversation.isBot ? "Turn into a Task" : "Make this a Bot", image: conversation.isBot ? "lucide-user-round-minus" : "lucide-user-plus")
            }
            .tint(tinted ? .indigo : nil)
        }
        if let watching = conversation.watching {
            Button {
                Task { await store.setWatching(!watching, conversation: conversation) }
            } label: {
                Label(watching ? "Unwatch" : "Watch", image: watching ? "lucide-bell-off" : "lucide-bell")
            }
            .tint(tinted ? .teal : nil)
            .disabled(store.watchChanges.contains(conversation.sessionId))
        }
        if conversation.ownsChat {
            Button {
                renamedTitle = conversation.displayTitle
                renaming = conversation
            } label: {
                Label("Rename", image: "lucide-pencil")
            }
            .tint(tinted ? .blue : nil)
        }
        if conversation.ownsChat, conversation.parentSessionId != nil {
            Button {
                Task { await store.unlinkParent(conversation) }
            } label: {
                Label("Unlink", image: "lucide-unlink")
            }
            .tint(tinted ? .gray : nil)
        }
    }

    /// The list's selection is the open chat's id; picking a row opens it.
    private var selection: Binding<String?> {
        Binding {
            openChat?.id
        } set: { id in
            guard id != openChat?.id else { return }
            endEditing()
            if let channel = store.channels.first(where: { $0.sessionId == id }) {
                openChat = OpenChat(channel: store.channel(for: channel))
                return
            }
            // A Task, or a thread a Bot dispatched, listed under Bots.
            openChat = store.conversations.first { $0.sessionId == id }.map { OpenChat(session: store.session(for: $0)) }
        }
    }

    @ViewBuilder
    private func selectionBackground(for id: String?) -> some View {
        if let id, openChat?.id == id {
            if insetSelection {
                RoundedRectangle(cornerRadius: 12)
                    .fill(Theme.muted.opacity(0.12))
                    .padding(.horizontal, 10)
                    .padding(.vertical, 2)
            } else {
                Theme.muted.opacity(0.12)
            }
        } else {
            Color.clear
        }
    }

    private var list: some View {
        let rows = page == .chats ? store.visibleBots(in: home, keeping: openChat?.id) : []
        let pins = visiblePins(in: rows)
        let empty = page == .chats && rows.isEmpty && (filteringBots || separateBerga || !berga.enabled)
        return List(selection: selection) {
            if page == .chats, conversationsScreen == .listWithCard {
                Section {
                    ConnectComputerCard(startingBox: startingBox?.label) { showRuntimeSetup = true }
                        .task(id: store.selectedTeam?.id) { await store.loadAgentDevices(metrics: false) }
                        .listRowBackground(Color.clear)
                        .listRowInsets(EdgeInsets(top: 8, leading: 16, bottom: 8, trailing: 16))
                        .listRowSeparator(.hidden)
                }
            }
            if let home, page != .chats, store.search.isEmpty {
                Section { UnreadFilterRow(bots: false, home: home) }
            }
            if !pins.isEmpty {
                Section {
                } header: {
                    PinShelf(pins: pins) { row in
                        endEditing()
                        if row.isChannel { openChat = OpenChat(channel: store.channel(for: row)) }
                        else { Task { await openBotChat(row.sessionId) } }
                    }
                    .textCase(nil)
                    .padding(.vertical, 12)
                }
                .listRowInsets(EdgeInsets())
            }
            if page == .chats {
                BotSectionsList(rows: rows, title: { store.title(of: $0) },
                                searching: searchingBots || unreadOnly, filtered: filteringBots) { item in
                    agentRow(item)
                }
            } else {
                if !HomeSearch.normalized(taskQuery).isEmpty {
                    let tasks = unreadOnly ? store.unreadTasks(keeping: openChat?.id).map(\.conversation) : store.work
                    let filtered = tasks.filter { row in
                        HomeSearch.matches(taskQuery, [row.displayTitle, row.previewLine, store.workOwner(of: row)?.displayTitle])
                    }
                    Section {
                        if filtered.isEmpty {
                            Text("No matches").foregroundStyle(Theme.muted)
                                .listRowInsets(EdgeInsets(top: 8, leading: 20, bottom: 8, trailing: 16))
                                .listRowSeparator(.hidden)
                        }
                        ForEach(ConversationNesting.nest(filtered)) { item in taskRow(item) }
                    }
                } else if unreadOnly || !store.search.isEmpty {
                    Section { ForEach(unreadOnly ? store.unreadTasks(keeping: openChat?.id) : ConversationNesting.nest(store.listedConversations)) { item in agentRow(item) } }
                } else {
                    WorkList { item in taskRow(item) }
                }
                Section {
                    if !unreadOnly, !store.archived.isEmpty || store.archivedFailed {
                        Button { showArchived = true } label: {
                            Label { Text("Archived") } icon: { LucideIcon("archive") }
                                .font(Theme.Text.label.weight(.medium))
                                .foregroundStyle(Theme.muted)
                                .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                                .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .listRowBackground(Color.clear)
                        .listRowInsets(EdgeInsets(top: 8, leading: ListRowMetrics.gutter, bottom: 8, trailing: 16))
                        .listRowSeparator(.hidden)
                    }
                }
            }
        }
        .listStyle(.plain)
        // Rows set their own height; the line between Tasks is one point.
        .environment(\.defaultMinListRowHeight, 1)
        .environment(\.defaultMinListHeaderHeight, 1)
        .listSectionSpacing(.compact)
        .listRowSeparator(.hidden)
        .scrollContentBackground(.hidden)
        // Bots always lists, so its "+" can make the first one: an empty one says so, as the Inbox does.
        .overlay {
            if empty {
                if unreadOnly && !searchingBots { nothingUnread }
                else if filteringBots {
                    Text("No matches").foregroundStyle(Theme.muted).allowsHitTesting(false)
                        .accessibilityIdentifier("bots.empty")
                } else { botsEmptyState }
            } else if page != .chats, unreadOnly, store.unreadTasks(keeping: openChat?.id).isEmpty {
                nothingUnread
            }
        }
        .background(empty && !searchingBots ? Theme.canvas : Theme.surface)
        .scrollDismissesKeyboard(.interactively)
        .safeAreaInset(edge: .top, spacing: 0) {
            if page == .chats, let home {
                VStack(spacing: 4) {
                    UnreadFilterRow(bots: true, home: home)
                }
                .padding(.horizontal, 16)
                .background(Theme.surface)
            }
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            if let home {
                Group {
                    if page == .chats {
                        BotListSearch(query: Bindable(home).botQuery, scope: .bots, id: "bots.search")
                    } else {
                        BotListSearch(query: $taskQuery, scope: .tasks, id: "tasks.search")
                            .onChange(of: store.selectedTeam?.id) { taskQuery = "" }
                    }
                }
                .padding(.horizontal, 16)
                .padding(.bottom, 8)
                .background(Theme.surface)
            }
        }
    }

    /// Keep favorites in the same order and apply exactly the list's visibility rules.
    private func visiblePins(in rows: [NestedConversation]) -> [AgentConversation] {
        guard page == .chats, !store.pins.isEmpty else { return [] }
        guard filteringBots else { return store.pins }
        let visible = Set(rows.map(\.id))
        return store.pins.filter { visible.contains($0.sessionId) }
    }

    private var searchingBots: Bool {
        !HomeSearch.normalized(home?.botQuery ?? "").isEmpty
    }

    private var filteringBots: Bool {
        searchingBots || (home?.botFilter ?? .all) != .all
    }

    private var unreadOnly: Bool {
        guard let home else { return false }
        return page == .chats ? home.botFilter == .unread : home.unreadTasks && store.search.isEmpty
    }

    private var nothingUnread: some View {
        PageEmptyState(image: page == .chats ? "home-tab-bots" : "home-tab-tasks", title: "Nothing unread",
                       message: "Conversations with something new show up here.", identifier: "unread.empty")
            .allowsHitTesting(false)
    }

    /// A slow reply must not replace a conversation selected in the meantime.
    private func openBerga() {
        endEditing()
        let previous = openChat?.id
        guard previous == nil || previous != berga.chatId else { return }
        Task {
            guard let sessionId = await berga.open(locale: Locale.current.identifier(.bcp47)),
                  openChat?.id == previous else { return }
            openChat = OpenChat(session: store.session(sessionId: sessionId, title: bergaName))
        }
    }

    private var botsEmptyState: some View {
        PageEmptyState(image: "home-tab-bots",
                       title: "No Bots yet",
                       message: "A Bot is a teammate you chat with and hand work to. Tap + to make your first one.",
                       identifier: "bots.empty")
            // The list under it still takes the pull to refresh.
            .allowsHitTesting(false)
    }
}

private struct AgentRowPlacement<Background: View>: ViewModifier {
    let background: Background

    func body(content: Content) -> some View {
        content
            .listRowBackground(background)
            // The state gutter starts at the screen's edge; the row's own metrics place the rest.
            .listRowInsets(EdgeInsets(top: 0, leading: 0, bottom: 0, trailing: 16))
            .listSectionSeparator(.hidden, edges: .top)
            // A separator would cut through the lines of an open tree.
            .listRowSeparator(.hidden)
    }
}

/// A row under Bots: a chat, or a Bot with no chat yet, by its face. A Bot's
/// chat is named after the Bot. A chat shows its newest post (`lastMessage`),
/// on one line, and when it last moved, with the Bot's function beside its name. The
/// row shows the chat's typing dots exactly while the chat shows them (#3522), dots while
/// the Bot works elsewhere, and a check once there is something new to see. A question
/// from the Bot stays in the Inbox (#4508).
struct ChannelRow: View {
    let channel: AgentConversation
    var busy = false
    @Environment(AgentStore.self) private var store
    @Environment(\.displayScale) private var displayScale

    var body: some View {
        let team = channel.teamId ?? store.selectedTeam?.id ?? ""
        let title = store.title(of: channel)
        let bot = store.bot(of: channel)
        let typing = !store.jobStatusUnavailable && channel.botTyping(in: store.observations, team: team)
        let work = BotWorkSnapshot(botId: bot?.sessionId, store: store)
        let activity = store.activity(of: channel)
        ListRow(title: title, tag: BotRole.title(of: bot), time: channel.lastActiveAt, busy: busy) {
            EmptyView()
        } avatar: {
            // Every Bot sits on a disc, its tint or white; a group's faces keep their cluster.
            let group = (channel.faces?.count ?? 0) >= 2
            Group {
                if channel.isChannel {
                    ChatIcon(faces: channel.faces ?? [], title: title, size: ListRowMetrics.avatar, groupPhoto: channel.groupPhoto)
                } else {
                    AgentAvatar(agentId: channel.sessionId, runtime: channel.agentRuntime, size: ListRowMetrics.avatar)
                }
            }
            // Beneath the art and its runtime badge; a Bot's tint covers the white.
            .background {
                if !group {
                    Circle().fill(Theme.raised)
                        .overlay(Circle().strokeBorder(Theme.outline, lineWidth: 1 / displayScale))
                }
            }
        } detail: {
            Group {
                if let activityText = work.activity {
                    Text(activityText).foregroundStyle(work.waiting > 0 ? Theme.attention : Theme.link)
                } else if activity == .waiting {
                    Text("Waiting for you").foregroundStyle(Theme.attention)
                } else if activity == .working {
                    Text(typing ? LocalizedStringKey("Answering…") : "Working…").foregroundStyle(Theme.link)
                } else if bot != nil && store.jobStatusUnavailable {
                    Text("Status to confirm").foregroundStyle(Theme.muted)
                } else if let presence = bot?.presence, presence.state == "offline" {
                    Text(presence.tag.word).foregroundStyle(Theme.muted)
                } else {
                    Text(channel.previewLine ?? "").foregroundStyle(Theme.preview)
                }
            }
            .lineLimit(1, reservesSpace: true)
        } accessory: {
            HStack(spacing: 8) {
                MexericaProjectTag(projectId: bot?.mexericaProjectId)
                switch activity {
                case .waiting:
                    Image(systemName: "questionmark.circle").foregroundStyle(Theme.attention)
                case .working:
                    BotJobMark(state: .running)
                case .ready:
                    MexericaIcon("check", size: 18).foregroundStyle(Theme.success).accessibilityLabel("Unread posts")
                case .quiet:
                    EmptyView()
                }
            }
        }
    }
}

#Preview {
    @Previewable @State var newBot = false
    @Previewable @State var page = HomePage.agent
    NavigationStack {
        AgentPage(page: $page, openChat: .constant(nil), showNewBot: $newBot)
    }
    .environment(AgentStore(token: ""))
}

/// The reusable composer that starts a new chat for the selected team.
struct NewChatComposer: View {
    var autoFocus = false
    @Environment(AgentStore.self) private var store
    @Binding var openChat: AgentPage.OpenChat?
    @State private var draft = ""
    @State private var admissionError: String?
    @State private var failedSubmission: ComposerSubmission?
    @State private var focusRequest = 0

    private var draftTeam: String { store.selectedTeam?.id ?? "" }

    var body: some View {
        @Bindable var store = store
        ChatComposerBar(text: $draft, canSend: !store.selectedRuntimeUnavailable && !store.newModelSaving && store.credentialsReady, editRequest: $failedSubmission, mentions: draftTeam.isEmpty ? nil : MentionSource(
            teamId: draftTeam,
            devices: store.credentialCatalog?.scoped(to: .devices).allItems ?? [],
            pickDevice: { device in
                if !store.credentialSelection.contains(device) { store.credentialSelection.toggle(device) }
            },
            sessions: store.mentionableSessions(teamId: draftTeam, excluding: nil),
            refresh: {
                async let devices: () = store.loadCredentialOptions()
                await store.loadMentionableSessions(teamId: draftTeam)
                await devices
            }
        ), voiceTeamId: draftTeam.isEmpty ? nil : draftTeam, focusRequest: focusRequest, onSend: { submission in
            do {
                guard let session = store.newSession() else { throw SharedShareSession.Failure.workspace }
                endEditing()
                openChat = AgentPage.OpenChat(session: session, prompt: submission)
            } catch {
                failedSubmission = submission
                admissionError = error.localizedDescription
            }
        }) {
            ComposerControls(selection: $store.credentialSelection, mode: $store.permissionMode, session: nil)
        }
        .mexericaOfflineStrip(teamId: draftTeam)
        .task {
            guard autoFocus else { return }
            do { try await Task.sleep(for: .milliseconds(350)) } catch { return }
            focusRequest += 1
        }
        .onAppear {
            if draft.isEmpty { draft = ComposerDrafts.text(team: draftTeam, session: "new", identity: store.token) }
        }
        .onChange(of: store.selectedTeam?.id) { old, new in
            draft = ComposerDrafts.switchTeam(visible: draft, session: "new", from: old ?? "", to: new ?? "", identity: store.token)
        }
        .onChange(of: draft) { _, text in
            ComposerDrafts.set(text, team: draftTeam, session: "new", identity: store.token)
        }
        .alert("Couldn't send", isPresented: Binding(get: { admissionError != nil }, set: { if !$0 { admissionError = nil } })) {
            Button("OK", role: .cancel) { admissionError = nil }
        } message: { Text(admissionError ?? "") }
    }
}

/// Puts the list's keyboard away before a chat opens. UIKit remembers the
/// focus a pushed chat covered and hands it back when a back swipe starts,
/// raising a keyboard that lifts the chat's composer mid-swipe.
private func endEditing() {
    #if canImport(UIKit) && !NUPHOS_SHARE_EXTENSION
    UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
    #endif
}

/// Shown for a Box still coming up while the workspace has no runtime, in place of advice to
/// connect a computer. The store's poll re-reads both lists until a runtime is selectable,
/// which takes this view off screen.
private struct BoxStartingState: View {
    let label: String
    var body: some View {
        VStack(spacing: 16) {
            ProgressView().tint(Theme.muted)
            Text("\(label) is getting ready").font(.title3.weight(.semibold)).foregroundStyle(Theme.heading).multilineTextAlignment(.center)
            Text("It will show up here as soon as it is online. This can take a minute or two.").font(.callout).foregroundStyle(Theme.body).multilineTextAlignment(.center)
        }
        .padding(24).frame(maxWidth: 400).frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}
