// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import Foundation
import Observation
import SwiftUI
import os

/// One conversation's live state: the transcript, the reply being streamed,
/// approvals waiting on the user, queued messages, and the sync back to the
/// server. Mirrors the desktop's panel + main-process chat loop.
@Observable
final class ChatSession {
    // MARK: - Public state

    let sessionId: String
    let teamId: String
    private(set) var title: String
    private(set) var messages: [ChatMessage] = []
    /// A local send is an explicit navigation intent; server refreshes are not.
    private(set) var lastSubmittedRowID: String?
    /// Absolute transcript index of `messages[0]` (tail window).
    private(set) var baseIndex: Int = 0
    /// Mexerica (MEP-1743): older messages read to open a message a search found; shown, never written back.
    @ObservationIgnored private(set) lazy var earlier = EarlierTranscript<ChatMessage>(page: { [token, teamId, sessionId] before, limit in
        try await NuphosAPI.earlierMessages(token: token, teamId: teamId, sessionId: sessionId, before: before, limit: limit)
    })
    var shownMessages: [ChatMessage] { earlier.kept.shown(messages, base: baseIndex) }
    var hasEarlierMessages: Bool { earlier.kept.reaches(baseIndex) ? earlier.kept.first > 0 : baseIndex > 0 }
    func reach(_ target: MessageTarget) async -> Reached? {
        await earlier.reach(target, tail: { self.messages }, base: { self.baseIndex })
    }
    private(set) var transportStreaming = false
    /// Status line under the reply while nothing renderable has arrived.
    private(set) var phaseLabel: String?
    private(set) var error: String?
    private(set) var queued: [String] = []
    private(set) var isOwner = false
    /// The owner, or a teammate invited to manage: may switch the mode and the
    /// agent, change credentials, and archive.
    private(set) var manages = false
    var canManage: Bool { loaded && manages && !readOnly }
    private(set) var archives = false
    /// The owner archives it for everyone; someone else in a Task, for themselves.
    var canArchive: Bool { loaded && archives }
    /// Renaming, model settings and feedback stay with the owner.
    var ownsChat: Bool { loaded && isOwner && !readOnly }
    private(set) var readOnly = false { didSet { updateReactionViewer() } }
    private(set) var loaded = false
    /// On screen is the read this device kept, until a read of the server's lands: `load()`'s,
    /// or the idle poll's when that one is slow or failed. Nothing can be sent until then,
    /// so the kept read is never built on or written back.
    private(set) var fromDevice = false
    /// Mexerica (MEP-725): the server could not be read, so a send over the kept read waits on this device.
    private(set) var readFailed = false
    /// Mexerica: on screen are only the words this device kept, and the server could not be read.
    var showsOnlyWords: Bool { fromDevice && readFailed && cut }
    private var cut = false
    /// Mexerica: nothing of it is kept here, so it opens once the connection is back.
    private var waitsForConnection = false
    private(set) var loadError: String?
    /// The user asked for the stream to stop; suppresses error copy.
    private(set) var stoppedByUser = false
    /// Stop was sent; the runtime has not yet closed the turn.
    private(set) var isStopping = false
    /// Why the runtime refused the last Stop, until the alert is dismissed.
    /// Not a transcript row: one at the end is off screen to a reader of
    /// older messages, so the tap looked like it did nothing.
    var stopRefusal: String?
    /// Set when the runtime never heard the Stop and the server stopped the
    /// turn on its side, so the tap is answered rather than looking ignored.
    var stopNotice: String?
    /// New conversation: sent on the first POST. Existing: mirrors the
    /// server's bypass flag — change it with `setPermissionMode`.
    private(set) var permissionMode: PermissionMode = .auto
    /// Mexerica (MEP-1429): asks again, right before a first turn in Full Access nobody picked, which mode it starts in.
    @ObservationIgnored var confirmFirstMode: (() async -> PermissionMode)?
    private var firstTurn = FirstTurnHold<ComposerSubmission>()
    private var confirmingFirstMode: Bool { firstTurn.active }
    /// Mexerica: why Full Access is on and not in effect, when the server says so (Mexerica/Voice/VoiceMark.swift).
    private(set) var voiceSuspension: MexericaVoiceSuspension?
    /// Sent with each turn; nil keeps the conversation's stored choice.
    var credentialAccess: CredentialSelection?
    /// A Task under a Bot: its credentials, computers and permission mode are the Bot's.
    private(set) var followsBot = false
    /// New conversation: the runtime it starts on (nil lets the team default
    /// decide). Sent on the first PUT/POST only.
    var runtime: RuntimeInstance?
    /// Existing conversation: `nuphos` | `claude-code` | `codex` | `grok` | `antigravity` | `opencode` | `dsh`.
    private(set) var agentRuntime: String?
    private(set) var runtimeId: String?
    private(set) var runtimeLabel: String?
    /// Counts sends the server queued.
    private(set) var queuedSends = 0
    /// Pull requests and issues the agent linked to this conversation.
    private(set) var resources: [SessionResource] = []
    /// Invites, removals and runtime moves, refreshed with every detail read.
    private(set) var timelineEvents: [AgentConversationDetail.TimelineEvent] = []
    /// What each answered question still waits for, by request id, already phrased by the backend.
    private(set) var waitingAnswers: [String: String] = [:]
    /// "Rewind to here" and Undo (Mexerica, MEP-1851).
    @ObservationIgnored private(set) lazy var rewinder = Rewinder(
        chat: false,
        lastMessageId: { [weak self] in self?.messages.last?.id },
        working: { [weak self] in self.map { $0.isStreaming || $0.streaming } ?? true },
        send: { [token, teamId, sessionId] in try await RewindAPI.send($0, token: token, teamId: teamId, sessionId: sessionId) },
        reread: { [weak self] in await self?.reloadFromServer() })
    /// The conversation was rewound or brought back since these messages were read: the server's replace them, even when they are fewer.
    @ObservationIgnored private var rewound = false
    private(set) var isBot = false
    /// Offered Share: a Task a person opened, as the server decides it.
    private(set) var shareable = false
    /// Files the agent sent the user here, read from the transfer store.
    private(set) var downloads: [TransferDownloadGroup] = []
    private(set) var isArchived = false
    /// Nil until read, or from a backend that predates watching.
    private(set) var isWatching: Bool?
    /// Model / effort / fast controls, for conversations on a native runtime.
    private(set) var sessionConfig: SessionConfigState?
    private(set) var sessionConfigError: String?
    private(set) var sessionConfigSaving = false
    /// Choices held until the reply ends. Kept on disk, so quitting before then does not drop them (#5613).
    private(set) var pendingModelSettings: [String: String] = [:] {
        didSet {
            guard pendingModelSettings != oldValue, let data = try? JSONEncoder().encode(pendingModelSettings) else { return }
            LaunchCache.storeChat(data, as: "\(sessionId).model", token: token)
        }
    }
    private var sessionConfigRequest = UUID()

    private(set) var initialModelTitle: String?
    /// Settings picked before this conversation existed; the first message carries them.
    private(set) var initialSessionConfig: [String: String]?
    /// The project a new task opens in (MEP-500); only its first message carries it.
    var mexericaProjectId: String?
    func presetSessionConfig(_ config: SessionConfigState?, pick: [String: String]) {
        initialModelTitle = config?.modelTitle
        initialSessionConfig = pick.isEmpty ? nil : pick
    }

    /// Conversations on Claude Code / Codex, where the runtime holds the
    /// transcript and can take a message mid-turn.
    var isNativeRuntime: Bool {
        if let agentRuntime { return agentRuntime != "nuphos" }
        return runtime != nil
    }

    var runtimeDisplayName: String? {
        (runtimeLabel ?? runtime?.label).map(RuntimeInstance.Provider.shown) ?? agentRuntime.map { RuntimeInstance.Provider.name($0) }
    }

    private let observations: RuntimeObservations
    var runtimeObservation: RuntimeObservation? { observations.value(team: teamId, session: sessionId) }
    var isStreaming: Bool { confirmingFirstMode || (isNativeRuntime ? runtimeObservation?.executing == true : transportStreaming) }
    /// The owner can open this conversation's desktop: its runtime is a Box or a
    /// Mac, and says it can show one or already does.
    var canOpenDesktop: Bool { ownsChat && runtimeObservation?.canOpenDesktop == true }
    func makeDesktop() -> DesktopSession { DesktopSession(teamId: teamId, sessionId: sessionId, token: token) }
    /// A shell on this conversation's computer; the backend checks the owner may open one there.
    func makeTerminal() -> TerminalSession { TerminalSession(teamId: teamId, sessionId: sessionId, token: token) }
    /// This conversation's whole dock on its owner's computer, mirrored for the phone.
    func dock() async throws -> DockState {
        try await AgentChatAPI.dock(token: token, teamId: teamId, sessionId: sessionId)
    }
    /// Closes a dock tab on the owner's computer.
    func closeDockTab(_ id: String) async throws {
        try await AgentChatAPI.closeDockTab(token: token, teamId: teamId, sessionId: sessionId, tab: id)
    }
    /// Opens a page in the owner's dock: a web address as a Browser tab, or a page by app path or key.
    @discardableResult
    func openDockTab(url: URL? = nil, href: String? = nil, page: String? = nil) async throws -> String {
        let team = teamId.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? teamId
        var path = href
        if let url, var browser = URLComponents(string: "/teams/\(team)/browser") {
            browser.queryItems = [URLQueryItem(name: "url", value: url.absoluteString)]
            path = browser.string
        }
        return try await AgentChatAPI.openDockTab(token: token, teamId: teamId, sessionId: sessionId, href: path, page: page)
    }
    /// One request of a page on the owner's Mac or its network, fetched there for the phone.
    func dockFetch(_ request: DockFetchRequest) async throws -> DockFetchResponse {
        try await AgentChatAPI.dockFetch(token: token, teamId: teamId, sessionId: sessionId, request: request)
    }
    /// Shows a dock tab of any kind on the owner's computer.
    func focusDockTab(_ id: String) async throws {
        try await AgentChatAPI.focusBrowserTab(token: token, teamId: teamId, sessionId: sessionId, tab: id)
    }
    /// The team's pinned pages and chats, which the Mac's New Tab lists as Favorites.
    func favorites() async throws -> [SidebarFavorites.Entry] {
        try await NuphosAPI.sidebarFavorites(token: token, teamId: teamId).entries
    }
    /// A dock tab watched live from the Mac, through the desktop viewer.
    func makeLiveView(tab id: String, size: CGSize) -> DesktopSession {
        DesktopSession(teamId: teamId, sessionId: sessionId, token: token, browserTab: (id, size))
    }
    var runtimeStatus: String? {
        if submitting || awaitingAdmission { return String(localized: "Sending…") }
        guard isNativeRuntime, !isNew else { return nil }
        guard let runtimeObservation else { return String(localized: "Connection lost — runtime status unavailable") }
        return runtimeObservation.status
    }
    /// What the user just sent, shown as their bubble until the request is
    /// admitted; it goes back to the composer if the upload fails or is cancelled.
    struct Sending {
        let submission: ComposerSubmission
        let progress = Progress()
        fileprivate var task: Task<Void, Never>?
    }
    private(set) var sending: Sending?
    var submitting: Bool { sending != nil }
    func cancelSending() { sending?.task?.cancel() }
    private(set) var steeringPending = false
    /// This device's send has no runtime status yet. Only this turn's own
    /// runtime state clears it, so "Sending…" holds until the runtime's first
    /// status replaces it: another turn executing says nothing about this message.
    private var awaitingAdmission = false
    var canSteer: Bool { !readOnly && isNativeRuntime && allows("steer") && !allows("reply") && !steeringPending }
    var canReply: Bool { !readOnly && (!isNativeRuntime || allows("reply")) }
    var canCancel: Bool { confirmingFirstMode || !readOnly && !isStopping && (isNativeRuntime ? allows("cancel") : transportStreaming) }
    var canSubmit: Bool { keepsOffline && !confirmingFirstMode || !confirmingFirstMode && loaded && !fromDevice && loadError == nil && !readOnly && failedSubmission == nil && !submitting && !awaitingAdmission && !steeringPending && (!isNativeRuntime || isNew || allows("send") || canReply || canSteer || runtimeMayAcceptLater) }
    /// A message the agent cannot take now still goes: it waits in the
    /// session queue, as on Desktop.
    private var runtimeMayAcceptLater: Bool { runtimeObservation?.mayAcceptLater ?? true }
    /// A send now waits in the session queue rather than starting a turn.
    var sendQueues: Bool { isNativeRuntime && !isNew && !allows("send") && !canReply && !canSteer && runtimeMayAcceptLater }
    /// This person's messages waiting in the session queue, in the order they run.
    private(set) var serverQueued: [AgentChatAPI.QueuedMessage] = []
    let mexericaQueue: MexericaQueue
    /// This conversation's turn that stopped by itself (Mexerica).
    let turnPause: TurnPauses
    /// Bumped when this chat takes a message off the queue, and again when the
    /// take-back answers: a queue read that started before either answers from
    /// before the change and is dropped.
    @ObservationIgnored private var queueRevision = 0
    /// Take-backs whose DELETE has not answered: the server may not have
    /// applied them yet, so a queue read that answers meanwhile is dropped.
    @ObservationIgnored private var takeBacksInFlight = 0
    /// The agent's usage limit holding the queue, as the last read of it said.
    private(set) var queueHold: AgentChatAPI.QueueHold?
    /// Queued messages being steered into the running turn.
    private(set) var steeringQueued: Set<String> = []
    private func allows(_ action: String) -> Bool { runtimeObservation?.allows(action) == true }
    private func receiveRuntime(_ snapshot: JSONValue?, observedAt: TimeInterval) {
        observations.receive(snapshot, team: teamId, session: sessionId, observedAt: observedAt)
    }

    /// Changes the mode; for a conversation the server knows, that is a
    /// `PUT /agent/auto-mode/bypass` (the mode on the first POST is final).
    func setPermissionMode(_ mode: PermissionMode) {
        guard canManage else { return }
        let previous = permissionMode
        // Mexerica: held by a voice request the switch is drawn on while Auto Mode stays in effect; only turning it off is sent.
        let held = voiceSuspension
        let sent = MexericaVoiceSwitch.sent(picking: mode == .bypass, bypass: previous == .bypass, suspended: held != nil, empty: isNew)
        if held == nil { permissionMode = mode }
        if isNew { confirmFirstMode = nil }
        guard let sent else { return }
        voiceSuspension = nil
        Task {
            do {
                try await AgentChatAPI.setBypass(token: token, sessionId: sessionId, bypass: sent)
            } catch {
                permissionMode = previous
                voiceSuspension = held
                self.error = error.localizedDescription
            }
        }
    }

    /// Reads the mode in effect, for who manages the chat, and what suspends it, for anyone reading it (Mexerica).
    func readPermissionMode() async {
        guard loaded, let read = try? await AgentChatAPI.voiceSwitch(token: token, sessionId: sessionId) else { return }
        if canManage { permissionMode = read.bypass ? .bypass : .auto }
        voiceSuspension = read.suspension
    }

    /// Mexerica: what the selector draws, never what is sent: a held switch is on, so it can be turned off.
    var shownPermissionMode: PermissionMode { voiceSuspension == nil ? permissionMode : .bypass }

    /// The picker's selection. An existing conversation's owner saves it at once, as the desktop's
    /// panel does, so an integration question it now covers is answered without another message;
    /// a new conversation sends it with its first one. Saves go out in order.
    func setCredentials(_ picked: CredentialSelection) {
        var selection = picked
        // An existing conversation's selection is stored even when it has none: only what changed is sent.
        if !isNew, selection.stored == nil { selection.stored = [] }
        credentialAccess = isNew && selection.isBlank ? nil : selection
        guard !isNew, isOwner else { return }
        let previous = credentialSave
        credentialSave = Task {
            await previous?.value
            do {
                try await AgentChatAPI.updateCredentials(token: token, teamId: teamId, sessionId: sessionId, selection: selection)
            } catch {
                self.error = error.localizedDescription
            }
        }
    }

    @ObservationIgnored private var credentialSave: Task<Void, Never>?

    /// Initial mode for a new conversation (no server call).
    func presetPermissionMode(_ mode: PermissionMode) { permissionMode = mode }

    var isNew: Bool { messages.isEmpty && loaded && !waitedInQueue }
    /// A message waited in the server's queue, out of the transcript: the chat exists there even while
    /// it shows no messages, as when its first one waits for a paused Box.
    private var waitedInQueue = false

    /// Re-reads the files the agent sent. Anyone who can read the conversation can list them.
    func refreshDownloads() async {
        guard messages.contains(where: { $0.role == .assistant }) else { return }
        if let ready = try? await Self.readyDownloads(session: sessionId, team: teamId, token: token) {
            downloads = ready
        }
    }

    /// A project can list one conversation's deliveries without loading its transcript.
    static func readyDownloads(session: String, team: String, token: String) async throws -> [TransferDownloadGroup] {
        struct List: Decodable { let groups: [TransferDownloadGroup] }
        let path = "agent-sessions/\(session)/teams/\(team)/file-transfers/downloads"
        let list: List = try await WorkspaceAPI.request(path, token: token)
        return list.groups.filter { $0.expiresAt > .now && !$0.readyFiles.isEmpty }
    }

    /// A transfer group's files with fresh presigned URLs. Team-scoped, so it
    /// resolves both what the agent sent and what the user uploaded.
    func transferGroup(_ groupId: String) async throws -> TransferDownloadGroup {
        try await Self.transferGroup(groupId, team: teamId, token: token)
    }

    static func transferGroup(_ groupId: String, team: String, token: String) async throws -> TransferDownloadGroup {
        try await WorkspaceAPI.request("teams/\(team)/file-transfers/\(groupId)/download", token: token)
    }


    // MARK: - Private

    private let token: String
    private var streamTask: Task<Void, Never>?
    /// The stream only follows a run already going, so nothing is lost by closing it.
    private var following = false
    private var currentStreamId: String?
    @ObservationIgnored private(set) var turnLatency: TurnLatency?
    private var transcriptSyncTask: Task<Void, Never>?
    private var lastSyncedSignature = 0
    /// The last message of the last full read, so the idle poll can tell
    /// from one message whether anything changed.
    private var serverTail: ServerTail?
    private var autoResumeAttempts = 0
    private var transcriptFullResend = false
    private var transcriptRebasedTo: Int?
    /// Where the reply being streamed sits, and the reducer writing it. They
    /// belong to the one stream a session runs at a time, so the scheduled
    /// flush can reach them between frames.
    private var streamAssistantIndex: Int?
    private var streamReducer: UIStreamReducer?
    private var backlog = StreamBacklog()
    private var backlogFlushTask: Task<Void, Never>?

    /// Applies frames the backlog handed back. More than one means a replay:
    /// work already over, so it lands as state rather than as animation.
    private func applyFrames(_ frames: [StreamBacklog.Frame]) {
        guard !frames.isEmpty else { return }
        withTransaction(Transaction(animation: frames.count > 1 ? nil : .default)) {
            for frame in frames {
                handle(frame: frame.value, type: frame.type)
            }
        }
        // A lone frame is the stream's head; the replay lands as a batch.
        if frames.count > 1 { revealAfterReplay() }
    }

    /// Set while opening a conversation re-attaches to its running turn. The
    /// stored transcript stops at the last user message — the turn lives only
    /// in the replay — so the view keeps it hidden until the replay lands,
    /// instead of showing the turn missing and then filling it in. Only the
    /// transcript waits: the session is `loaded`, so everything gated on that
    /// (permission mode, composer, idle poll) runs as usual.
    private(set) var awaitingReplay = false

    private func revealAfterReplay() {
        awaitingReplay = false
    }

    /// Held frames must never wait on a frame that may never come: a burst
    /// that stops — the replay caught up, the agent is thinking — lands on
    /// this timer instead.
    private func scheduleBacklogFlush() {
        backlogFlushTask?.cancel()
        guard let deadline = backlog.deadline else { backlogFlushTask = nil; return }
        backlogFlushTask = Task { @MainActor [weak self] in
            let wait = deadline.timeIntervalSinceNow
            if wait > 0 { try? await Task.sleep(for: .seconds(wait)) }
            guard let self, !Task.isCancelled else { return }
            backlogFlushTask = nil
            applyFrames(backlog.framesDue(at: Date()))
        }
    }

    private func cancelBacklogFlush() {
        backlogFlushTask?.cancel()
        backlogFlushTask = nil
    }

    /// A run we aborted, or one whose stream ended or is gone. The conversation
    /// can go on naming it as active; neither the idle poll nor a reread
    /// attaches to it again, or each attach would end the same way (#5248).
    /// A connection that failed says nothing about the run, so it stays followable.
    private var endedStreamId: String?
    /// The server said it owns this transcript (native runtime or Slack);
    /// PUTs are pointless from then on.
    private var transcriptOwnedByServer = false

    /// `agentRuntime` / `runtimeLabel` / `isBot` are what the list already knows
    /// about the conversation; carrying them in means the chat can say which agent
    /// answers before its detail arrives, or if it never does. `load()` refines them.
    init(
        token: String,
        teamId: String,
        sessionId: String = UUID().uuidString.lowercased(),
        title: String = String(localized: "New task"),
        agentRuntime: String? = nil,
        runtimeLabel: String? = nil,
        isBot: Bool = false
    ) {
        self.token = token
        observations = RuntimeObservations.forAccount(token)
        self.teamId = teamId
        self.sessionId = sessionId
        mexericaQueue = MexericaQueue(token: token, teamId: teamId, sessionId: sessionId)
        turnPause = TurnPauses(client: .session(token: token, teamId: teamId, sessionId: sessionId), inChat: false)
        reactions = MessageReactions(token: token, teamId: teamId, sessionId: sessionId)
        self.title = title
        self.agentRuntime = agentRuntime
        self.runtimeLabel = runtimeLabel
        self.isBot = isBot
        // The chat opens on its last read, as a messaging app does; `load()` reads it again.
        if let cached = NuphosAPI.cachedConversationDetail(token: token, sessionId: sessionId) {
            adopt(cached)
            cut = cached.mexericaCut
            messages = cached.messages
            loaded = true
            fromDevice = true
            // What the server sent is never written back to it.
            lastSyncedSignature = signature()
        }
        if let data = LaunchCache.chat("\(sessionId).model", token: token),
           let pending = try? JSONDecoder().decode([String: String].self, from: data) {
            pendingModelSettings = pending
        }
    }

    /// A brand-new conversation, not yet known to the server.
    static func fresh(token: String, teamId: String) -> ChatSession {
        let s = ChatSession(token: token, teamId: teamId)
        s.loaded = true
        s.isOwner = true
        s.manages = true
        s.archives = true
        return s
    }

    func matchesSignIn(_ token: String) -> Bool { self.token == token }

    #if DEBUG
    /// Seeds a canned transcript for UI previews (`-preview-approval`).
    func seedForPreview(_ seeded: [ChatMessage]) {
        messages = seeded
        loaded = true
    }

    /// Lets a test show the stream error line without running a turn.
    func seedErrorForTesting(_ text: String?) { error = text }
    #endif

    // MARK: - Loading

    /// Loads the tail of an existing conversation; if a reply is still
    /// running on the server, attaches to it.
    func load() async {
        guard !loading, !Task.isCancelled else { return }
        loading = true
        defer { loading = false }
        // A reread that lands after this chat sent or changed is stale.
        let shown = loaded ? signature() : nil
        do {
            let observedAt = ProcessInfo.processInfo.systemUptime
            // Read beside the conversation and awaited before it shows, so the react button does not come in late.
            async let reactionsRead: Void = MexericaReactions.shared.refresh(token: token, teamId: teamId)
            let detail = try await NuphosAPI.conversationDetail(token: token, teamId: teamId, sessionId: sessionId)
            await reactionsRead
            try Task.checkCancellation()
            if let shown, streaming || signature() != shown { return }
            setAsideUnsent(from: detail)
            loadError = nil
            waitsForConnection = false
            fromDevice = false
            serverTail = ServerTail(detail)
            adopt(detail)
            rewound = false
            updateReactionViewer()
            var msgs = detail.messages
            receiveRuntime(detail.runtimeState, observedAt: observedAt)
            Task { await refreshQueue() }
            Task { [weak self] in await self?.readPermissionMode() }

            if let run = detail.activeRun, run.streamId != endedStreamId {
                // Whatever assistant content is stored may be stale; the
                // replay from frame 0 rebuilds it.
                if !isNativeRuntime, let lastUser = msgs.lastIndex(where: { $0.role == .user }) {
                    msgs = Array(msgs[...lastUser])
                }
                messages = msgs
                loaded = true
                // Only a chat with nothing on screen yet waits for the replay to show.
                awaitingReplay = shown == nil
                startTurn(TurnOptions(streamId: run.streamId, explicitResume: true, resumeFrom: 0))
                // A replay that never arrives must not hide the chat for good.
                Task { [weak self] in
                    try? await Task.sleep(for: .seconds(1.5))
                    self?.revealAfterReplay()
                }
            } else {
                messages = msgs
                loaded = true
            }
            lastSyncedSignature = signature()
            Task { await refreshResourcesAndDownloads() }
            if isNativeRuntime, !transportStreaming { Task { await refreshSessionConfig() } }
        } catch {
            // A failed reread keeps the transcript already shown.
            readFailed = !Task.isCancelled
            // Except one only this device still has, of a chat the server refuses.
            if fromDevice, NuphosAPI.refusesChat(error) {
                fromDevice = false
                loaded = false
                messages = []
                lastSyncedSignature = signature()
            }
            guard !loaded, !Task.isCancelled, (error as? URLError)?.code != .cancelled else { return }
            loadError = KeptChats.unread(error)
            waitsForConnection = KeptChats.needsConnection(error)
            loaded = true
        }
    }

    /// What a read says about the conversation, short of acting on it: the read
    /// itself and the last one kept on this device both show it so.
    private func adopt(_ detail: AgentConversationDetail) {
        isBot = detail.avatar != nil && !detail.isChannel
        shareable = detail.shareable ?? !isBot
        baseIndex = detail.messagesFirstIndex ?? 0
        readOnly = detail.readOnly ?? true
        isOwner = detail.isOwner ?? false
        manages = detail.canManage ?? isOwner
        archives = detail.canArchive ?? manages
        adoptRuntime(from: detail)
        followsBot = detail.followsBot
        // Nothing stored is stored too: the server reads every kind left unset as team-wide (#4034).
        credentialAccess = CredentialSelection(json: detail.credentialAccess ?? .object([:]))
    }

    /// One read at a time: a second one would replay the same run again.
    private(set) var loading = false

    /// A turn this device started is still streaming into this session.
    var streaming: Bool { streamTask != nil || submitting }

    /// A message waiting here, or left by a failed turn the server is not known to have stored: letting the chat go loses it.
    var holdsUnsent: Bool { !queued.isEmpty || !unsent.isEmpty || (error != nil && signature() != lastSyncedSignature) }

    /// A reopened chat keeps showing what it has while this reads it again,
    /// unless its own turn is still streaming into it.
    func revalidate() async {
        guard !streaming else { return }
        await load()
    }

    // MARK: - Sending

    /// Sends `text`, or queues it while a reply is streaming.
    func send(_ text: String) {
        send(ComposerSubmission(text: text, attachments: []))
    }

    /// The secure input card's answer, as on the desktop: the value goes
    /// straight to a file on the agent's runtime, and the reply names only
    /// the file's path. The value is never kept, logged or put in the transcript.
    /// A card with several fields saves one file each, in order, and names them all in one reply.
    func provideSecret(_ values: [String], for part: ChatPart.ToolPart) async throws {
        guard let request = part.secretRequest else { return }
        let names = request.fields?.map(\.name) ?? [request.name]
        guard values.count == names.count else { return }
        var saved: [(name: String, path: String)] = []
        for (name, value) in zip(names, values) {
            saved.append((name, try await AgentChatAPI.saveSecret(token: token, teamId: teamId, sessionId: sessionId, name: name, value: value)))
        }
        let reply = request.fields == nil
            ? ChatPart.ToolPart.secretSavedReply(request.name) + saved[0].path
            : ChatPart.ToolPart.secretFieldsSavedReply(request.name, saved: saved)
        try? await AgentChatAPI.resolveDecision(token: token, teamId: teamId, sessionId: sessionId, requestId: part.decisionRequestId)
        send(reply)
    }

    /// The first reply after the message that asked, if anyone replied yet.
    func reply(after messageId: String) -> String? {
        guard let i = messages.lastIndex(where: { $0.id == messageId }),
              let reply = messages[(i + 1)...].first(where: { $0.role == .user }) else { return nil }
        return reply.parts.compactMap { if case .text(let t) = $0 { t.text } else { nil } }.joined()
    }

    /// Sends text plus attachments. Every attachment goes through the transfer
    /// store, so the chat request stays small.
    func send(_ submission: ComposerSubmission) {
        send(submission, action: .send)
    }

    private func send(_ submission: ComposerSubmission, action: TurnLatency.Action) {
        let trimmed = submission.text.trimmingCharacters(in: .whitespacesAndNewlines)
        let attachments = submission.attachments
        guard !trimmed.isEmpty || !attachments.isEmpty, !readOnly else { return }
        guard canSubmit else { return }
        promptSuggestion = nil
        if keepsOffline { return keepForLater(submission) }
        if steersOnSend && !submission.queueOnly {
            guard attachments.isEmpty else { error = String(localized: "Send attachments after this turn; steering currently accepts text."); return }
            steeringPending = true
            Task { await steer(submission, text: trimmed) }
            return
        }
        if transportStreaming && !isNativeRuntime {
            if !trimmed.isEmpty {
                queued.append(trimmed)
                Analytics.shared.track("agent_message_queued", teamID: teamId)
            }
            return
        }
        var parts: [ChatPart] = []
        if !trimmed.isEmpty { parts.append(.text(.init(text: trimmed, state: .done))) }
        // Photos go through the transfer store like every other attachment (MEP-392): the
        // conversation keeps only the reference, never the bytes embedded in the history.
        let uploads = attachments
        error = nil
        sending = Sending(submission: submission)
        let progress = sending!.progress
        // Mexerica (MEP-725): on disk before it goes, under the id every try uses.
        var message = ChatMessage(role: .user, parts: parts)
        let kept = keepCopy(message, submission)
        let streamId = kept ? KeptSend.turnId(message.id) : newId()
        let timing = UIEventLog.turnLatency(sessionId: sessionId, streamId: streamId, action: action)
        sending?.task = Task {
            do {
                if !uploads.isEmpty {
                    let upload = try await WorkspaceAPI.upload(token: token, team: teamId, attachments: uploads, progress: progress, kept: kept ? message.id : nil)
                    parts.append(isNativeRuntime ? upload.part : .text(.init(text: upload.instruction, state: .done)))
                }
                try Task.checkCancellation()
                sending = nil
                message.parts = parts
                await dispatch(message, title: trimmed.isEmpty ? (attachments.first?.name ?? "Attachment") : trimmed,
                               submission: submission, streamId: streamId, timing: timing)
            } catch {
                sending = nil
                timing.finish(Task.isCancelled ? .cancelled : .failed)
                if kept, !Task.isCancelled, keepsAfter(error) { return MexericaOfflineSend.shared.sender.release(message.id) }
                MexericaOfflineSend.shared.sender.discard(message.id)
                if !Task.isCancelled { self.error = error.localizedDescription }
                unsent.append(submission)
            }
        }
    }

    /// Messages the server does not have, offered one at a time.
    private(set) var unsent: [ComposerSubmission] = []
    /// The one offered now; set to nil, it makes way for the next.
    var failedSubmission: ComposerSubmission? {
        get { unsent.first }
        set { unsent.replaceSubrange(..<min(1, unsent.count), with: newValue.map { [$0] } ?? []) }
    }
    func keepUnsent(_ submission: ComposerSubmission) { unsent.append(submission) }
    /// The unsent message the composer takes back for editing.
    var editingSubmission: ComposerSubmission?

    /// Sends the unsent message again as it was.
    func retryFailed() {
        // The others wait aside: one still shown would refuse this send.
        let all = unsent
        unsent = []
        guard let submission = all.first, canSubmit else { unsent = all; return }
        error = nil
        send(submission, action: .retry)
        unsent += all.dropFirst()
    }

    /// The signed-in person's id: whose prompts a failed turn's Retry may resend.
    var userId: String? { didSet { updateReactionViewer() } }
    /// The messages' reactions as shown, with the viewer's own changes while they save.
    let reactions: MessageReactions

    /// Anyone who may send here may react; a read-only viewer only sees the reactions.
    private func updateReactionViewer() {
        reactions.viewer = readOnly || !MexericaReactions.shared.capabilities(for: token).reactions ? nil : userId.map { MessageReaction.Reactor(type: "user", id: $0, name: me?.name ?? "") }
    }

    /// The latest failed turn's line and the prompt Retry resends, while it can be sent.
    var failedTurn: (rowId: String, prompt: String, continues: Bool)? {
        guard !isStreaming, canSubmit else { return nil }
        return ChatRow.failedTurn(in: messages, userId: userId, foreignChat: !isOwner)
    }

    /// Sends the failed turn's prompt again, as the composer would.
    func retryFailedTurn() {
        guard let prompt = failedTurn?.prompt else { return }
        send(ComposerSubmission(text: prompt, attachments: []), action: .retry)
    }

    /// Moves the unsent message back into the composer.
    func editFailed() {
        guard let submission = failedSubmission else { return }
        failedSubmission = nil
        error = nil
        editingSubmission = submission
    }

    /// Only restore a request rejected before admission, never a resumed turn.
    /// Left in the transcript, a message the server never stored would ride
    /// along with the next send, which the server refuses as a batch.
    private func rejectUnadmittedSubmission(_ pending: (id: String, submission: ComposerSubmission)?) {
        guard let pending else { return }
        unsent.append(pending.submission)
        MexericaOfflineSend.shared.sender.discard(pending.id)
        messages.removeAll { $0.id == pending.id }
    }

    /// The message of the latest turn, if that turn failed.
    @ObservationIgnored private var failedSend: (id: String, submission: ComposerSubmission)?

    /// A failed turn can leave a message the server never stored. Before the server's history
    /// replaces this one, that message moves out of it, to be retried or edited.
    private func setAsideUnsent(from detail: AgentConversationDetail) {
        // One older than the messages read is not known to be missing.
        guard let failedSend, let index = messages.lastIndex(where: { $0.id == failedSend.id }),
              baseIndex + index >= detail.messagesFirstIndex ?? 0,
              !detail.messages.contains(where: { $0.id == failedSend.id }) else { return }
        rejectUnadmittedSubmission(failedSend)
    }

    private func showQueued(_ item: AgentChatAPI.QueuedMessage) {
        serverQueued.removeAll { $0.id == item.id }
        serverQueued.append(item)
        waitedInQueue = true
        Analytics.shared.track("agent_message_queued", teamID: teamId)
        Task { await refreshQueue() }
    }

    /// Reads the session queue: drops what the server ran or another device
    /// took back, and shows what still waits after a relaunch.
    func refreshQueue() async {
        guard isNativeRuntime else { return }
        let revision = queueRevision
        guard let queue = try? await mexericaQueue.read(),
              revision == queueRevision, takeBacksInFlight == 0 else { return }
        let mine = queue.messages.filter(\.mine)
        if !mine.isEmpty { waitedInQueue = true }
        if mine != serverQueued { serverQueued = mine }
        if queue.held != queueHold { queueHold = queue.held }
    }

    /// Takes a waiting message back off the queue. Its turn may already have
    /// started (404); anything else leaves it waiting.
    @discardableResult
    func unqueue(_ id: String) async -> Bool {
        guard let index = serverQueued.firstIndex(where: { $0.id == id }) else { return false }
        queueRevision += 1
        takeBacksInFlight += 1
        // A read that started while the DELETE was on its way is dropped too.
        defer {
            takeBacksInFlight -= 1
            queueRevision += 1
        }
        let item = serverQueued.remove(at: index)
        do {
            try await AgentChatAPI.unqueue(token: token, teamId: teamId, sessionId: sessionId, messageId: id)
            return true
        } catch AgentChatAPI.Conflict.other(_, _, let status) where status == 404 {
            return false
        } catch {
            if !serverQueued.contains(where: { $0.id == item.id }) {
                serverQueued.insert(item, at: min(index, serverQueued.count))
            }
            self.error = String(localized: "Couldn't take the message back. \(error.localizedDescription)")
            return false
        }
    }

    /// Sends a waiting message into the running turn; the server takes it off the queue.
    func steerQueued(_ id: String) async {
        guard canSteer, let item = serverQueued.first(where: { $0.id == id }), !steeringQueued.contains(id) else { return }
        steeringQueued.insert(id)
        defer { steeringQueued.remove(id) }
        let streamId = currentStreamId
        let assistantId = messages.last?.id
        do {
            let messageId = try await AgentChatAPI.steer(token: token, teamId: teamId, sessionId: sessionId, text: item.text, queuedId: id)
            queueRevision += 1
            serverQueued.removeAll { $0.id == id }
            Analytics.shared.track("agent_message_sent", teamID: teamId, properties: ["mode": "steer"])
            if currentStreamId == streamId, messages.last?.id == assistantId {
                appendSteering(id: messageId, text: item.text)
                lastSubmittedRowID = "steering.\(messageId)"
            }
        } catch {
            self.error = error.localizedDescription
            await refreshQueue()
        }
    }

    func removeQueued(at index: Int) {
        guard queued.indices.contains(index) else { return }
        queued.remove(at: index)
    }

    /// Hands a message to the running turn (`POST …/steer`). The runtime
    /// picks it up at its next prompt boundary; the transcript snapshot at
    /// the end of the turn shows it in place. The status that offered
    /// steering can be seconds old; the server decides from the live state,
    /// and a message it cannot steer waits in the queue for the next turn.
    private func steer(_ submission: ComposerSubmission, text: String) async {
        let streamId = currentStreamId
        let assistantId = messages.last?.id
        defer { steeringPending = false }
        do {
            let id = try await AgentChatAPI.steer(token: token, teamId: teamId, sessionId: sessionId, text: text)
            Analytics.shared.track("agent_message_sent", teamID: teamId, properties: ["mode": "steer"])
            if currentStreamId == streamId, messages.last?.id == assistantId {
                appendSteering(id: id, text: text)
                lastSubmittedRowID = "steering.\(id)"
            }
        } catch AgentChatAPI.Conflict.other(let code, _, _) where code == "runtime_steering_unavailable" {
            // The turn already ended: send it as a message; the server queues it if needed.
            await dispatch(text)
        } catch where AgentChatAPI.deliveryFailure(error).neverLeft && MexericaOfflineSend.shared.serves(self) {
            keepForLater(submission)
        } catch {
            self.error = error.localizedDescription
            unsent.append(submission)
        }
    }

    // MARK: - Model settings

    func refreshSessionConfig() async {
        // Reading model settings is allowed for conversation participants; writes remain owner-only.
        guard !isNew || isBot, isNativeRuntime, !sessionConfigSaving else { return }
        let request = UUID()
        sessionConfigRequest = request
        do {
            let incoming = try await AgentChatAPI.sessionConfig(token: token, teamId: teamId, sessionId: sessionId)
            guard sessionConfigRequest == request else { return }
            sessionConfig = incoming.retainingOptions(from: sessionConfig)
            sessionConfigError = nil
        } catch {
            guard sessionConfigRequest == request, !Task.isCancelled else { return }
            sessionConfigError = error.localizedDescription
        }
        await applyPendingModelSettings()
    }

    private func applyPendingModelSettings() async {
        guard ownsChat, !isStreaming, !sessionConfigSaving, sessionConfigError == nil,
              let config = sessionConfig, [.ready, .dormant].contains(config.status),
              !pendingModelSettings.isEmpty else { return }
        guard let next = config.nextSelection(in: &pendingModelSettings, streaming: isStreaming) else { return }
        await setSessionConfig(configId: next.id, value: next.value)
    }

    func setSessionConfig(configId: String, value: String) async {
        guard ownsChat, !sessionConfigSaving, sessionConfigError == nil, sessionConfig?.isEditable == true else { return }
        if isStreaming || sessionConfig?.status == .busy {
            pendingModelSettings[configId] = value
            return
        }
        sessionConfigSaving = true
        sessionConfigRequest = UUID()
        do {
            sessionConfig = try await AgentChatAPI.setSessionConfig(token: token, teamId: teamId, sessionId: sessionId, configId: configId, value: value)
            sessionConfigError = nil
        } catch {
            // Cancelled with the sheet that asked: not a failure, and nothing more to send.
            if Task.isCancelled { sessionConfigSaving = false; return }
            pendingModelSettings.removeAll()
            sessionConfigError = error.localizedDescription
        }
        sessionConfigSaving = false
        await applyPendingModelSettings()
    }

    func refreshResources() async {
        guard !isNew, let list = try? await AgentChatAPI.sessionResources(token: token, teamId: teamId, sessionId: sessionId) else { return }
        resources = list
    }

    /// The linked resources and the files the agent sent, read whenever this
    /// session takes in a transcript: on load and when a turn settles. Owned by
    /// the session like the load itself, so a view whose tasks stopped running
    /// cannot leave a chat without its file cards.
    private func refreshResourcesAndDownloads() async {
        await refreshResources()
        await refreshDownloads()
    }

    /// Moves this conversation to another agent, carrying its history.
    func move(to target: RuntimeInstance) async throws {
        guard canManage else { throw NuphosAPI.Failure.http(403, message: String(localized: "Only the task owner can move it."), serverCode: nil) }
        let moved = try await AgentChatAPI.moveRuntime(token: token, teamId: teamId, sessionId: sessionId, runtimeId: target.id)
        runtimeId = moved.runtimeId
        runtimeLabel = moved.runtimeLabel
        agentRuntime = moved.agentRuntime
        // Model settings belonged to the agent it left.
        sessionConfigRequest = UUID()
        sessionConfig = nil
        sessionConfigError = nil
        pendingModelSettings = [:]
        await refreshSessionConfig()
    }

    // MARK: - Sharing

    /// `agent/conversations/:id/participants` and `…/access`. Every call
    /// answers with the whole access state; the backend lets only the owner
    /// change it.
    func access(_ method: String, _ path: String = "participants") async throws -> SessionAccess {
        try await access(method, path, body: Optional<Int>.none)
    }

    func access<B: Encodable>(_ method: String, _ path: String = "participants", body: B?) async throws -> SessionAccess {
        try await AgentChatAPI.access(method, path, body: body, token: token, teamId: teamId, sessionId: sessionId)
    }

    /// The answer to the last sign-in ask, shown under the line that offered it.
    struct SignInAsk: Equatable {
        let runtimeId: String
        let status: String
        let asked: Bool
    }

    private(set) var signInAsk: SignInAsk?

    /// Asks whoever can sign this conversation's agent in, and says whom it asked.
    func askSignIn(runtimeId: String) async {
        do {
            let name = try await AgentChatAPI.runtimeSignInAsk(token: token, teamId: teamId, runtimeId: runtimeId, sessionId: sessionId)
            signInAsk = SignInAsk(runtimeId: runtimeId, status: String(localized: "Asked \(name). You can send once they sign it in."), asked: true)
        } catch {
            signInAsk = SignInAsk(runtimeId: runtimeId, status: error.localizedDescription, asked: false)
        }
    }

    func teamMembers() async throws -> [TeamMember] {
        try await NuphosAPI.teamMembers(token: token, teamId: teamId, includeRemoved: false)
    }

    // MARK: - Archive

    func rename(_ name: String) async throws {
        guard ownsChat else { throw NuphosAPI.Failure.http(403, message: String(localized: "Only the task owner can rename it."), serverCode: nil) }
        try await AgentChatAPI.rename(token: token, teamId: teamId, sessionId: sessionId, title: name)
        title = name
    }

    func setArchived(_ archived: Bool) async throws {
        guard canArchive else { throw NuphosAPI.Failure.http(403, message: "Only someone in the task can archive it.", serverCode: nil) }
        try await AgentChatAPI.setArchived(token: token, teamId: teamId, sessionId: sessionId, archived: archived)
        isArchived = archived
    }

    func setWatching(_ watching: Bool) async throws {
        try await AgentChatAPI.setWatching(token: token, teamId: teamId, sessionId: sessionId, watching: watching)
        isWatching = watching
    }

    private func dispatch(_ text: String) async {
        let message = ChatMessage.user(text)
        let submission = ComposerSubmission(text: text, attachments: [])
        let streamId = keepCopy(message, submission) ? KeptSend.turnId(message.id) : newId()
        let timing = UIEventLog.turnLatency(sessionId: sessionId, streamId: streamId, action: .send)
        await dispatch(message, title: text, submission: submission, streamId: streamId, timing: timing)
    }

    /// Who is signed in, shown on what they send until the server's own
    /// sender metadata for the message arrives.
    var me: ChatMessage.Sender? { didSet { updateReactionViewer() } }
    private(set) var sentHere: Set<String> = []

    private func dispatch(_ message: ChatMessage, title text: String, submission: ComposerSubmission,
                          streamId: String, timing: TurnLatency) async {
        sentHere.insert(message.id)
        let wasEmpty = messages.isEmpty
        // Send intent, matching Desktop; this is not a successful agent outcome.
        Analytics.shared.track("agent_message_sent", teamID: teamId, properties: [
            "attachment_count": submission.attachments.count,
            "mode": "send",
        ])
        if wasEmpty { Analytics.shared.track("agent_chat_started", teamID: teamId) }
        if !isNativeRuntime, let i = messages.lastIndex(where: { $0.role == .assistant }) {
            messages[i].supersedePendingApprovals()
            messages[i].finalizeIncompleteTools()
        }
        messages.append(message)
        lastSubmittedRowID = "user.\(message.id)"
        if wasEmpty {
            title = text.count > 32 ? String(text.prefix(32)) + "…" : text
        }
        error = nil
        stoppedByUser = false

        if wasEmpty, !(await confirmedFirstMode(message.id, submission, timing: timing)) {
            timing.finish(.cancelled)
            return
        }

        // The chat endpoint persists the user message after admission. Avoid
        // writing an optimistic row that a size check or proxy can reject.
        startTurn(TurnOptions(
            // Mexerica (MEP-725): sent again, a kept message attaches to the turn it already started.
            streamId: streamId,
            submission: (message.id, submission),
            permissionMode: wasEmpty ? permissionMode.rawValue : nil,
            agentRuntime: wasEmpty ? runtime?.provider.rawValue : nil,
            runtimeId: wasEmpty ? runtime?.id : nil,
            initialSessionConfig: wasEmpty ? initialSessionConfig : nil,
            mexericaProjectId: wasEmpty ? mexericaProjectId : nil
        ), timing: timing)
    }

    // MARK: - Approvals

    enum ApprovalDecision: Equatable {
        case once
        case deny
    }

    /// The waiting action in plain words (MEP-1830); the call stays as it is.
    func explainApproval(_ approvalId: String) async throws -> ApprovalExplanation {
        try await AgentChatAPI.explainApproval(token: token, teamId: teamId, sessionId: sessionId, approvalId: approvalId)
    }

    /// Answers an `approval-requested` tool call and resumes the turn.
    func decide(toolCallId: String, _ decision: ApprovalDecision) {
        guard canReply, let (mi, pi, part) = findTool(toolCallId) else { return }
        var updated = part
        updated.state = .approvalResponded
        updated.approval?.approved = decision != .deny
        updated.startedAt = Date.now.timeIntervalSince1970 * 1000
        messages[mi].parts[pi] = .tool(updated)
        error = nil

        let streamId = newId()
        turnLatency?.finish(.replaced)
        let timing = UIEventLog.turnLatency(sessionId: sessionId, streamId: streamId, action: .decision,
                                            continuing: turnLatency?.awaitsAnswer(toolCallId) == true ? turnLatency : nil)
        timing.answer(toolCallId, approved: decision != .deny)
        startTurn(TurnOptions(streamId: streamId, continueAfterInterruption: true, resumeReason: "approval-decision"), timing: timing)
    }

    /// Mexerica: the durations the server offers for the plan-progress read this call waits on.
    func planStatusRequest(_ toolCallId: String) -> PlanStatus.Request? {
        PlanStatus.request(runtimeObservation?.snapshot, toolCallId: toolCallId)
    }

    /// Mexerica: answers a plan-progress card on its own route; the turn goes on in the server and the poll follows it.
    func decide(_ request: PlanStatus.Request, _ answer: PlanStatus.Answer) {
        guard canReply, let (mi, pi, part) = findTool(request.toolCallId), part.state == .approvalRequested else { return }
        var updated = part
        updated.state = .approvalResponded
        updated.approval?.approved = answer != .deny
        updated.startedAt = Date.now.timeIntervalSince1970 * 1000
        messages[mi].parts[pi] = .tool(updated)
        error = nil
        let timing = turnLatency
        Task {
            do {
                try await PlanStatusAPI(token: token, teamId: teamId, botId: sessionId).decide(request, answer)
                timing?.answer(request.toolCallId, approved: answer != .deny)
            } catch {
                if let (mi, pi, now) = findTool(request.toolCallId), now.state == .approvalResponded { messages[mi].parts[pi] = .tool(part) }
                self.error = error.localizedDescription
            }
        }
    }

    // MARK: - Plans

    func plan(_ planId: String) async throws -> Plan {
        try await AgentChatAPI.plan(token: token, teamId: teamId, planId: planId)
    }

    /// The backend wakes the agent once the approval completes the plan's gate.
    func approvePlan(_ planId: String) async throws -> Plan {
        let updated = try await AgentChatAPI.updatePlan(token: token, teamId: teamId, planId: planId, status: "approved")
        Analytics.shared.track("agent_plan_approved", teamID: teamId, properties: ["plan_id": planId])
        return updated
    }

    func rejectPlan(_ planId: String) async throws -> Plan {
        let updated = try await AgentChatAPI.updatePlan(token: token, teamId: teamId, planId: planId, status: "rejected")
        Analytics.shared.track("agent_plan_rejected", teamID: teamId, properties: ["plan_id": planId])
        return updated
    }

    func requestPlanChanges(_ reason: String) {
        send("Requested changes to the plan. \(reason)")
    }

    // MARK: - Stop

    /// Mexerica (MEP-1429): the first turn's mode, asked again; false when Stop came meanwhile, and the turn does not go out.
    private func confirmedFirstMode(_ id: String, _ submission: ComposerSubmission?, timing: TurnLatency) async -> Bool {
        guard permissionMode == .bypass, let confirm = confirmFirstMode else { return true }
        firstTurn.start(id: id, submission: submission)
        timing.runtime(awaitsPerson: true, hasPlan: false, modelEvent: false)
        let mode = await confirm()
        timing.runtime(awaitsPerson: false, hasPlan: false, modelEvent: false)
        guard firstTurn.finish(id: id) else { return false }
        permissionMode = mode
        confirmedOffline(id, mode)
        return true
    }

    /// Asks the runtime to stop. The stream stays open: the runtime closes
    /// the turn with its own terminal frames (and persists what it did). If
    /// those never come, the turn is closed locally after the last probe.
    func stop() {
        if let id = messages.last?.id, firstTurn.stop(messages: &messages, failed: &failedSubmission) { MexericaOfflineSend.shared.sender.discard(id); stoppedByUser = true; return }
        if isNativeRuntime {
            // The button showed for a status that may be seconds old; the
            // server decides from the live one, and its refusal (a turn that
            // already ended) shows as an alert rather than a silent tap.
            guard !readOnly, !isStopping else { return }
            isStopping = true
            stopRefusal = nil
            Task {
                defer { isStopping = false }
                do {
                    if try await AgentChatAPI.cancelRuntime(token: token, teamId: teamId, sessionId: sessionId) == "runtime_unreachable" {
                        stopNotice = String(localized: "The runtime didn't respond; the turn was stopped here.")
                    }
                    // Show the stopped turn now, not at the next idle poll.
                    let observedAt = ProcessInfo.processInfo.systemUptime
                    if let detail = try? await NuphosAPI.conversationDetail(token: token, teamId: teamId, sessionId: sessionId, tail: 1) {
                        receiveRuntime(detail.runtimeState, observedAt: observedAt)
                    }
                } catch { stopRefusal = error.localizedDescription }
            }
            return
        }
        guard transportStreaming, !isStopping else { return }
        stoppedByUser = true
        isStopping = true
        phaseLabel = String(localized: "Stopping…")
        queued = []
        guard let streamId = currentStreamId else { forceLocalStop(); return }
        endedStreamId = streamId
        Task { [weak self] in
            guard let self else { return }
            let status = await AgentChatAPI.abort(token: token, streamId: streamId)
            if status == .failed { forceLocalStop(); return }
            for delay in [1.0, 5.0, 15.0] {
                try? await Task.sleep(for: .seconds(delay))
                guard transportStreaming, currentStreamId == streamId else { return }
                let detail = try? await NuphosAPI.conversationDetail(token: token, teamId: teamId, sessionId: sessionId, tail: 1)
                if let detail, detail.activeRun?.streamId != streamId { forceLocalStop(); return }
            }
            if transportStreaming, currentStreamId == streamId { forceLocalStop() }
        }
    }

    /// The pre-runtime stop: close the reply here and persist it ourselves.
    private func forceLocalStop() {
        guard transportStreaming else { isStopping = false; return }
        turnLatency?.finish(.cancelled)
        streamTask?.cancel()
        streamTask = nil
        cancelBacklogFlush()
        if let i = messages.lastIndex(where: { $0.role == .assistant }) {
            messages[i].finalizeIncompleteTools(errorText: String(localized: "Stopped by user."))
            messages[i].stoppedByUser = true
            closeStreamingParts(at: i)
        }
        transportStreaming = false
        isStopping = false
        phaseLabel = nil
        currentStreamId = nil
        scheduleTranscriptSync(after: .milliseconds(250))
        Task { await reloadFromServer() }
    }

    // MARK: - Turn loop

    struct TurnOptions {
        var streamId: String
        var submission: (id: String, submission: ComposerSubmission)?
        var explicitResume = false
        var resumeFrom = 0
        var continueAfterInterruption = false
        var resumeReason: String?
        var permissionMode: String?
        var agentRuntime: String?
        var runtimeId: String?
        var initialSessionConfig: [String: String]?
        var mexericaProjectId: String?
    }

    private enum TurnResult {
        case completed(sawTurnComplete: Bool, paused: Paused?)
        /// The server holds the message in the session queue; the idle poll
        /// follows its turn when it starts.
        case queued
        /// Mexerica (MEP-725): the connection failed before the server took the message; it leaves this device by itself.
        case kept
        /// The turn's stream is gone but a run is live: attach to that one.
        case follow(String)
        case failed(String)
        case aborted
    }

    private struct Paused {
        var reason: String
        var detail: JSONValue?
        var autoResumable: Bool { reason == "model-silence" || reason == "tool-execution-timeout" }
    }

    /// The chat left the screen. A stream left following a run here is not
    /// read off screen; the next open reads the conversation again and
    /// replays the run. A turn this device started keeps its stream until it ends.
    func leave() {
        guard following else { return }
        turnLatency?.finish(.detached)
        streamTask?.cancel()
        streamTask = nil
        // Not attached any more: if this view comes back, its idle poll follows the run again.
        transportStreaming = false
        currentStreamId = nil
    }

    private func startTurn(_ options: TurnOptions, timing: TurnLatency? = nil) {
        turnLatency?.finish(.replaced)
        let measurement = timing ?? UIEventLog.turnLatency(
            sessionId: sessionId, streamId: options.streamId, action: .follow,
            continuing: turnLatency?.streamId == options.streamId ? turnLatency : nil)
        turnLatency = measurement
        streamTask?.cancel()
        failedSend = nil
        following = options.explicitResume
        cancelBacklogFlush()
        transportStreaming = true
        isStopping = false
        stoppedByUser = false
        error = nil
        currentStreamId = options.streamId
        awaitingAdmission = isNativeRuntime && !options.explicitResume
        streamTask = Task { [weak self] in
            guard let self else { return }
            var options = options
            while true {
                let result = await TurnLatency.$current.withValue(measurement) {
                    await runTurn(options)
                }
                if Task.isCancelled, let id = options.submission?.id {
                    if stoppedByUser { MexericaOfflineSend.shared.sender.discard(id) } else { handOver(id) }
                }
                guard !Task.isCancelled, currentStreamId == options.streamId else { return }
                if case .completed = result { endedStreamId = options.streamId }
                switch result {
                case .aborted:
                    // A cancelled URL request without task cancellation is only a lost subscription.
                    finishTurn(error: nil, outcome: .detached)
                    return
                case .queued:
                    // No reply comes on this stream; the queued turn's own does.
                    queuedSends += 1
                    if let i = streamAssistantIndex, messages.indices.contains(i) { messages.remove(at: i) }
                    streamAssistantIndex = nil
                    // The message leaves the transcript for the queue strip until its turn runs.
                    if let pending = options.submission {
                        messages.removeAll { $0.id == pending.id }
                        showQueued(.init(id: pending.id, mine: true, text: pending.submission.text))
                        mexericaQueue.noteQueued(pending.id, attachments: !pending.submission.attachments.isEmpty)
                    }
                    finishTurn(error: nil, outcome: .queued)
                    return
                case .kept:
                    let next = queued
                    queued = []
                    if let id = options.submission?.id {
                        messages.removeAll { $0.id == id }
                        handOver(id)
                    }
                    for text in next { keepForLater(ComposerSubmission(text: text, attachments: [])) }
                    finishTurn(error: nil, outcome: .offline)
                    return
                case .failed(let message):
                    failedSend = options.submission
                    finishTurn(error: message)
                    return
                case .follow(let streamId):
                    startTurn(TurnOptions(streamId: streamId, explicitResume: true))
                    return
                case .completed(let sawTurnComplete, let paused):
                    if stoppedByUser || paused?.reason == "stopped-by-user" {
                        finishTurn(error: nil, outcome: .cancelled)
                        return
                    }
                    if !isNativeRuntime, !sawTurnComplete, paused == nil || paused!.autoResumable, autoResumeAttempts < 10 {
                        autoResumeAttempts += 1
                        finalizeOrphans()
                        options = TurnOptions(streamId: newId(), continueAfterInterruption: true)
                        currentStreamId = options.streamId
                        continue
                    }
                    if !sawTurnComplete, let paused {
                        finishTurn(error: describeStall(paused))
                        return
                    }
                    finishTurn(error: nil)
                    return
                }
            }
        }
    }

    private func finishTurn(error message: String?, outcome: TurnLatency.End = .completed) {
        awaitingAdmission = false
        if !isNativeRuntime { finalizeOrphans() }
        if let i = messages.lastIndex(where: { $0.role == .assistant }) {
            closeStreamingParts(at: i)
            if stoppedByUser { messages[i].stoppedByUser = true }
        }
        let wasStopped = stoppedByUser
        // Over: a reopen reads this chat again, and a store may let it go.
        streamTask = nil
        transportStreaming = false
        isStopping = false
        phaseLabel = nil
        currentStreamId = nil
        if let message {
            error = message
            scheduleTranscriptSync(after: .milliseconds(250))
        } else if !isNativeRuntime, !wasStopped, let last = messages.last, last.role == .assistant, !last.hasRenderableContent {
            error = String(localized: "The runtime returned an empty reply.")
            scheduleTranscriptSync(after: .milliseconds(250))
        }

        let result: TurnLatency.End = outcome == .completed && error != nil ? .failed : outcome
        turnLatency?.finish(wasStopped ? .cancelled : result)
        Task { await turnPause.read() }
        Task {
            if message == nil || wasStopped { await reloadFromServer() }
            await refreshResourcesAndDownloads()
            if isNativeRuntime {
                await refreshSessionConfig()
                await refreshQueue()
            }
            if !isNativeRuntime, message == nil, !wasStopped, !queued.isEmpty {
                let next = queued.removeFirst()
                await dispatch(next)
            }
        }
    }

    /// After a turn the server holds the canonical transcript (its own ids
    /// for assistant and steered messages); adopt it when it has at least
    /// what we have.
    func reloadFromServer() async {
        try? await Task.sleep(for: .milliseconds(400))
        guard !transportStreaming, !submitting else { return }
        let previousSignature = signature()
        let observedAt = ProcessInfo.processInfo.systemUptime
        guard let detail = try? await NuphosAPI.conversationDetail(token: token, teamId: teamId, sessionId: sessionId) else { return }
        guard !transportStreaming, !submitting, signature() == previousSignature else { return }
        receiveRuntime(detail.runtimeState, observedAt: observedAt)
        adoptTranscript(from: detail, observedAt: observedAt)
    }

    /// Replaces the transcript with the server's, even when it holds fewer
    /// messages than this one.
    private func adoptServerTranscript() async {
        guard let detail = try? await NuphosAPI.conversationDetail(token: token, teamId: teamId, sessionId: sessionId) else { return }
        messages = detail.messages
        baseIndex = detail.messagesFirstIndex ?? 0
        followRewinds(detail)
        rewound = false
    }

    private func followRewinds(_ detail: AgentConversationDetail) {
        if rewinder.follow(detail) { rewound = true }
    }

    private func adoptTranscript(from detail: AgentConversationDetail, observedAt: TimeInterval) {
        serverTail = ServerTail(detail)
        // Mexerica: what this device kept is only words, so the server's messages replace it whole.
        if fromDevice {
            rewound = true
            if detail.messages.isEmpty { messages = []; baseIndex = 0 }
        }
        fromDevice = false
        followRewinds(detail)
        setAsideUnsent(from: detail)
        let serverTotal = (detail.messagesFirstIndex ?? 0) + detail.messages.count
        let localTotal = baseIndex + messages.count
        guard rewound || serverTotal >= localTotal, !detail.messages.isEmpty else { return }
        // The answer went on by itself after a restart: nothing to ask for.
        if serverTotal > localTotal, detail.messages.last?.role == .assistant, error == describeStall(Paused(reason: "shutdown", detail: nil)) { error = nil }

        let serverBase = detail.messagesFirstIndex ?? 0
        let adopted: [ChatMessage]
        if rewound {
            adopted = detail.messages
            rewound = false
        } else if isNativeRuntime {
            adopted = RuntimeTranscript.reconcile(server: detail.messages, serverBase: serverBase, local: messages, localBase: baseIndex)
        } else if serverTotal == localTotal, serverBase == baseIndex,
           zip(detail.messages, messages).allSatisfy({ $0.role == $1.role }) {
            adopted = zip(detail.messages, messages).map { server, local in
                var m = local
                m.id = server.id
                m.createdAt = server.createdAt ?? local.createdAt
                m.feedback = server.feedback ?? local.feedback
                m.metadata = server.metadata
                m.reactions = server.reactions
                return m
            }
        } else {
            adopted = detail.messages
        }
        // The idle poll lands here every few seconds with what is already shown.
        // Writing it anyway redraws the whole transcript.
        if adopted != messages { messages = adopted }
        if baseIndex != serverBase { baseIndex = serverBase }
        adoptRuntime(from: detail, observedAt: observedAt)
        lastSyncedSignature = signature()
    }

    private(set) var promptSuggestion: String?
    private(set) var nextPrompt: NextPromptCapability?
    private var dismissedNextPrompt: NextPromptOffer?
    private var nextPromptChangedAt: TimeInterval = 0

    var nextPromptOffer: NextPromptOffer? {
        guard canSubmit, !isStreaming, !isArchived, !isBot, editingSubmission == nil else { return nil }
        return NextPromptOffer.select(
            scope: "\(teamId):\(sessionId)", legacyId: messages.last?.id,
            text: promptSuggestion, capability: nextPrompt, dismissed: dismissedNextPrompt
        )
    }

    func dismissNextPrompt(_ expected: NextPromptOffer) -> Bool {
        guard nextPromptOffer == expected else { return false }
        dismissedNextPrompt = expected
        return true
    }

    func setNextPromptGeneration(_ enabled: Bool) async throws -> Bool {
        guard let capability = nextPrompt,
              try await NextPromptAPI.setGeneration(enabled, capability: capability, token: token, teamId: teamId, sessionId: sessionId)
        else { return false }
        nextPromptChangedAt = ProcessInfo.processInfo.systemUptime
        nextPrompt = .init(version: 1, generationEnabled: enabled, canManageGeneration: true, shared: capability.shared, suggestionId: nil)
        promptSuggestion = nil
        return true
    }

    private func adoptRuntime(from detail: AgentConversationDetail, observedAt: TimeInterval = .infinity) {
        if observedAt >= nextPromptChangedAt {
            nextPrompt = detail.nextPrompt
            promptSuggestion = detail.activeRun == nil ? detail.promptSuggestion : nil
        }
        if let t = detail.title, !t.isEmpty, t != title { title = t }
        isOwner = detail.isOwner ?? false
        manages = detail.canManage ?? isOwner
        readOnly = detail.readOnly ?? true
        if let r = detail.agentRuntime { agentRuntime = r }
        if let id = detail.runtimeId { runtimeId = id }
        if let l = detail.runtimeLabel { runtimeLabel = l }
        timelineEvents = detail.timelineEvents
        waitingAnswers = Dictionary(detail.waitingAnswers.map { ($0.requestId, $0.note) }, uniquingKeysWith: { first, _ in first })
        isArchived = detail.archivedAt != nil
        isWatching = detail.watching
        followRewinds(detail)
    }

    /// Something here moves on without the server announcing it.
    var movesOn: Bool { isStreaming || waitsForConnection || loadError != nil || !serverQueued.isEmpty }

    /// Idle poll: the Claude Code runtime can start turns on its own
    /// (scheduled wake-ups); attach to them, or pick up what it persisted.
    func pollWhileIdle(pause: () async -> Void = { try? await Task.sleep(for: .seconds(3)) }) async {
        if !isNew { Task { await turnPause.read() } }
        while !Task.isCancelled {
            await pause()
            if waitsForConnection, !Task.isCancelled { await load() }
            guard !Task.isCancelled, loaded, loadError == nil, !isNew, !submitting else { continue }
            Task { await turnPause.read(olderThan: TurnPauses.sessionLifetime) }
            let observedAt = ProcessInfo.processInfo.systemUptime
            let previousSignature = signature()
            let attached = attachedStreamId
            // Most ticks find nothing new. One message answers that; the full
            // tail (hundreds of KB, decoded on the main thread) is read only
            // when the conversation moved or a run is live.
            guard let head = try? await NuphosAPI.conversationDetail(token: token, teamId: teamId, sessionId: sessionId, tail: 1, displayed: false) else { continue }
            let moved = fromDevice || (head.activeRun.map { $0.streamId != endedStreamId } ?? false) || ServerTail(head) != serverTail || rewound || rewinder.differs(from: head.rewinds)
            guard let detail = moved ? try? await NuphosAPI.conversationDetail(token: token, teamId: teamId, sessionId: sessionId) : head else { continue }
            guard !Task.isCancelled else { return }
            receiveRuntime(detail.runtimeState, observedAt: observedAt)
            adoptRuntime(from: detail, observedAt: observedAt)
            // A waiting message leaves the strip once its turn starts, and a usage hold once it lifts.
            // A Trigger's turn can be held before it shows here, so a moved transcript reads it too.
            if moved || !serverQueued.isEmpty || queueHold != nil { await refreshQueue() }
            if !pendingModelSettings.isEmpty { await refreshSessionConfig() }
            guard moved, !submitting, attachedStreamId == attached else { continue }
            let follow = RuntimeTranscript.runToFollow(active: detail.activeRun?.streamId, attached: attached, stopped: endedStreamId)
            let mayMove = attached == nil ? signature() == previousSignature : isNativeRuntime && !awaitingAdmission
            if let follow, mayMove {
                setAsideUnsent(from: detail)
                RuntimeTranscript.adopt(
                    snapshot: detail.messages,
                    firstIndex: detail.messagesFirstIndex,
                    messages: &messages,
                    baseIndex: &baseIndex
                )
                rewound = false
                startTurn(TurnOptions(streamId: follow, explicitResume: true, resumeFrom: 0))
                continue
            }
            guard attached == nil, signature() == previousSignature else { continue }
            // The runtime state above and the messages it goes with land in
            // one update: a turn that starts never shows the last reply as
            // live (and unfolded) before the message that started it.
            adoptTranscript(from: detail, observedAt: observedAt)
            await refreshResourcesAndDownloads()
        }
    }

    private var attachedStreamId: String? { transportStreaming ? currentStreamId : nil }

    private func appendSteering(id: String, text: String, metadata: JSONValue? = nil) {
        RuntimeTranscript.steering(id: id, text: text, metadata: metadata, messages: &messages)
    }

    /// One connection attempt loop for a turn — reconnects, fresh retries
    /// and transcript rebases happen inside; returns once the turn is over.
    private func runTurn(_ options: TurnOptions) async -> TurnResult {
        var resumeFrom = options.resumeFrom
        var reconnects = 0
        var freshRetries = 0
        var idleTimeouts = 0
        var gatewayRetries = 0
        var notReadyRetries = 0
        var forceFresh = false
        var fallback = ResumeFallback()
        var accepted = false
        var sendFullTranscript = false
        var rebaseTo: Int?
        var toolExecutionMayHaveStarted = false
        var sawTurnComplete = false
        var paused: Paused?
        var lastErrorText: String?
        let keeps = { [self] in !accepted && isKept(options.submission?.id) }
        streamAssistantIndex = nil
        streamReducer = nil
        backlog = StreamBacklog()

        while !Task.isCancelled {
            let shouldResume = !forceFresh && ResumeFallback.resumes(explicit: options.explicitResume, reconnects: reconnects, framesReceived: resumeFrom)
            forceFresh = false

            let window = ChatMessage.transcriptWindow(messages, base: rebaseTo ?? baseIndex, full: sendFullTranscript)
            let firstPost = resumeFrom == 0 && !accepted
            let body = AgentChatAPI.ChatRequest(
                id: sessionId,
                teamId: teamId,
                messages: window.messages.map(\.forWire),
                baseIndex: window.baseIndex > 0 ? window.baseIndex : nil,
                streamId: options.streamId,
                resume: shouldResume,
                resumeFrom: resumeFrom,
                continueAfterInterruption: options.continueAfterInterruption && firstPost ? true : nil,
                resumeReason: firstPost ? options.resumeReason : nil,
                permissionMode: options.permissionMode,
                credentialAccess: credentialAccess?.json,
                agentRuntime: firstPost ? options.agentRuntime : nil,
                runtimeId: firstPost ? options.runtimeId : nil,
                initialSessionConfig: firstPost ? options.initialSessionConfig : nil,
                clientCapabilities: Self.clientCapabilities,
                mexericaProjectId: firstPost ? options.mexericaProjectId : nil
            )

            var needsFreshRetry = false
            var terminal = false

            do {
                defer { applyFrames(backlog.flush()) }
                try Task.checkCancellation()
                let request = try AgentChatAPI.chatRequest(token: token, body: body)
                TurnLatency.current?.request(resume: shouldResume || options.continueAfterInterruption)
                for try await event in SSEClient.events(for: request) {
                    if Task.isCancelled { return .aborted }
                    guard event.data != "[DONE]", let frame = JSONValue.parse(event.data),
                          let type = frame["type"]?.stringValue else { continue }
                    if !accepted, let id = options.submission?.id { MexericaOfflineSend.shared.sender.accepted(id) }
                    accepted = true
                    TurnLatency.current?.receive(frame, type: type)

                    resumeFrom += 1
                    if type == "error" {
                        let code = frame["errorCode"]?.stringValue
                        if code == "stream_unresumable" { endedStreamId = options.streamId }
                        // The stream is gone, not failed: the server holds what the run did, so the turn ends
                        // quietly and the transcript is read, as for a run that completed.
                        if code == "stream_unresumable", sawTurnComplete || isNativeRuntime { continue }
                        if code == "chat_model_incompatible" { return .failed(MexericaReplyFailure.Reason.chat_model_incompatible.text) }
                        if let text = MexericaReplyFailure.noModelText(frame["errorText"]?.stringValue) { return .failed(text) }
                        lastErrorText = frame["errorText"]?.stringValue ?? String(localized: "The runtime hit an error.")
                        // A signed-out or out-of-usage agent runtime is not transient:
                        // every fresh retry re-hits the same refusal, so fail with the
                        // guidance the backend already wrote.
                        if code == "runtime_auth_required" || code == "runtime_usage_exhausted" {
                            return .failed(lastErrorText ?? String(localized: "The runtime hit an error."))
                        }
                        // Another turn took the runtime after admission; the server
                        // put the message back at the head of the session queue.
                        if code == "message_queued" { return .queued }
                        needsFreshRetry = true
                        continue
                    }

                    reconnects = 0
                    idleTimeouts = 0

                    if type == "atlas-stream-done" {
                        if !needsFreshRetry { terminal = true }
                        break
                    }
                    if ["tool-input-available", "tool-output-available", "tool-output-error", "tool-approval-request"].contains(type) {
                        toolExecutionMayHaveStarted = true
                    }
                    if type == "atlas-turn-complete" { sawTurnComplete = true }
                    if type == "atlas-turn-paused" {
                        paused = Paused(reason: frame["reason"]?.stringValue ?? "other", detail: frame["detail"])
                    }
                    autoResumeAttempts = 0
                    applyFrames(backlog.receive(frame, type: type, at: Date()))
                    scheduleBacklogFlush()
                }
            } catch SSEClient.Failure.queued {
                if let id = options.submission?.id { MexericaOfflineSend.shared.sender.accepted(id) }
                return .queued
            } catch is CancellationError {
                return .aborted
            } catch let urlError as URLError where urlError.code == .cancelled {
                return keeps() && !Task.isCancelled ? .kept : .aborted
            } catch is ChatPayload.TooLarge {
                if !accepted && !shouldResume && reconnects == 0 { rejectUnadmittedSubmission(options.submission) }
                return .failed(ChatPayload.tooLargeMessage)
            } catch SSEClient.Failure.badStatus(let status, let bodyText) {
                if status == 413 {
                    if !accepted && !shouldResume && reconnects == 0 { rejectUnadmittedSubmission(options.submission) }
                    return .failed(ChatPayload.tooLargeMessage)
                }
                debugLog("HTTP \(status)")
                NuphosAPI.noteLegalConsent(status: status, data: Data((bodyText ?? "").utf8), token: token)
                if keeps(), status == 429 || status >= 500, case .other = AgentChatAPI.conflict(status: status, body: bodyText) { return .kept }
                if fallback.sendsFresh(status: status, body: bodyText, resumed: shouldResume, framesReceived: resumeFrom, explicit: options.explicitResume, nativeRuntime: isNativeRuntime) {
                    // The stream is gone, not the turn: the run may have ended or
                    // moved on. Asking again would make the agent answer twice.
                    if case .streamNotResumable = AgentChatAPI.conflict(status: status, body: bodyText) {
                        guard let detail = try? await NuphosAPI.conversationDetail(token: token, teamId: teamId, sessionId: sessionId) else {
                            return .failed(AgentChatAPI.Conflict.streamNotResumable.localizedDescription)
                        }
                        let sent = messages.last { $0.role == .user }?.id
                        let next = ResumeFallback.afterStreamGone(stored: detail.messages, activeRun: detail.activeRun?.streamId, sent: sent)
                        if next != .resend {
                            RuntimeTranscript.adopt(snapshot: detail.messages, firstIndex: detail.messagesFirstIndex, messages: &messages, baseIndex: &baseIndex)
                        }
                        switch next {
                        case .follow(let streamId): return .follow(streamId)
                        case .replied: return .completed(sawTurnComplete: true, paused: nil)
                        case .resend: break
                        }
                    }
                    forceFresh = true
                    continue
                }
                let conflict = AgentChatAPI.conflict(status: status, body: bodyText)
                switch conflict {
                case .transcriptOutOfSync(let stored) where !sendFullTranscript:
                    if let stored, rebaseTo == nil { rebaseTo = stored } else { sendFullTranscript = true }
                    continue
                // A send the server queue does not take (a new conversation, a
                // continuation) can still meet a runtime that is starting up.
                case .runtimeNotReady where !accepted && notReadyRetries < 30:
                    notReadyRetries += 1
                    phaseLabel = String(localized: "Waiting for the runtime to be ready…")
                    try? await Task.sleep(for: backoff(notReadyRetries, base: 0.5, max: 3))
                    continue
                // A restart answers so for longer than one try: a run already followed waits as for any lost connection.
                case .other(_, _, let code) where isNativeRuntime && (accepted || options.explicitResume) && reconnects < 20 && [502, 503, 504, 520, 521, 522, 523, 524].contains(code):
                    reconnects += 1
                    phaseLabel = String(localized: "Reconnecting…")
                    try? await Task.sleep(for: backoff(reconnects, base: 0.5, max: 3))
                    continue
                case .other(_, _, let code) where reconnects == 0 && [502, 503, 504, 520, 521, 522, 523, 524].contains(code) && gatewayRetries < 3:
                    gatewayRetries += 1
                    try? await Task.sleep(for: backoff(gatewayRetries, base: 0.7, max: 5))
                    if !isNativeRuntime && !options.explicitResume { forceFresh = true; resumeFrom = 0 } else { reconnects += 1 }
                    continue
                // The runtime refused the start and the server put the message back
                // in its queue: it was not refused, so it is not a failed send.
                case .other(let code, _, _) where code == "message_queued":
                    return .queued
                case .other(let code, _, _) where code == "invalid_message_batch" && !accepted:
                    // Messages here the server never stored: take the server's transcript.
                    rejectUnadmittedSubmission(options.submission)
                    await adoptServerTranscript()
                    return .failed(String(localized: "This task changed elsewhere and was reloaded. Retry to send your message."))
                // As with an expired stream frame: the run is gone, not failed, so the turn ends quietly.
                case .streamNotResumable where isNativeRuntime:
                    endedStreamId = options.streamId
                    return .completed(sawTurnComplete: true, paused: nil)
                default:
                    if case .streamNotResumable = conflict { endedStreamId = options.streamId }
                    // Only a send the server refused, never one it queued or already runs.
                    if !accepted && !shouldResume && reconnects == 0 { rejectUnadmittedSubmission(options.submission) }
                    return .failed(conflict.localizedDescription)
                }
            } catch SSEClient.Failure.frameTimeout {
                return .failed(SSEClient.Failure.frameTimeout.localizedDescription)
            } catch SSEClient.Failure.idleTimeout {
                debugLog("idle timeout")
                if keeps() { return .kept }
                idleTimeouts += 1
                if idleTimeouts > 3 { return .failed(String(localized: "The connection kept going quiet; please try again.")) }
                reconnects += 1
                continue
            } catch {
                if Task.isCancelled { return .aborted }
                debugLog("stream error")
                if keeps() { return .kept }
                reconnects += 1
                phaseLabel = String(localized: "Reconnecting…")
                if reconnects > 20 { return .failed(error.localizedDescription) }
                try? await Task.sleep(for: backoff(reconnects, base: 0.5, max: 5))
                continue
            }

            if Task.isCancelled { return .aborted }

            if needsFreshRetry {
                if isNativeRuntime || options.explicitResume || toolExecutionMayHaveStarted {
                    return .failed(lastErrorText ?? String(localized: "The runtime hit an error."))
                }
                freshRetries += 1
                if freshRetries > 3 { return .failed(lastErrorText ?? String(localized: "The runtime hit an error.")) }
                // Drop the partial reply and start the turn over.
                if let i = streamAssistantIndex, messages.indices.contains(i) { messages.remove(at: i) }
                streamAssistantIndex = nil
                streamReducer = nil
                forceFresh = true
                resumeFrom = 0
                try? await Task.sleep(for: backoff(freshRetries, base: 0.6, max: 4))
                continue
            }

            if terminal || sawTurnComplete {
                return .completed(sawTurnComplete: sawTurnComplete, paused: paused)
            }

            if keeps() { return .kept }
            // Closed without a terminal frame: reconnect and resume.
            debugLog("stream closed without terminal frame (frames so far: \(resumeFrom))")
            reconnects += 1
            phaseLabel = String(localized: "Reconnecting…")
            if reconnects > 20 { return .failed(String(localized: "Lost the connection to Mexerica.")) }
            try? await Task.sleep(for: backoff(reconnects, base: 0.5, max: 5))
        }
        return .aborted
    }

    /// Routes one frame: SDK frames into the streamReducer, Atlas frames into
    /// session state.
    private func handle(frame: JSONValue, type: String) {
        switch type {
        case "runtime-state":
            awaitingAdmission = false
            let age = max(0, Date.now.timeIntervalSince1970 - (frame["emittedAt"]?.numberValue ?? 0) / 1000)
            receiveRuntime(frame["snapshot"], observedAt: ProcessInfo.processInfo.systemUptime - age)
            if let state = runtimeObservation, state.snapshot == frame["snapshot"], !state.unavailable {
                TurnLatency.current?.runtime(awaitsPerson: state.awaitsPerson, hasPlan: state.phase == "plan" && state.ownWords != nil)
            }
            return
        case "data-steering":
            if let id = frame["data"]?["id"]?.stringValue, let text = frame["data"]?["text"]?.stringValue {
                appendSteering(id: id, text: text, metadata: frame["data"]?["metadata"])
                if let i = streamAssistantIndex, messages.indices.contains(i) { streamReducer?.message.parts = messages[i].parts }
            }
            return
        case "phase":
            if !isStopping { phaseLabel = Self.phaseLabel(frame["phase"]?.stringValue) }
            return
        case "atlas-turn-complete", "atlas-turn-paused":
            awaitingAdmission = false
            if (frame["turnKey"]?.stringValue ?? currentStreamId) != nil {
                ConversationUnread.forAccount(token).observe(team: teamId, session: sessionId)
            }
            phaseLabel = nil
            return
        case "atlas-turn-guard":
            turnPause.hear(frame)
            return
        case "atlas-transcript-tail":
            // The server's authoritative copy of this turn, starting at
            // conversation index `messagesFirstIndex`. Earlier history stays.
            guard let raw = frame["messages"]?.arrayValue,
                  let first = frame["messagesFirstIndex"]?.numberValue else { return }
            let decoded = raw.enumerated().map { index, value in
                (try? JSONEncoder().encode(value)).flatMap { try? Self.snapshotDecoder.decode(ChatMessage.self, from: $0) }
                    ?? .unreadable(at: Int(first) + index)
            }
            // A tail that does not meet the loaded history waits for the next refresh.
            let kept = Int(first) - baseIndex
            guard !decoded.isEmpty, kept >= 0, kept <= messages.count else { return }
            messages = Array(messages.prefix(kept)) + decoded
            streamAssistantIndex = messages.lastIndex { $0.role == .assistant }
            streamReducer = streamAssistantIndex.map { UIStreamReducer(message: messages[$0]) }
            lastSyncedSignature = signature()
            transcriptOwnedByServer = true
            return
        case "turn-interrupted":
            guard let part = ChatPart.TurnInterruptedPart(json: frame) else { return }
            if streamAssistantIndex == nil {
                let m = ChatMessage(role: .assistant, parts: [])
                messages.append(m)
                streamAssistantIndex = messages.count - 1
                streamReducer = UIStreamReducer(message: m)
            }
            guard let i = streamAssistantIndex else { return }
            messages[i].parts.removeAll { if case .turnInterrupted(let p) = $0 { return p.id == part.id }; return false }
            messages[i].parts.append(.turnInterrupted(part))
            streamReducer?.message.parts = messages[i].parts
            return
        case "atlas-turn-start":
            // A new turn answers an open pause.
            if !turnPause.items.isEmpty { Task { await turnPause.read() } }
            guard let raw = frame["messages"]?.arrayValue else { return }
            let input = raw.compactMap { value -> ChatMessage? in
                guard let data = try? JSONEncoder().encode(value) else { return nil }
                return try? Self.snapshotDecoder.decode(ChatMessage.self, from: data)
            }
            RuntimeTranscript.userTurn(input, messages: &messages)
            streamAssistantIndex = nil
            streamReducer = nil
            return
        case "atlas-autonomous-turn-start":
            let messageId = frame["messageId"]?.stringValue ?? "autonomous:\(currentStreamId ?? sessionId)"
            let i = RuntimeTranscript.autonomous(messageId, messages: &messages)
            streamAssistantIndex = i
            streamReducer = UIStreamReducer(message: messages[i])
            return
        case "authorization-decision":
            guard let callId = frame["toolCallId"]?.stringValue, let (mi, pi, part) = findTool(callId) else { return }
            var t = part
            t.authorization = frame
            messages[mi].parts[pi] = .tool(t)
            return
        case "memory-ingest":
            applyMemoryIngest(frame, assistantIndex: streamAssistantIndex)
            return
        case "memory-provenance":
            applyMemoryProvenance(frame)
            return
        default:
            break
        }

        // A replay start targets its original message, never another bubble.
        if type == "start", let id = frame["messageId"]?.stringValue,
           let i = messages.firstIndex(where: { $0.id == id }) {
            messages[i].parts = []
            streamAssistantIndex = i
            streamReducer = UIStreamReducer(message: messages[i])
        }
        // SDK frame → the assistant message being built.
        if streamAssistantIndex == nil {
            let m = ChatMessage(role: .assistant, parts: [])
            messages.append(m)
            streamAssistantIndex = messages.count - 1
            streamReducer = UIStreamReducer(message: m)
        }
        guard let i = streamAssistantIndex, messages.indices.contains(i) else { return }
        if streamReducer == nil { streamReducer = UIStreamReducer(message: messages[i]) }

        if !isStopping {
            if type == "start" { phaseLabel = phaseLabel ?? String(localized: "Thinking…") }
            if type == "text-delta" || type == "reasoning-delta" || type == "tool-input-start" { phaseLabel = nil }
            if type == "tool-output-available" || type == "tool-output-denied" {
                // After an approval the backend runs the command first.
                phaseLabel = nil
            }
        }

        streamReducer?.message.parts = messages[i].parts
        let outcome = streamReducer!.apply(frame)
        var updated = streamReducer!.message
        updated.createdAt = messages[i].createdAt ?? .now
        updated.turnOrigin = messages[i].turnOrigin
        messages[i] = updated
        if type == "text-delta" { TurnLatency.current?.bindText(messageId: updated.id) }
        if case .error(let text) = outcome { error = MexericaReplyFailure.noModelText(text) ?? text }
        // The server persists the turn itself; no PUT while streaming.
    }

    /// "Memory recalled": kept at the top of the reply; a later frame with
    /// the same turn key (the post-turn replacement) supersedes the first.
    private func applyMemoryProvenance(_ frame: JSONValue) {
        let recalled = (frame["recalledPersonalIds"]?.arrayValue?.count ?? 0) + (frame["recalledTeamIds"]?.arrayValue?.count ?? 0)
        let fetched = frame["fetchedIds"]?.arrayValue?.count ?? 0
        if streamAssistantIndex == nil {
            let m = ChatMessage(role: .assistant, parts: [])
            messages.append(m)
            streamAssistantIndex = messages.count - 1
            streamReducer = UIStreamReducer(message: m)
        }
        guard let i = streamAssistantIndex else { return }
        let key = "\(frame["sessionId"]?.stringValue ?? "")/\(frame["turnKey"]?.stringValue ?? "")"
        var parts = messages[i].parts.filter { part in
            if case .other(let v) = part, v["type"]?.stringValue == "memory-provenance" {
                let k = "\(v["sessionId"]?.stringValue ?? "")/\(v["turnKey"]?.stringValue ?? "")"
                return k != key
            }
            return true
        }
        if recalled + fetched > 0 { parts.insert(.other(frame), at: 0) }
        messages[i].parts = parts
        streamReducer?.message.parts = parts
    }

    private func applyMemoryIngest(_ frame: JSONValue, assistantIndex: Int?) {
        guard let i = assistantIndex ?? messages.lastIndex(where: { $0.role == .assistant }) else { return }
        let eventId = frame["eventId"]?.stringValue ?? UUID().uuidString
        let created = frame["memoriesCreated"]?.numberValue ?? 0
        let updatedCount = frame["memoriesUpdated"]?.numberValue ?? 0
        let ok = frame["status"]?.stringValue == "ok" && frame["jobStatus"]?.stringValue == "succeeded" && created + updatedCount > 0
        messages[i].parts.removeAll { part in
            if case .other(let v) = part, v["type"]?.stringValue == "memory-ingest", v["eventId"]?.stringValue == eventId { return true }
            return false
        }
        if ok { messages[i].parts.append(.other(frame)) }
    }

    // MARK: - Transcript sync

    private func signature() -> Int {
        var hasher = Hasher()
        hasher.combine(sessionId)
        hasher.combine(title)
        hasher.combine(baseIndex)
        for m in messages {
            hasher.combine(m.id)
            hasher.combine(m.role)
            hasher.combine(m.wireParts.map { $0.json.compact })
        }
        return hasher.finalize()
    }

    private func scheduleTranscriptSync(after delay: Duration) {
        transcriptSyncTask?.cancel()
        transcriptSyncTask = Task { [weak self] in
            try? await Task.sleep(for: delay)
            guard !Task.isCancelled, let self else { return }
            await syncTranscriptNow()
        }
    }

    func syncTranscriptNow() async {
        guard ownsChat, !fromDevice, !messages.isEmpty, !transcriptOwnedByServer else { return }
        // The server keeps its first `baseIndex` messages and makes the rest what's
        // sent, so writing this list back would delete a message this app can't read.
        guard !messages.contains(where: \.isUnreadable) else { return }
        let sig = signature()
        guard sig != lastSyncedSignature else { return }
        let wire = messages.map(\.forWire)
        // The first PUT of a new conversation binds it to its runtime.
        let binding = messages.count == 1 && baseIndex == 0 ? runtime : nil
        do {
            let stored = try await AgentChatAPI.putTranscript(
                token: token, teamId: teamId, sessionId: sessionId, title: title,
                messages: wire, baseIndex: transcriptFullResend ? nil : (transcriptRebasedTo ?? baseIndex),
                agentRuntime: binding?.provider.rawValue, runtimeId: binding?.id
            )
            synced(stored: stored, signature: sig)
        } catch AgentChatAPI.Conflict.transcriptOutOfSync(let stored) {
            if let stored, transcriptRebasedTo == nil, !transcriptFullResend {
                transcriptRebasedTo = stored
            } else {
                transcriptFullResend = true
            }
            // One retry with the adjusted base; give up quietly otherwise.
            if let stored = try? await AgentChatAPI.putTranscript(
                token: token, teamId: teamId, sessionId: sessionId, title: title,
                messages: wire, baseIndex: transcriptFullResend ? nil : transcriptRebasedTo
            ) {
                synced(stored: stored, signature: sig)
            }
        } catch {
            // Best effort; the backend syncs its own copy at turn end.
            debugLog("transcript sync failed")
        }
    }

    /// A skipped transcript means the server keeps its own: stop writing over it.
    private func synced(stored: Bool, signature: Int) {
        if stored { lastSyncedSignature = signature } else { transcriptOwnedByServer = true }
    }

    // MARK: - Helpers

    private func findTool(_ callId: String) -> (Int, Int, ChatPart.ToolPart)? {
        for mi in messages.indices.reversed() {
            for pi in messages[mi].parts.indices {
                if case .tool(let t) = messages[mi].parts[pi], t.toolCallId == callId { return (mi, pi, t) }
            }
        }
        return nil
    }

    private func finalizeOrphans() {
        if let i = messages.lastIndex(where: { $0.role == .assistant }) {
            messages[i].finalizeIncompleteTools()
        }
    }

    private func closeStreamingParts(at i: Int) {
        var r = UIStreamReducer(message: messages[i])
        r.finishStreamingParts()
        messages[i] = r.message
    }

    private func newId() -> String { UUID().uuidString.lowercased() }

    private static let logger = Logger(subsystem: "ai.nuphos.ios", category: "chat")

    private func debugLog(_ message: @autoclosure () -> String) {
        #if DEBUG
        let text = message()
        Self.logger.info("\(text, privacy: .public)")
        #endif
    }

    private func backoff(_ attempt: Int, base: Double, max cap: Double) -> Duration {
        .seconds(min(cap, base * pow(2, Double(max(0, attempt - 1)))))
    }

    private func describeStall(_ paused: Paused) -> String {
        switch paused.reason {
        case "model-silence": String(localized: "The model stopped responding. Send a message to continue.")
        case "tool-execution-timeout": String(localized: "A tool ran for too long and was stopped.")
        case "output-budget": String(localized: "The reply hit its length limit.")
        case "turn-deadline": String(localized: "The reply hit its time limit.")
        case "content-filter": String(localized: "The reply was blocked by a content filter.")
        case "shutdown": String(localized: "The server restarted mid-reply. Send a message to continue.")
        case "producer-stalled": String(localized: "The runtime went quiet and the reply was closed. Send a message to continue.")
        case "stream-ended-without-result": String(localized: "The reply ended before the runtime finished. Send a message to continue.")
        default: String(localized: "The reply was interrupted.")
        }
    }

    static func phaseLabel(_ phase: String?) -> String? {
        switch phase {
        case "request-accepted": String(localized: "Starting…")
        case "saving-turn": String(localized: "Saving…")
        case "building-context": String(localized: "Building context…")
        case "loading-credentials": String(localized: "Loading credentials…")
        case "preparing-tools": String(localized: "Preparing tools…")
        case "building-prompt": String(localized: "Building prompt…")
        case "recalling-memory": String(localized: "Recalling memory…")
        case "preparing-model": String(localized: "Preparing model…")
        case "connecting-model": String(localized: "Connecting…")
        case "thinking": String(localized: "Thinking…")
        case "stopping": String(localized: "Stopping…")
        default: nil
        }
    }

    private static let snapshotDecoder: JSONDecoder = {
        let d = JSONDecoder()
        let iso = ISO8601DateFormatter()
        iso.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        let plain = ISO8601DateFormatter()
        d.dateDecodingStrategy = .custom { decoder in
            let raw = try decoder.singleValueContainer().decode(String.self)
            if let date = iso.date(from: raw) ?? plain.date(from: raw) { return date }
            throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "Bad date: \(raw)"))
        }
        return d
    }()
}

/// A conversation's last message and its index: equal means nothing was
/// appended or rewritten at the end since the last read. A reaction on an
/// earlier message changes only when the transcript was last updated.
private struct ServerTail: Equatable {
    let index: Int
    let message: ChatMessage
    let updatedAt: String?

    init?(_ detail: AgentConversationDetail) {
        guard let last = detail.messages.last else { return nil }
        index = (detail.messagesFirstIndex ?? 0) + detail.messages.count - 1
        message = last
        updatedAt = detail.transcriptUpdatedAt
    }
}
