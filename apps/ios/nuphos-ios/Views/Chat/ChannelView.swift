// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import SwiftUI

/// A chat: people and agents talking, as the desktop's `ChannelPane` shows it.
/// The conversation's transcript list keeps it at the latest post and docks
/// the composer; posts are bubbles, yours on the right.
struct ChannelView: View {
    @Bindable var channel: ChannelSession
    var topicPicker: AgentTopicButton? = nil

    @State private var options = BotOptionsPresenter()
    @State private var showingJobs = false
    @Environment(MexericaHome.self) private var home: MexericaHome?
    @Environment(AgentStore.self) private var store
    #if os(iOS) && !NUPHOS_SHARE_EXTENSION
    @Environment(AuthSession.self) private var auth
    #endif
    @Environment(\.openURL) private var openURL
    @Environment(\.horizontalSizeClass) private var sizeClass
    /// Opens a Task over this chat by its id and title: the Bot's own, or one it dispatched.
    var onboardingTarget: PushTarget? = nil
    var openTask: (String, String) -> Void = { _, _ in }
    /// After the viewer leaves the chat from its members.
    var onLeft: () -> Void = {}
    @State private var readableTaskBot: String?
    /// The Bot whose details show, opened from its name (#2983): this chat's own,
    /// or one of yours tapped in a group chat, on its post or among the members.
    @State private var shownBot: ChatSession?
    @State private var editingBot: ChatSession?
    /// A Bot tapped among the members: its details open once they have closed.
    @State private var memberBot: String?
    @State private var botSession: ChatSession?
    #if os(iOS) && !NUPHOS_SHARE_EXTENSION
    @State private var liveCallControl = BotDirectCallControl()
    #endif
    @State private var mentionable: (scope: [String], people: [TeamMember])?
    private var mentionScope: [String] { [channel.teamId, channel.channelId, channel.viewerId ?? ""] }
    @State private var editedDraft = MexericaComposerDraft()
    private var draftScope: DraftPhotos.Scope {
        DraftPhotos.shared.scope(identity: store.token, team: channel.teamId, conversation: channel.channelId)
    }
    @State private var moderation = ModerationState()
    /// The agents typing: those in a turn, as of the last read of this chat. See `inTurn`.
    @State private var typing: [ChannelAgent] = []
    /// Raises the keyboard when a reply is chosen.
    @State private var replyFocus = 0
    /// The post a quote was tapped for: scrolled to and flashed.
    @State private var jump: TranscriptJump?
    /// Mexerica (MEP-1743): the post a search asked to open at.
    @State private var reveal = MessageReveal()
    @State private var flashed: String?
    /// The Bot's desktop, opened from the header as its Task page opens it.
    @State private var desktop: DesktopSession?
    /// The Bot whose agent is being switched, from the offline strip.
    @State private var switchingBot: ChatSession?
    @State private var openCard: ToolCard?
    @State private var openPage: PageCardModel?
    /// A to-do, Inbox card or Trigger a post named, open over the chat (#6602).
    @State private var shownEntity: ResolvedEntity?
    @State private var switchError: String?
    private var botPresenceState: String? {
        channel.agents.first { $0.sessionId == channel.botId }?.presence?.state
    }

    private var pausedBox: AgentDevice? {
        guard botPresenceState != "online", botPresenceState != "busy" else { return nil }
        guard owns(channel.botId), store.selectedTeam?.id == channel.teamId,
              let runtimeId = botSession?.runtimeId,
              let deviceId = store.runtimes.first(where: { $0.id == runtimeId })?.local?.deviceId else { return nil }
        return store.agentDevices.first {
            $0.deviceId == deviceId && NewBox.resumable(state: $0.box?.state ?? "", access: $0.access)
        }
    }

    /// Only an agent's owner can move it to another agent.
    private func owns(_ agentId: String?) -> Bool {
        guard let viewerId = channel.viewerId else { return false }
        return channel.agents.contains { $0.sessionId == agentId && $0.ownerId == viewerId }
    }

    private var canOpenTask: Bool {
        guard let bot = channel.botId else { return false }
        return owns(bot) || readableTaskBot == bot
    }

    private var botNeedingTaskRead: String? {
        guard channel.loaded, channel.loadError == nil, let bot = channel.botId, !owns(bot) else { return nil }
        return bot
    }

    #if os(iOS) && !NUPHOS_SHARE_EXTENSION
    private var liveCallBot: ChatSession? {
        guard let botSession, let token = auth.token, !token.isEmpty, let viewer = auth.user?.id else { return nil }
        let currentSignIn = token == store.token && channel.matchesSignIn(token) && botSession.matchesSignIn(token)
            && viewer == channel.viewerId && viewer == botSession.userId
        guard BotDirectCall.allows(channelID: channel.channelId, directBotID: channel.botId, sessionID: botSession.sessionId,
                                   channelTeamID: channel.teamId, sessionTeamID: botSession.teamId, activeTeamID: store.selectedTeam?.id,
                                   currentSignIn: currentSignIn, consent: auth.aiConsentAccepted, ownsChannelBot: owns(channel.botId),
                                   channelWritable: channel.loaded && channel.loadError == nil && !channel.readOnly,
                                   botWritable: botSession.isBot && botSession.ownsChat && !botSession.fromDevice && botSession.loadError == nil)
        else { return nil }
        return botSession
    }
    #endif

    /// The Bot this is the 1:1 chat of, when its owner can open its desktop now.
    private var desktopBot: String? { channel.botId.flatMap { canOpenDesktop(of: $0) ? $0 : nil } }

    private func canOpenDesktop(of bot: String) -> Bool {
        store.conversations.first(where: { $0.sessionId == bot })?.ownsChat == true
            && store.observations.value(team: channel.teamId, session: bot)?.canOpenDesktop == true
    }

    /// A turn in the Bot's own job can be working without answering this chat.
    private var answeringHere: Bool {
        !inTurn.isEmpty || !typing.isEmpty
    }

    private var botStatus: (text: String, color: Color)? {
        guard let id = channel.botId else { return nil }
        if channel.wakingPostId != nil { return (String(localized: "Starting computer…"), Theme.attention) }
        if pausedBox != nil { return (String(localized: "Paused"), Theme.attention) }
        if !channel.loaded && channel.loadError == nil { return (String(localized: "Loading…"), Theme.muted) }
        if channel.loadError != nil || store.jobStatusUnavailable {
            return (String(localized: "Status to confirm"), Theme.muted)
        }
        let bot = store.historyById[id] ?? store.botsById[id]
        let status = bot.map(store.jobState)
        let presence = channel.agents.first(where: { $0.sessionId == id })?.presence ?? bot?.presence
        if presence?.state == "offline", let presence { return (presence.tag.word, Theme.attention) }
        if status == .waiting || !channel.questions.list.isEmpty || !channel.approvals.list.isEmpty {
            return (String(localized: "Waiting for you"), Theme.attention)
        }
        if answeringHere { return (String(localized: "Answering…"), Theme.link) }
        if status == .paused { return (String(localized: "Paused"), Theme.attention) }
        if presence?.state == "busy" || botWorking || status == .running {
            return (String(localized: "Working…"), Theme.link)
        }
        if let presence { return (presence.tag.word, presence.state == "online" ? Theme.success : Theme.muted) }
        if status == .finished { return (String(localized: "Idle"), Theme.muted) }
        return (String(localized: "Status to confirm"), Theme.muted)
    }

    @ViewBuilder
    private var progress: some View {
        if let id = channel.botId, canOpenTask, channel.teamId == store.selectedTeam?.id {
            VStack(spacing: 0) {
                BotWorkStrip(botId: id, teamId: channel.teamId, showJobs: $showingJobs) { open($0, title: $1) }
                if owns(id), channel.loaded, channel.loadError == nil {
                    ConversationSteps(teamId: channel.teamId, sessionId: channel.channelId,
                                      isChannel: true, running: answeringHere && !store.jobStatusUnavailable && channel.questions.list.isEmpty,
                                      lastMessageId: channel.sending.last?.id ?? channel.stored.last?.id)
                }
            }
        }
    }

    private var hasOptions: Bool {
        channel.botId != nil && channel.loaded && channel.loadError == nil && channel.teamId == store.selectedTeam?.id
    }

    private func transcriptRow(_ row: ChatRow) -> AnyView {
        AnyView(rowView(row)
            .overlay(MessageRevealMark(reveal: reveal, row: row.id))
            .padding(.horizontal, 16)
            .padding(.bottom, channel.botId == nil ? 12 : 16)
            .readableWidth())
    }

    private var optionsGesture: (() -> Void)? {
        guard hasOptions else { return nil }
        return { openOptions() }
    }

    private func openOptions() {
        guard hasOptions else { return }
        options.open(channel.channelId)
    }

    private var choices: [BotOption] {
        guard hasOptions, let bot = channel.botId else { return [] }
        let section = String(localized: "Open")
        var items: [BotOption] = []
        if canOpenTask {
            let jobs = store.jobs(forBot: bot)
            if !jobs.isEmpty {
                items.append(.init(id: "jobs", title: String(localized: "Tasks"), symbol: "checklist",
                                   count: store.jobStatusUnavailable ? nil : jobs.count, section: section))
            }
            if let projects = home?.projects, projects.teamId == channel.teamId, projects.available {
                items.append(.init(id: "projects", title: String(localized: "Projects"), symbol: "folder",
                                   count: projects.projects.count, section: section))
            }
            items.append(.init(id: "task", title: String(localized: "Task"), symbol: "clipboard", section: section))
        }
        if desktopBot != nil {
            items.append(.init(id: "desktop", title: String(localized: "Desktop"), symbol: "desktopcomputer", section: section))
        }
        if botSession != nil {
            items.append(.init(id: "details", title: String(localized: "Settings"), symbol: "gearshape",
                               section: String(localized: "Conversation")))
        }
        return items
    }

    private func choose(_ action: String) {
        guard hasOptions, let bot = channel.botId else { return }
        switch action {
        case "jobs" where canOpenTask: showingJobs = true
        case "projects" where canOpenTask: home?.projectsRoute = .list
        case "task" where canOpenTask: open(bot, title: channel.title)
        case "desktop" where desktopBot == bot:
            desktop = DesktopSession(teamId: channel.teamId, sessionId: bot, token: store.token)
        case "details": openDetails()
        default: break
        }
    }

    @State private var membersOpen = false

    /// A Bot's chat opens its details; a group chat lists its Bots.
    private func openDetails() {
        if channel.botId != nil { shownBot = botSession } else { membersOpen = channel.loaded }
    }

    /// A Bot in this chat opens its details from its name; its Task and settings
    /// stay with its owner.
    private func openBot(_ id: String) -> () -> Void {
        { shownBot = id == channel.botId ? botSession : session(of: id, title: channel.agents.first { $0.sessionId == id }?.title ?? "") }
    }

    /// From the Bot's row when the list has it, so its details show what it runs
    /// before the Bot's own read lands, and if that read fails.
    private func session(of id: String, title: String) -> ChatSession {
        store.bots.first { $0.sessionId == id }.map(store.session(for:))
            ?? store.session(sessionId: id, title: title, teamId: channel.teamId)
    }

    /// Open settings for the selected Bot, with its work and files further down.
    private func details(of bot: ChatSession) -> some View {
        let agent = channel.agents.first { $0.sessionId == bot.sessionId }
        let title = agent?.title ?? channel.title
        let faces = agent.map { [ChatFace(id: $0.sessionId, name: $0.title, avatarURL: nil,
                                          agent: .init(avatar: $0.avatar, avatarBackground: $0.avatarBackground, provider: $0.provider))] } ?? channel.faces
        let openable = bot.sessionId == channel.botId ? canOpenTask : owns(bot.sessionId)
        let lead = VStack(spacing: 16) {
            BotDetailsCard(faces: faces, title: title, openTask: openable ? { open(bot.sessionId, title: title) } : nil,
                           openDesktop: canOpenDesktop(of: bot.sessionId) ? {
                               shownBot = nil
                               desktop = DesktopSession(teamId: channel.teamId, sessionId: bot.sessionId, token: store.token)
                           } : nil,
                           edit: bot.ownsChat ? { editingBot = bot } : nil)
            // Mexerica: each card below brings its own space, so one that shows nothing leaves no gap.
            VStack(spacing: 0) {
                BotRuntimeCard(bot: bot) { runtime in
                    Task {
                        do { try await bot.move(to: runtime); await store.reload() }
                        catch { switchError = error.localizedDescription }
                    }
                }
                BotAccessCard(bot: bot).padding(.top, Theme.Space.medium)
                MexericaWhatsappCard(bot: bot)
                PlanStatusCard(bot: bot)
                BotToolsCard(bot: bot)
                BotInterviewCard(bot: bot, name: title)
                BotInitiativeCard(bot: bot)
            }
        }
        return AgentSummaryPanel(session: bot, close: { shownBot = nil }, archive: {}, lead: AnyView(lead)) { task in
            open(task.sessionId, title: task.displayTitle)
        }
        .environment(store)
        .sheet(isPresented: Binding(get: { editingBot != nil }, set: { if !$0 { editingBot = nil } })) {
            let row = store.bots.first { $0.sessionId == bot.sessionId }
            EditBotSheet(title: title, avatar: row?.avatar ?? agent?.avatar ?? "", background: row?.avatarBackground ?? agent?.avatarBackground,
                         instructions: row?.instructions,
                         apiBase: NuphosAPI.baseURL(for: store.token),
                         uploadPhoto: { try await store.uploadBotPhoto(bot.sessionId, teamId: bot.teamId, image: $0) },
                         versions: InstructionVersionsAPI(token: store.token, teamId: bot.teamId, botId: bot.sessionId),
                         onRestored: { _ in Task { await store.reload(afterChange: true) } }) { name, face, text in
                try await store.saveBot(bot.sessionId, title: name, face: face, instructions: text)
            }
        }
    }

    /// Opens a Task over this chat, so Back returns here.
    private func open(_ task: String, title: String) {
        shownBot = nil
        openTask(task, title)
    }

    private var rows: [ChatRow] {
        ChannelPost.items(posts: channel.posts, events: channel.events, typing: typing,
                          questions: channel.questions.list, cards: cards, fallback: fallbackBot,
                          replyFailures: channel.showsReplyFailures, approvals: botSession == nil ? [] : channel.approvals.list,
                          waitsForMemory: channel.loaded && channel.botId.flatMap { store.observations.value(team: channel.teamId, session: $0) }?.waitsForMemory == true)
            .map { ChatRow.channel(id: $0.id, item: $0.item) }
    }

    /// Compact fallback indicator when this 1:1 Bot's main Task or a sub-Task runs
    /// and the chat renders no other in-progress indicator.
    private var fallbackBot: ChannelAgent? {
        guard channel.loaded, channel.loadError == nil, let botId = channel.botId else { return nil }
        let team = channel.teamId
        let botRow = store.botsById[botId] ?? store.historyById[botId]
        let botObs = store.observations.value(team: team, session: botId)
        guard !store.jobStatusUnavailable else { return nil }
        // Delegated work has its own navigable status. Only fall back for the Bot's own turn.
        let descendants = canOpenTask ? [] : store.jobs(forBot: botId)
        let show = BotChatFallback.shouldShow(
            botId: botId,
            channelId: channel.channelId,
            botRow: botRow,
            botObservation: botObs,
            botPresenceState: botPresenceState,
            descendants: descendants,
            observationOf: { store.observations.value(team: $0.teamId ?? team, session: $0.sessionId) },
            indicatorOf: { store.indicator(for: $0, team: $0.teamId ?? team) },
            hasLiveTyping: !typing.isEmpty || !inTurn.isEmpty,
            hasBottomRunningTaskCard: BotChatFallback.hasBottomRunningTaskCard(posts: channel.posts, entities: channel.entities),
            isWaking: channel.wakingPostId != nil || channel.wakeFailed
        )
        return show ? (channel.agents.first { $0.sessionId == botId } ?? botRow.map {
            ChannelAgent(sessionId: botId, title: $0.displayTitle, ownerId: "",
                         provider: $0.agentRuntime, avatar: $0.avatar,
                         avatarBackground: $0.avatarBackground)
        }) : nil
    }

    /// What the Bot made in its own conversation, which its posts here never carry (#5272).
    /// Only for a viewer who may open that conversation, as the Task entry is.
    private var cards: [(at: Date, card: ToolCard)] {
        guard canOpenTask, let botSession else { return [] }
        return botSession.messages.flatMap { message in
            message.parts.compactMap { part -> (at: Date, card: ToolCard)? in
                guard case .tool(let tool) = part, let card = ToolCard(tool) else { return nil }
                let at = tool.completedAt.map { Date(timeIntervalSince1970: $0 / 1000) } ?? message.createdAt ?? .distantPast
                return (at, card)
            }
        }
    }

    /// The chat's agents in a turn that answers this chat, as far as this device
    /// has seen their runtimes. A turn about anything else, such as a direct
    /// message in the agent's own conversation, shows no line here.
    /// Seen from the conversation list's poll, not this chat's, so it only
    /// takes effect (`typing`) after a read of the chat that started later. An
    /// agent posts before its turn ends, so its reply and the end of its dots
    /// arrive in the same update, never the dots' end first. A post during the
    /// turn shows above the line: the agent is still working. A turn held on a
    /// question or a tool approval shows none: its card answers it.
    private var inTurn: [ChannelAgent] {
        channel.agents.filter { agent in
            agent.typing(in: channel.channelId, own: store.observations.value(team: channel.teamId, session: agent.sessionId))
        }
    }

    /// Any of its turns, about this chat or not: a rewind waits for all of them.
    private var botWorking: Bool {
        channel.agents.contains { store.observations.value(team: channel.teamId, session: $0.sessionId)?.turnActive == true }
    }

    var body: some View {
        // Wide, the Bot's details sit beside the live chat, closed by their ✕;
        // compact, they come up as a sheet.
        HStack(spacing: 0) {
            transcript
                .safeAreaInset(edge: .top, spacing: 0) { progress.background(Theme.chatCanvas) }
                .botOptions(options, source: channel.channelId, title: channel.title, items: choices, perform: choose)
                #if os(iOS) && !NUPHOS_SHARE_EXTENSION
                .mexericaLiveCallStrip(liveCallBot)
                #endif
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(Theme.chatCanvas)
            if sizeClass == .regular, let shownBot {
                Divider()
                details(of: shownBot).frame(width: 340)
            }
        }
            #if os(iOS) && !NUPHOS_SHARE_EXTENSION
            .background {
                if let botSession = liveCallBot {
                    BotDirectCallSource { offer in
                        guard liveCallBot === botSession else { return }
                        liveCallControl.receive(offer, from: botSession)
                    }
                    .mexericaLiveCall(botSession)
                    .id(ObjectIdentifier(botSession))
                    .onDisappear { liveCallControl.remove(botSession) }
                }
            }
            #endif
            .sheet(isPresented: Binding(get: { sizeClass != .regular && shownBot != nil }, set: { if !$0 { shownBot = nil } })) {
                if let shownBot {
                    details(of: shownBot).presentationDetents([.large]).presentationDragIndicator(.visible)
                }
            }
            .navigationTitle(channel.title)
            .moderation(moderation, api: ModerationAPI(token: store.token, base: NuphosAPI.baseURL(for: store.token)),
                        teamId: channel.teamId, directId: channel.channelId)
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            .keepsNavigationBar()
            #endif
            .toolbar {
                ToolbarItem(placement: .principal) { header }
                    .sharedBackgroundHidden()
                if let row = store.channels.first(where: { $0.sessionId == channel.channelId }) {
                    ToolbarItem(placement: .topBarTrailing) { pinButton(row) }
                }
                if (channel.botId != nil && canOpenTask) || desktopBot != nil || moderation.direct != nil {
                    ToolbarItem(placement: .topBarTrailing) { more }
                }
            }
            .onChange(of: channel.botId, initial: true) { _, bot in
                // Made before the details open: a sheet shown in the same update that
                // sets what its content reads comes up empty.
                botSession = bot.map { session(of: $0, title: channel.title) }
            }
            .task(id: botNeedingTaskRead) {
                readableTaskBot = nil
                guard let bot = botNeedingTaskRead else { return }
                // Channel membership alone does not grant session access.
                let detail = try? await NuphosAPI.conversationDetail(token: store.token, teamId: channel.teamId, sessionId: bot, tail: 1, displayed: false)
                guard !Task.isCancelled, botNeedingTaskRead == bot, detail != nil else { return }
                readableTaskBot = bot
            }
            .task(id: botPresenceState) {
                guard channel.botId != nil, botPresenceState != nil else { return }
                await store.loadRuntimes()
                await store.loadAgentDevices(metrics: false)
            }
            .desktop($desktop)
            .sheet(isPresented: $membersOpen, onDismiss: {
                // One sheet at a time: a Bot tapped among the members opens once they have gone.
                if let id = memberBot { memberBot = nil; openBot(id)() }
            }) {
                // Tall enough for every row, with the chat still showing above it.
                let scope = draftScope
                ChannelMembersSheet(channel: channel, onLeft: {
                    guard DraftPhotos.shared.isCurrent(scope) else { return }
                    DraftPhotos.shared.discard(scope)
                    ComposerDrafts.set("", team: scope.team, session: scope.conversation, identity: scope.identity)
                    onLeft()
                }, onOpenBot: { memberBot = $0 })
                    .presentationDetents([.fraction(0.85), .large])
            }
            .sheet(isPresented: Binding(get: { switchingBot != nil }, set: { if !$0 { switchingBot = nil } })) {
                RuntimePickerSheet(session: switchingBot) { runtime in
                    guard let bot = switchingBot else { return }
                    Task {
                        do { try await bot.move(to: runtime); switchingBot = nil; await store.reload() }
                        catch { switchError = error.localizedDescription }
                    }
                }
            }
            .fullScreenCover(item: $openCard) { ToolCardPanel(card: $0) }
            .pageCardSheet($openPage)
            .sheet(isPresented: Binding(get: { shownEntity != nil }, set: { if !$0 { shownEntity = nil } })) {
                if let entity = shownEntity {
                    if entity.kind == .trigger, let bot = entity.target?.sessionId {
                        ConversationTriggers(teamId: channel.teamId, sessionId: bot, token: store.token, opening: entity.id)
                    } else {
                        EntitySheet(entity: entity, token: store.token, teamId: channel.teamId) { open($0, title: "") }
                            .presentationDetents([.medium, .large])
                    }
                }
            }
            .alert("Couldn't switch runtime", isPresented: Binding(
                get: { switchError != nil }, set: { if !$0 { switchError = nil } })) {
                Button("OK") { switchError = nil }
            } message: {
                Text(switchError ?? "")
            }
            .onAppear {
                Analytics.shared.screen("channel", teamID: channel.teamId)
            }
            .onChange(of: inTurn.map(\.id), initial: true) {
                guard inTurn.map(\.id) != typing.map(\.id) else { return }
                // Not the view's own task: SwiftUI can cancel those while the
                // view stays on screen (#1440), which would leave the dots stale.
                Task { await channel.turnPauses.read() }
                Task {
                    await channel.refresh(force: true)
                    typing = inTurn
                }
            }
            .onChange(of: channel.loaded ? channel.posts.count : -1, initial: true) { showPendingPost() }
            // The Bot posts after its turn's work, so a new post is when a new card may exist.
            .onChange(of: channel.loaded ? channel.posts.count : nil) { previous, _ in
                if previous != nil, canOpenTask, let botSession, botSession.sessionId == channel.botId {
                    Task { await botSession.load() }
                }
            }
            .rewindDialogs(channel.rewinder)
            .onChange(of: botWorking, initial: true) { channel.botWorking = botWorking }
            .alert("Couldn't send the message", isPresented: Binding(
                get: { channel.sendError != nil }, set: { if !$0 { channel.sendError = nil } })) {
                Button("OK") { channel.sendError = nil }
            } message: {
                Text(channel.sendError ?? "")
            }
            .onChange(of: channel.reactions.failure) { _, failure in
                guard let failure else { return }
                channel.notice = failure
                channel.reactions.failure = nil
            }
            .overlay(alignment: .top) {
                if let notice = channel.notice {
                    Text(notice)
                        .font(.subheadline)
                        .foregroundStyle(Theme.heading)
                        .multilineTextAlignment(.center)
                        .padding(.horizontal, 16).padding(.vertical, 10)
                        .glass(in: Capsule())
                        .padding(.horizontal, 16).padding(.top, 8)
                        .accessibilityIdentifier("channel.notice")
                        .task { try? await Task.sleep(for: .seconds(5)); channel.notice = nil }
                }
            }
            #if DEBUG
            // `-channel-send "<text>"`: a post a few seconds after opening, to see it arrive.
            .task {
                let args = CommandLine.arguments
                guard let i = args.firstIndex(of: "-channel-send"), i + 1 < args.count else { return }
                try? await Task.sleep(for: .seconds(4))
                channel.send(ComposerSubmission(text: args[i + 1], attachments: []))
            }
            #endif
    }

    private var headerFaces: [ChatFace] {
        store.channels.first(where: { $0.sessionId == channel.channelId })?.faces ?? channel.faces
    }

    /// The avatar, name and live status are one target for settings or group members.
    private var header: some View {
        Button(action: openDetails) {
            HStack(spacing: 8) {
                ChatIcon(faces: headerFaces, title: channel.title, size: 32, groupPhoto: channel.groupPhoto)
                VStack(alignment: .leading, spacing: 0) {
                    Text(channel.title)
                        .font(Theme.Text.body.weight(.semibold))
                        .foregroundStyle(Theme.heading)
                        .lineLimit(1)
                    if let botStatus {
                        Text(botStatus.text)
                            .font(.caption)
                            .foregroundStyle(botStatus.color)
                            .lineLimit(1)
                            .accessibilityIdentifier("bot.status")
                    }
                }
            }
            .frame(minHeight: 44)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(channel.botId != nil ? botSession == nil : !channel.loaded)
        .accessibilityHint(channel.botId != nil ? Text("Settings") : Text(""))
        .accessibilityIdentifier("bot-details-entry")
    }

    /// The Bot's Task, where its runtime and model are switched, and its desktop.
    private var more: some View {
        Menu {
            if let bot = channel.botId, canOpenTask {
                Button { open(bot, title: channel.title) } label: { Label("Task", image: "lucide-clipboard-list") }
            }
            if let bot = desktopBot {
                Button {
                    desktop = DesktopSession(teamId: channel.teamId, sessionId: bot, token: store.token)
                } label: { Label("Desktop", image: "lucide-monitor") }
            }
            if let direct = moderation.direct {
                if moderation.features.reports {
                    Button("Report member") { moderation.report(.member(direct.memberId)) }
                }
                Button(direct.blocked ? "Unblock member" : "Block member", role: direct.blocked ? nil : .destructive) {
                    moderation.prompt = .block(!direct.blocked)
                }
                .accessibilityIdentifier("moderation.block")
            }
        } label: {
            Label("More", image: "lucide-ellipsis")
        }
        .accessibilityIdentifier("chat.more")
    }

    @ViewBuilder
    private var placeholder: some View {
        if !channel.loaded {
            ProgressView().tint(Theme.muted)
        } else if let error = channel.loadError {
            ContentUnavailableView("Couldn't load this chat", image: "lucide-message-circle-warning", description: Text(error))
        } else if rows.isEmpty {
            // Only a truly empty chat: a Bot already typing, an event or a question has started it.
            VStack(alignment: .leading, spacing: 12) {
                HStack(spacing: 12) {
                    ChatIcon(faces: channel.faces, title: channel.title, size: 44)
                    Text(channel.title)
                        .font(.title3.weight(.semibold))
                        .foregroundStyle(Theme.heading)
                        .lineLimit(3)
                }
                Group {
                    if channel.botId != nil {
                        Text("What do you need today?")
                            .font(Theme.Text.body)
                        // The Bot's earlier work is in its Task, not in this chat.
                        if let bot = channel.botId, canOpenTask,
                           store.bots.first(where: { $0.sessionId == bot })?.messageCount ?? 0 > 0 {
                            Button { open(bot, title: channel.title) } label: {
                                HStack(spacing: 8) {
                                    Label("See earlier messages with \(channel.title)", image: "lucide-clipboard-list")
                                    Spacer(minLength: 8)
                                    LucideIcon(systemName: "chevron.right")
                                }
                                .frame(minHeight: 44)
                                .contentShape(Rectangle())
                            }
                            .accessibilityIdentifier("chat.empty.history")
                        }
                    } else {
                        Text("Everyone here sees each message and decides for themselves whether to reply, as in any group chat.")
                    }
                }
                .font(Theme.Text.secondary)
                .foregroundStyle(Theme.body)
            }
            .accessibilityElement(children: .contain)
            .accessibilityIdentifier("chat.empty")
            .padding(24)
            // Centered, as the other placeholders: the list runs under the navigation bar.
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        }
    }

    private var canSend: Bool {
        channel.loaded && !channel.readOnly && channel.wakingPostId == nil && !channel.wakeFailed && moderation.direct?.blocked != true
    }

    private var composer: some View {
        let scope = draftScope
        return VStack(spacing: 6) {
            KeptChatNote(shown: channel.showsOnlyWords)
            TurnPauseSlot(pauses: channel.turnPauses, namesBot: channel.botId == nil)
            if pausedBox == nil, channel.wakingPostId == nil, !channel.wakeFailed,
               channel.botId == nil || !owns(channel.botId) || store.agentDevicesLoaded || store.agentDevicesError,
               let away = BotPresence.offlineStrip(channel.agents, botId: channel.botId) {
                HintRow(text: away,
                        onSwitchRuntime: owns(channel.botId) && botSession != nil ? { switchingBot = botSession } : nil)
                    .padding(.horizontal, 16)
            }
            if moderation.direct?.blocked == true {
                Text("Direct contact is blocked in this team.").foregroundStyle(Theme.muted)
                    .font(Theme.Text.secondary).padding(.horizontal, 16)
            } else if let reply = channel.replying {
                ReplyChip(reply: reply) { channel.replying = nil }
            }
            ChatComposerBar(
                text: Binding(
                    get: { editedDraft.text(in: scope) },
                    set: { editedDraft.set($0, in: scope) }),
                canSend: canSend,
                photoDraftScope: scope,
                keptDraft: scope,
                maySendPreparedDraft: { _ in canSend },
                editRequest: $channel.unsent,
                replies: replyChat,
                // `@` offers participants, then the chat's own agents, by name, then the viewer's other Bots and tasks, as their links.
                mentions: MentionSource(
                    teamId: channel.teamId,
                    people: mentionable?.scope == mentionScope ? mentionable?.people : nil,
                    sessions: SessionMention.offered(channel.agents,
                                                     then: store.mentionableSessions(teamId: channel.teamId, excluding: channel.botId),
                                                     excluding: channel.botId),
                    chatAgentIds: Set(channel.agents.map(\.sessionId)),
                    refresh: {
                        let scope = mentionScope
                        async let sessions: Void = store.loadMentionableSessions(teamId: channel.teamId)
                        let people = (try? await listMentionable()) ?? []
                        if !Task.isCancelled, scope == mentionScope { mentionable = (scope, people) }
                        await sessions
                    }
                ),
                voiceTeamId: channel.teamId,
                compactChat: channel.channelId,
                recipient: channel.title,
                focusRequest: replyFocus,
                onSend: { submission in
                    let box = pausedBox != nil ? botSession?.runtimeId.map { ChannelSession.BoxWake(runtimeId: $0) } : nil
                    channel.send(submission, waking: box)
                },
                controls: { EmptyView() }
            )
            .id(scope)
            .id(mentionScope)
            #if os(iOS) && !NUPHOS_SHARE_EXTENSION
            .environment(\.mexericaLiveCall, liveCallControl.entry { liveCallBot })
            #endif
        }
    }

    private func listMentionable() async throws -> [TeamMember] {
        guard let viewer = channel.viewerId else { return [] }
        let participants = try await channel.access("GET").participants
        guard participants.contains(where: { $0.id != viewer && $0.removed != true && $0.deactivated != true }) else { return [] }
        let members = try await channel.teamMembers()
        guard channel.viewerId == viewer else { return [] }
        return SessionMention.people(members, in: participants, excluding: viewer)
    }

    /// The same pin as in the list: it puts the chat among the squares over it.
    private func pinButton(_ row: AgentConversation) -> some View {
        let pinned = store.isPinned(row)
        return Button { Task { await store.setPinned(!pinned, row) } } label: {
            LucideIcon("pin").foregroundStyle(pinned ? Theme.link : Theme.heading)
        }
        .accessibilityLabel(pinned ? "Unpin" : "Pin")
        .accessibilityIdentifier("chat.pin")
    }

    /// Mexerica (MEP-1770): what else waits for the person comes before suggested replies.
    private var replyChat: ReplyChat? {
        guard let bot = channel.botId, owns(bot), channel.agents.count == 1 else { return nil }
        let runtime = store.observations.value(team: channel.teamId, session: bot)
        let last = channel.posts.last.flatMap { $0.isRecord || $0.sending ? nil : $0 }
        return ReplyChat(
            teamId: channel.teamId, channelId: channel.channelId, loaded: channel.loaded && channel.loadError == nil,
            newest: last.flatMap { ReplyAsks.answerable(id: $0.id, fromBot: $0.isAgent, sentAt: $0.sentAt) },
            free: !channel.readOnly && channel.replying == nil && channel.questions.list.isEmpty && runtime?.holdsRequest != true,
            working: !typing.isEmpty || !inTurn.isEmpty || fallbackBot != nil || runtime?.turnActive == true
        )
    }

    private func reply(to post: ChannelPost) {
        channel.replying = post.asReply
        replyFocus += 1
    }

    /// Scrolls to a quoted post, if it is loaded, and flashes it.
    private func show(_ reply: ChannelReply) {
        if let id = reply.id { show(post: id) }
    }

    /// Opened from a wake-up's line: once the chat has loaded, it goes to the post that
    /// line named. A post no longer loaded leaves it at its latest post.
    private func showPendingPost() {
        guard channel.loaded, let id = ChannelPostJump.pending.removeValue(forKey: channel.channelId) else { return }
        show(post: id)
    }

    private func show(post id: String) {
        guard channel.posts.contains(where: { $0.id == id }) else { return }
        jump = TranscriptJump(rowID: "post.\(id)")
        flashed = id
        Task {
            try? await Task.sleep(for: .milliseconds(900))
            if flashed == id { flashed = nil }
        }
    }

    @ViewBuilder
    private var transcript: some View {
        #if os(iOS)
        TranscriptList(rows: channel.loaded && channel.loadError == nil ? rows : [], submittedRowID: channel.lastSubmittedRowID,
                       sessionID: channel.channelId,
                       composer: AnyView(onboardingComposer.environment(store).readableWidth()), placeholder: AnyView(placeholder),
                       animatesArrivals: channel.animatesArrivals, softTopEdge: true, jump: jump, swipeAction: replyAction,
                       optionsAction: optionsGesture, rowContent: transcriptRow)
        .ignoresSafeArea(.all, edges: .bottom)
        .ignoresSafeArea(.container, edges: .top)
        .mexericaMessageReveal(reveal, sessionId: channel.channelId, ready: channel.loaded && channel.fresh && channel.loadError == nil,
                               reach: channel.reach) { target in
            let row = rows.row(of: target)
            if let row { jump = TranscriptJump(rowID: row, direct: true) }
            return row
        }
        #else
        ScrollView {
            LazyVStack(spacing: 12) { ForEach(rows) { rowView($0) } }.padding(16)
        }
        .defaultScrollAnchor(.bottom)
        .safeAreaInset(edge: .bottom) { composer }
        #endif
    }

    #if os(iOS)
    private var onboardingComposer: some View {
        VStack(spacing: 0) {
            if hasOptions {
                HStack(spacing: 2) {
                    BotOptionsButton(open: openOptions)
                    topicPicker
                }
                .frame(maxWidth: .infinity)
            }
            if let target = onboardingTarget, !target.onboardingConnectorKeys.isEmpty, channel.loaded, channel.loadError == nil {
                OnboardingConnectorActions(target: target, channel: channel)
            }
            composer
        }
    }
    #endif

    /// Swiping a post right replies to it, where the viewer can post.
    private func replyAction(_ row: ChatRow) -> (() -> Void)? {
        guard case .channel(_, .post(let post, _)) = row, !channel.readOnly, !post.sending,
              moderation.direct?.blocked != true else { return nil }
        return { reply(to: post) }
    }

    @ViewBuilder
    private func rowView(_ row: ChatRow) -> some View {
        if case .channel(_, let item) = row {
            switch item {
            case .time(let date):
                TimestampLabel(date: date)
            case .post(let post, let first):
                let mine = post.isMine(viewerId: channel.viewerId)
                let report = mine || post.isRecord || post.sending ? nil : moderation.messages(
                    channel.channelId, post.id, member: post.isAgent || post.removed ? nil : post.senderId
                )
                VStack(spacing: 6) {
                    if channel.wakingPostId == post.id || (channel.wakeFailed && channel.lastSubmittedRowID == "post.\(post.id)") {
                        HStack(spacing: 8) {
                            if channel.wakeFailed {
                                Text("Couldn’t wake the computer.")
                                Button("Retry") { channel.retryBoxWake() }
                            } else {
                                ProgressView().controlSize(.small)
                                Text("Starting computer…")
                            }
                        }
                        .font(Theme.Text.caption)
                        .foregroundStyle(Theme.muted)
                        .frame(maxWidth: .infinity, alignment: .trailing)
                    }
                    // A Bot's 1:1 chat names nobody: the header already says who answers.
                    ChannelPostRow(post: post, first: first && post.senderId != channel.botId, mine: mine,
                                   upload: channel.sendingUploads[post.id], channel: channel,
                                   onLink: open(link:),
                                   onOpenBot: post.isAgent ? openBot(post.senderId) : nil,
                                   flashed: flashed == post.id,
                                   onReply: channel.readOnly || post.sending || moderation.direct?.blocked == true ? nil : { reply(to: post) },
                                   onQuote: show, report: report)
                }
            case .paused(let text):
                PausedLine(text: text)
            case .answeredInInbox(let post):
                let mine = post.isMine(viewerId: channel.viewerId)
                HStack(spacing: 4) {
                    LucideIcon("inbox", size: 10)
                    Text("Answered in Inbox")
                }
                .font(.caption2)
                .foregroundStyle(Theme.faint)
                .padding(.horizontal, 4)
                .frame(maxWidth: .infinity, alignment: mine ? .trailing : .leading)
                // Tucked under the answer it follows, inside that row's bottom spacing.
                .padding(.top, -8)
                .accessibilityElement(children: .combine)
                .accessibilityIdentifier("channel.answeredInInbox")
            case .record(let text):
                Text(text)
                    .font(Theme.Text.caption)
                    .foregroundStyle(Theme.muted)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal, 12)
                    .accessibilityIdentifier("channel.decisionRecord")
            case .replyFailed(let reason):
                HintRow(text: reason.text, isError: true, onRetry: channel.readOnly || channel.resendable == nil ? nil : { channel.retryReplyFailure() })
                    .padding(.horizontal, 12)
                    .accessibilityIdentifier("channel.replyFailed")
            case .memoryWait:
                HintRow(text: AgentChatAPI.QueueHold(until: nil, memory: true).notice())
                    .padding(.horizontal, 12)
                    .accessibilityIdentifier("channel.memoryWait")
            case .typing(let agents, let fallback):
                TypingRow(agents: agents, teamId: channel.teamId, fallback: fallback)
            case .card(let card):
                ToolCardView(card: card, page: BotPage(card.id, in: botSession?.messages ?? [], teamId: channel.teamId), onPage: { openPage = $0 }) { openCard = card }
            case .approval(let approval):
                if let botSession {
                    ChatApprovalCard(approval: approval, session: botSession, approvals: channel.approvals) {
                        if canOpenTask { open(botSession.sessionId, title: channel.title) }
                    }
                }
            case .question(let question):
                BotQuestionCard(
                    question: question,
                    // The Bot's own questions are this chat's; only an agent under it is named.
                    showsFrom: question.sessionId != channel.questionsBotId,
                    onOpen: { open(link: question.link(team: channel.teamId)) },
                    teamId: channel.teamId,
                    questions: channel.questions,
                    onAnswer: { channel.answer(question, with: $0) },
                    onDismiss: { channel.dismiss(question) },
                    onLink: open(link:))
            }
        }
    }

    /// Nuphos pages open in the app, as a conversation's links do; anything else leaves.
    /// An object a post names opens where it lives, once read and only if the viewer may see it.
    private func open(link url: URL) {
        if let ref = EntityRef(url: url) {
            guard let entity = channel.entities[ref], entity.opens else { return }
            if entity.kind == .thread { open(entity.id, title: entity.title) } else { shownEntity = entity }
            return
        }
        if !PushNotifications.shared.open(url) { openURL(url) }
    }
}

/// A row to bring to the middle of the transcript, once per request.
/// The post a channel opens at, by channel: set just before a wake-up's line opens it.
@MainActor
enum ChannelPostJump {
    static var pending: [String: String] = [:]
}

struct TranscriptJump: Equatable {
    let rowID: String
    var nonce = UUID()
    /// Mexerica (MEP-1743): straight there, measured on arrival, for a row far from the reader.
    var direct = false
}

/// A chat's icon: the one other member's face, or up to three members
/// clustered as in the design system. A chat with nobody else shows its
/// title's initials.
struct ChatIcon: View {
    /// Where a group's faces sit in a 36pt box, whoever spoke last largest:
    /// left, top and size.
    static let cluster: [(x: CGFloat, y: CGFloat, size: CGFloat)] = [(0, 0, 24), (18, 12, 18), (5, 22, 14)]

    let faces: [ChatFace]
    let title: String
    var size: CGFloat = 22
    /// A group's own photo, shown in place of its faces.
    var groupPhoto: String? = nil

    /// Each photo decoded once: a list row's body runs again as it scrolls.
    private static let photos = NSCache<NSString, UIImage>()

    static func photo(_ groupPhoto: String?) -> UIImage? {
        guard let groupPhoto else { return nil }
        if let image = photos.object(forKey: groupPhoto as NSString) { return image }
        guard let data = GroupPhoto.data(groupPhoto), let image = UIImage(data: data) else { return nil }
        photos.setObject(image, forKey: groupPhoto as NSString)
        return image
    }

    var body: some View {
        Group {
            if let photo = Self.photo(groupPhoto) {
                Image(uiImage: photo)
                    .resizable()
                    .scaledToFill()
                    .frame(width: size, height: size)
                    .clipShape(Circle())
            } else if faces.count >= 2 {
                let scale = size / 36
                ZStack(alignment: .topLeading) {
                    ForEach(Array(faces.prefix(Self.cluster.count).enumerated()), id: \.element.id) { index, member in
                        let slot = Self.cluster[index]
                        // Each face is ringed by whatever lies behind the icon: its ring
                        // cuts the faces beneath it out rather than painting a color.
                        Circle()
                            .frame(width: (slot.size + 4) * scale, height: (slot.size + 4) * scale)
                            .offset(x: (slot.x - 2) * scale, y: (slot.y - 2) * scale)
                            .blendMode(.destinationOut)
                        face(member, size: slot.size * scale, showBadge: false)
                            .background(Theme.sunken, in: Circle())
                            .clipShape(Circle())
                            .offset(x: slot.x * scale, y: slot.y * scale)
                    }
                }
                .frame(width: size, height: size, alignment: .topLeading)
                .compositingGroup()
            } else if let only = faces.first {
                face(only, size: size)
            } else {
                person(id: "", name: title, avatarURL: nil, size: size)
            }
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }

    @ViewBuilder
    private func face(_ face: ChatFace, size: CGFloat, showBadge: Bool = true) -> some View {
        if let agent = face.agent {
            AgentAvatar(
                agentId: face.id,
                runtime: agent.provider,
                size: size,
                showBadge: showBadge,
                avatarBackground: agent.avatarBackground
            )
        } else {
            person(id: face.id, name: face.name, avatarURL: face.avatarURL, size: size)
        }
    }

    private func person(id: String, name: String, avatarURL: String?, size: CGFloat) -> some View {
        AvatarView(user: NuphosUser(id: id, email: "", name: name, username: "", avatarURL: avatarURL ?? ""), size: size)
    }
}

/// One post: yours on the right, everyone else's on the left under their
/// avatar and name, shown once per run. A person's files show above their
/// words and an agent's below, as in a conversation.
private struct ChannelPostRow: View {
    @Environment(AgentStore.self) private var store
    let post: ChannelPost
    let first: Bool
    let mine: Bool
    /// A post still on its way: its files from the device, and how far they have uploaded.
    let upload: ChannelSession.SendingUpload?
    /// The chat: its file groups read so far, and fresh links for them. Read
    /// here, not passed in, so a group read after the row was drawn shows.
    let channel: ChannelSession
    let onLink: (URL) -> Void
    /// The sender's face and name open its details: one of your Bots.
    let onOpenBot: (() -> Void)?
    /// Briefly highlighted: a quote of it was tapped.
    var flashed = false
    /// The long-press menu and VoiceOver reply with it; nil where the viewer cannot post.
    var onReply: (() -> Void)?
    var onQuote: (ChannelReply) -> Void = { _ in }
    var report: ModerationActions?

    @State private var selectionRequest = 0
    @State private var pickingReaction = false

    private static let avatar: CGFloat = 20

    /// Anyone who may post here reacts to any post the chat has stored.
    private var canReact: Bool { channel.reactions.viewer != nil && !post.sending }

    /// Pass along each group the chat has already read.
    private func read(_ groupIds: [String]) -> [String: [TransferDownloadGroup.File]] {
        groupIds.reduce(into: [:]) { $0[$1] = channel.files[$1] }
    }

    /// The objects the post's text links to, as read so far; nil when it links none.
    private var chips: [EntityRef: ResolvedEntity]? {
        let linked = EntityRef.linked(in: post.text)
        guard !linked.isEmpty else { return nil }
        return Dictionary(uniqueKeysWithValues: linked.compactMap { ref in channel.entities[ref].map { (ref, $0) } })
    }

    /// Files the post's text cites show where it cites them, not again below it.
    private var downloads: [String] {
        post.downloads.filter { !MarkdownImages.cites(post.text, groupId: $0) }
    }

    var body: some View {
        HStack(spacing: 0) {
            if mine { Spacer(minLength: 48) }
            VStack(alignment: mine ? .trailing : .leading, spacing: 4) {
                VStack(alignment: mine ? .trailing : .leading, spacing: 4) {
                    if first, !mine { header }
                    if !post.uploads.isEmpty {
                        TransferCard(groupIds: post.uploads.map(\.groupId), fromUser: mine,
                                     names: post.uploads.reduce(into: [:]) { $0[$1.groupId] = $1.files.map(\.fileName) },
                                     files: read(post.uploads.map(\.groupId)), resolve: channel.transferGroup)
                    }
                    if let upload { localAttachments(upload.attachments) }
                    if !post.text.isEmpty || post.replyTo != nil { bubble }
                    if let upload { UploadProgressBar(progress: upload.progress) }
                    if !downloads.isEmpty {
                        TransferCard(groupIds: downloads, fromUser: false, files: read(downloads), resolve: channel.transferGroup)
                    }
                    if !post.refs.isEmpty {
                        EntityTray(refs: post.refs, entities: channel.entities) { onLink($0.ref.url) }
                            .padding(.top, 4)
                    }
                }
                .contentShape(.contextMenuPreview, RoundedRectangle(cornerRadius: 18, style: .continuous))
                .contextMenu {
                    if let onReply {
                        DesignButton("Reply", image: "lucide-undo-2", action: onReply)
                    }
                    if canReact {
                        DesignButton("Add reaction", image: "lucide-smile-plus") { pickingReaction = true }
                    }
                    #if canImport(UIKit)
                    if !post.text.isEmpty {
                        DesignButton("Select Text", image: "lucide-text-cursor") { selectionRequest += 1 }
                        DesignButton("Copy", image: "lucide-copy") { UIPasteboard.general.string = post.text }
                    }
                    #endif
                    if post.isAgent { RewindButton(rewinder: channel.rewinder, messageId: post.id) }
                    if let report {
                        Button("Report message", action: report.message).accessibilityIdentifier("moderation.reportMessage")
                        if let member = report.member { Button("Report member", action: member) }
                    }
                }
                MessageReactionsView(reactions: channel.reactions, messageId: post.id, server: post.reactions, trailing: mine,
                                     onAdd: canReact ? { pickingReaction = true } : nil)
                RewindNotice(rewinder: channel.rewinder, messageId: post.id)
            }
            if !mine { Spacer(minLength: 48) }
        }
        .frame(maxWidth: .infinity, alignment: mine ? .trailing : .leading)
        .sheet(isPresented: $pickingReaction) {
            ReactionPicker { emoji in Task { await channel.reactions.pick(emoji, on: post.id, server: post.reactions) } }
        }
        .accessibilityElement(children: .contain)
        .accessibilityActions {
            if let onReply { Button("Reply", action: onReply) }
            if canReact { Button("Add reaction") { pickingReaction = true } }
            if !post.text.isEmpty { Button("Select Text") { selectionRequest += 1 } }
            if post.isAgent, !channel.rewinder.busy { RewindButton(rewinder: channel.rewinder, messageId: post.id) }
            if let report {
                Button("Report message", action: report.message)
                if let member = report.member { Button("Report member", action: member) }
            }
        }
    }

    /// The post this one answers, at the top of its bubble; tapping it goes there.
    private func quote(_ reply: ChannelReply) -> some View {
        Button { onQuote(reply) } label: {
            VStack(alignment: .leading, spacing: 2) {
                Text(reply.authorName).fontWeight(.medium).foregroundStyle(Theme.body)
                Text(reply.text).foregroundStyle(Theme.muted)
                    .lineLimit(2)
                    .multilineTextAlignment(.leading)
            }
            .font(Theme.Text.caption)
            .padding(.horizontal, 10)
            .padding(.vertical, 7)
            .frame(maxWidth: 240, alignment: .leading)
            .background(Color.primary.opacity(0.06), in: RoundedRectangle(cornerRadius: 10, style: .continuous))
        }
        .buttonStyle(.plain)
        .padding(.horizontal, -4)
        .accessibilityLabel("Replying to \(reply.authorName): \(reply.text)")
        .accessibilityIdentifier("channel.quote")
    }

    @ViewBuilder
    private var header: some View {
        if let onOpenBot {
            Button(action: onOpenBot) { sender }.buttonStyle(.plain).accessibilityIdentifier("channel.sender.\(post.senderId)")
        } else {
            sender
        }
    }

    private var sender: some View {
        HStack(spacing: 6) {
            if post.isAgent {
                AgentAvatar(agentId: post.senderId, runtime: post.runtime, size: Self.avatar)
            } else {
                AvatarView(user: NuphosUser(id: post.senderId, email: "", name: post.name, username: "",
                                            avatarURL: post.avatar?.absoluteString ?? "", removed: post.removed), size: Self.avatar)
            }
            Text(post.name).font(Theme.Text.caption.weight(.medium)).foregroundStyle(Theme.body).lineLimit(1)
            if post.isAgent {
                Text("Bot")
                    .font(.system(size: 10, weight: .medium))
                    .foregroundStyle(Theme.muted)
                    .padding(.horizontal, 5)
                    .padding(.vertical, 1)
                    .background(Theme.bubble, in: RoundedRectangle(cornerRadius: 4, style: .continuous))
            }
        }
        .padding(.horizontal, 4)
    }

    private var bubble: some View {
        VStack(alignment: .leading, spacing: 6) {
            if let reply = post.replyTo { quote(reply) }
            if !post.text.isEmpty {
                AssistantMarkdown(text: SessionMention.named(post.text) { store.title(ofSession: $0) }, theme: AssistantMarkdown.bubbleTheme, keepsLineBreaks: true, selectionRequest: selectionRequest, onLink: onLink, resolveTransfer: channel.transferGroup, chips: chips, detectsCode: true)
            }
        }
            .padding(.horizontal, 14)
            .padding(.vertical, 9)
            .background(flashed ? Theme.brand.opacity(0.3) : mine ? Theme.brand.opacity(0.14) : Theme.sunken,
                        in: UnevenRoundedRectangle(cornerRadii: .init(
                            topLeading: !mine && first ? 6 : 18, bottomLeading: 18,
                            bottomTrailing: 18, topTrailing: mine && first ? 6 : 18), style: .continuous))
            .accessibilityElement(children: .contain)
            .accessibilityIdentifier("channel.bubble")
    }

    /// The photos and files of a post still on its way, from the device.
    private func localAttachments(_ attachments: [ComposerAttachment]) -> some View {
        HStack(spacing: 6) {
            ForEach(attachments.prefix(4)) { attachment in
                AttachmentPreview(attachment: attachment)
                    .frame(width: 84, height: 84)
                    .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
            }
        }
    }
}

/// The loop guard stopped agents answering agents: a line on the timeline.
private struct PausedLine: View {
    let text: String

    var body: some View {
        HStack(spacing: 6) {
            LucideIcon("pause").font(.system(size: 9)).foregroundStyle(Theme.warning)
            Text(text).font(Theme.Text.caption).foregroundStyle(Theme.body)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 6)
        .overlay(Capsule().strokeBorder(Theme.hairline))
        .frame(maxWidth: .infinity)
    }
}

/// One line under the chat while its agents work, as on Desktop (#5500): their
/// faces, and — when one works alone — what it is doing in its own words, on
/// the shimmering line a conversation's turn uses. Several at once are named
/// instead: one step cannot speak for all of them.
private struct TypingRow: View {
    let agents: [ChannelAgent]
    let teamId: String
    var fallback = false
    @Environment(AgentStore.self) private var store
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var shown = false
    /// The last words and whose they were, so a step that describes nothing
    /// leaves them standing. A crew that changed is another speaker.
    @State private var heldCrew = ""
    @State private var heldWords = ""

    /// What the line says while several agents work at once: who they are.
    static func crowd(_ names: [String]) -> String {
        guard names.count > 1 else { return "" }
        let first = names[0], second = names[1], rest = names.count - 2
        if rest == 0 { return String(localized: "\(first) and \(second) are working…") }
        return rest == 1
            ? String(localized: "\(first), \(second) and 1 other are working…")
            : String(localized: "\(first), \(second) and \(rest) others are working…")
    }

    private var crew: String { fallback ? "" : agents.map(\.sessionId).joined(separator: " ") }
    private var words: String {
        if fallback { return "" }
        if agents.count > 1 { return Self.crowd(agents.map(\.title)) }
        let observation = agents.first.flatMap { store.observations.value(team: teamId, session: $0.sessionId) }
        return RuntimeObservation.heldWords(previous: crew == heldCrew ? heldWords : "", observation, open: agents.count == 1)
    }
    private func face(_ agent: ChannelAgent) -> ChatFace {
        let runtime = agent.provider ?? store.conversations.first { $0.sessionId == agent.sessionId }?.agentRuntime
        return ChatFace(id: agent.sessionId, name: agent.title, avatarURL: nil,
                        agent: .init(avatar: agent.avatar, avatarBackground: agent.avatarBackground, provider: runtime))
    }

    var body: some View {
        let words = words
        let line = words.isEmpty ? String(localized: "Thinking…") : words
        HStack(spacing: 10) {
            ChatIcon(faces: agents.map(face), title: agents.first?.title ?? "", size: 28)
            // Until the agent says what it is at, the line says it is thinking.
            ActivityRow(text: line)
                .lineLimit(1)
        }
        .scaleEffect(shown || reduceMotion ? 1 : 0.8, anchor: .bottomLeading)
        .frame(maxWidth: .infinity, alignment: .leading)
        // Named for who is at work rather than for the step, which changes every few seconds.
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(agents.count == 1 ? String(localized: "\(agents[0].title) is thinking") : words)
        // The step itself stays readable on request, never announced as it changes.
        .accessibilityValue(agents.count == 1 ? line : "")
        .accessibilityIdentifier("channel.workLine")
        .onAppear { withAnimation(.spring(duration: 0.3, bounce: 0.25)) { shown = true } }
        .onChange(of: [crew, words], initial: true) { heldCrew = crew; heldWords = words }
    }
}

/// Three dots that brighten in a continuous wave, every frame. Read from the
/// clock, so a row drawn again picks the wave up where it is.
struct TypingDots: View {
    var size: CGFloat = 7
    var color = Theme.muted
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        TimelineView(.animation(minimumInterval: 1 / 30, paused: reduceMotion)) { context in
            let time = context.date.timeIntervalSinceReferenceDate
            HStack(spacing: size * 5 / 7) {
                ForEach(0..<3) { index in
                    // 0 to 1 and back, each dot a sixth of the 1.2 s cycle after the last.
                    let level = reduceMotion ? 0.5 : max(0, sin(2 * .pi * (time / 1.2 - Double(index) / 6)))
                    Circle()
                        .fill(color)
                        .frame(width: size, height: size)
                        .opacity(0.35 + 0.65 * level)
                        .scaleEffect(0.85 + 0.15 * level)
                }
            }
        }
    }
}

/// What the next message answers, above the composer: who, then the quote on up
/// to two lines, as the sent reply will show it; × cancels.
struct ReplyChip: View {
    let reply: ChannelReply
    let onCancel: () -> Void

    var body: some View {
        HStack(spacing: 8) {
            LucideIcon("undo-2").font(.system(size: 12)).foregroundStyle(Theme.muted)
            VStack(alignment: .leading, spacing: 2) {
                Text("Replying to \(reply.authorName)").foregroundStyle(Theme.body).fontWeight(.medium)
                    .lineLimit(1)
                Text(reply.text).foregroundStyle(Theme.muted)
                    .lineLimit(2)
                    .accessibilityIdentifier("channel.replyChip.text")
            }
            .font(Theme.Text.caption)
            .frame(maxWidth: .infinity, alignment: .leading)
            Button(action: onCancel) {
                LucideIcon("circle-x").font(.system(size: 17)).foregroundStyle(Theme.muted)
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Cancel reply")
        }
        .padding(.leading, 12)
        .padding(.trailing, 8)
        .padding(.vertical, 8)
        .background(Theme.sunken, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
        .padding(.horizontal, 16)
    }
}
