// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import Foundation
import Observation

/// A chat: people and agents talking. It runs no agent of its own; each agent
/// here answers from its own session. Polled while it is the open chat, as the
/// desktop's `useChannel` is: a cheap probe, and the full read only when it changed.
@Observable
final class ChannelSession {
    static let pollInterval: Duration = .seconds(4)
    private static let tail = 200

    let channelId: String
    let teamId: String
    private(set) var title: String
    /// The chat's icon: the members other than the viewer that it shows.
    var faces: [ChatFace] = []
    /// The group's own photo, which its icon shows in place of the faces.
    var groupPhoto: String?
    /// The Bot this is the 1:1 chat of; nil in a group chat, even one with only a Bot in it.
    var botId: String?
    /// The Bot whose questions this chat shows: the backend's choice, named chat or not.
    private(set) var questionsBotId: String?
    private(set) var stored: [ChannelPost] = []
    private(set) var events: [AgentConversationDetail.TimelineEvent] = []
    private(set) var agents: [ChannelAgent] = []
    private(set) var loaded = false
    /// Reads since the chat was opened, or the app came back to it.
    private var reads = 0
    /// Whether new posts arrive on screen: not those the first read finds, which were
    /// posted while the chat was closed and show as if they had been there all along.
    var animatesArrivals: Bool { reads > 1 }
    private(set) var loadError: String?
    /// Mexerica: on screen are only the words this device kept, and the server could not be read.
    private(set) var showsOnlyWords = false
    @ObservationIgnored private var cut = false
    private(set) var readOnly = false
    /// Posts shown at once, until the chat returns them under the same id.
    private(set) var sending: [ChannelPost] = []
    /// What a sending post attached, drawn from the device until it is posted,
    /// and how far it has uploaded.
    private(set) var sendingUploads: [String: SendingUpload] = [:]
    struct SendingUpload {
        let attachments: [ComposerAttachment]
        let progress = Progress()
        let clears = TransferFiles.clears
    }
    /// Each posted file group's files, read once its post shows, so the chat
    /// shows without waiting on them; a card drawn before then reads its own (#3525).
    private(set) var files: [String: [TransferDownloadGroup.File]] = [:]
    /// What each Nuphos object the posts name is now, for this viewer (#6602).
    private(set) var entities: [EntityRef: ResolvedEntity] = [:]
    /// The latest send, so the transcript returns to the end for it.
    private(set) var lastSubmittedRowID: String?
    /// A post that could not be sent goes back into the composer.
    var unsent: ComposerSubmission?
    /// The post the next one answers, quoted above the composer.
    var replying: ChannelReply?
    var sendError: String?
    /// A passing word over the chat, as Desktop's toast: who could not be added to a new group chat.
    var notice: String?
    /// In a Bot's chat: the open questions of the Bot and of every agent under it.
    let questions: OpenQuestions
    /// In a Bot's chat: the tool calls its own turn waits on.
    let approvals: ChatApprovals
    @ObservationIgnored private var approvalsRead = false
    /// The signed-in person: whose posts sit on the right.
    var viewerId: String? { didSet { updateReactionViewer() } }
    var me: ChatMessage.Sender? { didSet { updateReactionViewer() } }
    /// The posts' reactions as shown, with the viewer's own changes while they save.
    let reactions: MessageReactions
    /// The Bots here whose turn stopped by itself (Mexerica).
    let turnPauses: TurnPauses

    /// The chat's Bot is in a turn, here or in another chat: the server rewinds nothing until it ends.
    var botWorking = false
    /// "Rewind to here" and Undo, in the owner's 1:1 chat with a Bot (Mexerica, MEP-1851).
    @ObservationIgnored private(set) lazy var rewinder = Rewinder(
        chat: true,
        lastMessageId: { [weak self] in self?.posts.last?.id },
        working: { [weak self] in self.map { $0.botWorking || !$0.sending.isEmpty } ?? true },
        send: { [token, teamId, channelId] in try await RewindAPI.send($0, token: token, teamId: teamId, sessionId: channelId) },
        reread: { [weak self] in await self?.refresh(force: true) })

    private let token: String
    private(set) var revision: AgentConversationDetail.ChannelRevision?
    /// A resend of the same post reuses its id, so a post that did land is not doubled.
    private var retry: (key: String, id: String)?

    init(token: String, teamId: String, channelId: String, title: String) {
        self.token = token
        self.teamId = teamId
        self.channelId = channelId
        self.title = title
        questions = OpenQuestions(token: token, teamId: teamId)
        approvals = ChatApprovals(server: ChatApprovalAPI(token: token, teamId: teamId))
        reactions = MessageReactions(token: token, teamId: teamId, sessionId: channelId)
        turnPauses = TurnPauses(client: .chat(token: token, teamId: teamId, chatId: channelId), inChat: true)
        // The chat opens on its last read, as a messaging app does; `refresh` reads it again.
        if let detail = NuphosAPI.cachedConversationDetail(token: token, sessionId: channelId) {
            let agents = LaunchCache.chat(Self.agentsName(channelId), token: token)
                .flatMap { try? JSONDecoder().decode(AgentsEnvelope.self, from: $0).agents }
            apply(detail, agents: (agents ?? []).map { agent in
                var cached = agent
                cached.runtimeState = nil
                return cached
            })
        }
    }

    var posts: [ChannelPost] { stored + ChannelPost.stillSending(stored: stored, sending: sending) }

    func matchesSignIn(_ token: String) -> Bool { self.token == token }

    // MARK: - Reading

    /// The pace of what is read beside the posts while the chat is open.
    @ObservationIgnored private let pace = ListChanges()

    /// Why the open chat is read again: the poll's tick, a change the server pushed, or its
    /// change stream coming up (it may have missed some while down) or going down.
    private enum Wake { case tick, changed, up, down }

    /// Reads the chat until cancelled. `AgentStore.poll` runs it while this is the open chat.
    /// The server pushes which conversations changed (#3906), so the chat is read the moment it
    /// does and polls only while that stream is down. Its questions are polled either way.
    func poll() async {
        reads = 0
        Task { await turnPauses.read() }
        let (wakes, wake) = AsyncStream.makeStream(of: Wake.self)
        let ticker = Task {
            while !Task.isCancelled {
                wake.yield(.tick)
                await pace.pause(quick: Self.pollInterval) { botWorking || !loaded || loadError != nil || !sending.isEmpty }
            }
        }
        let changes = Task { await followChanges(wake) }
        defer {
            ticker.cancel()
            changes.cancel()
            pace.heard(.down)
        }
        var pushed = false
        // One read at a time, so an older read never lands over a newer one.
        for await reason in wakes {
            switch reason {
            case .up:
                pushed = true
                Task { await turnPauses.read() }
                await refresh(force: true)
            case .down: pushed = false
            case .changed:
                changePending = false
                Task { await turnPauses.read() }
                await refresh(force: true)
            case .tick:
                Task { await turnPauses.read(olderThan: TurnPauses.chatLifetime) }
                // A pushed chat's posts are read only when it changes; who is here, and its links, still are.
                await refresh(probe: !pushed)
                await refreshQuestions()
                await refreshApprovals()
            }
        }
    }

    /// A pushed change waits to be read: more changes before that read need no read of their own.
    private var changePending = false

    /// Follows the team's changes, waking the chat for its own.
    private func followChanges(_ wake: AsyncStream<Wake>.Continuation) async {
        // Three missed 5 s heartbeats is a dead stream.
        await Self.followChanges(token: token, teamId: teamId, idleTimeout: .seconds(15)) { [self] change in
            switch change {
            case .up:
                pace.heard(change)
                wake.yield(.up)
            case .down:
                pace.heard(change)
                wake.yield(.down)
            case .changed(let sessionId):
                if sessionId == channelId || agents.contains(where: { $0.sessionId == sessionId }) { pace.heard(change) }
                guard !changePending, sessionId == channelId else { return }
                changePending = true
                wake.yield(.changed)
            }
        }
    }

    /// The team's change stream coming up or going down, or a conversation it names.
    enum TeamChange: Sendable { case up, down, changed(String) }

    /// Follows which of the team's conversations change and reconnects with backoff, until cancelled.
    static func followChanges(token: String, teamId: String, idleTimeout: Duration, heard: @escaping @MainActor (TeamChange) -> Void) async {
        var failures = 0
        while !Task.isCancelled {
            var request = URLRequest(url: NuphosAPI.baseURL(for: token).appending(path: "teams/\(teamId)/agent-changes"))
            request.setValue("Bearer \(token)", forHTTPHeaderField: "authorization")
            request.setValue("text/event-stream", forHTTPHeaderField: "accept")
            request.setValue("identity", forHTTPHeaderField: "accept-encoding")
            request.setValue(AgentChatAPI.clientVersion, forHTTPHeaderField: "x-atlas-client")
            request.timeoutInterval = 60
            let started = ContinuousClock.now
            do {
                let (opens, open) = AsyncStream.makeStream(of: Void.self)
                let opened = Task { for await _ in opens where !Task.isCancelled { heard(.up) } }
                defer { open.finish(); opened.cancel() }
                for try await event in SSEClient.events(for: request, idleTimeout: idleTimeout, onOpen: { open.yield() }) {
                    if let sessionId = JSONValue.parse(event.data)?["sessionId"]?.stringValue { heard(.changed(sessionId)) }
                }
            } catch SSEClient.Failure.badStatus(404, _) {
                // A backend from before the push has no such route: who follows keeps polling.
                return
            } catch {}
            heard(.down)
            failures = ContinuousClock.now - started > .seconds(30) ? 1 : failures + 1
            try? await Task.sleep(for: .milliseconds(min(30_000, 500 << min(failures, 6))))
        }
    }

    /// Whether this server sends a Bot's failed reply (`MexericaReplyFailure`); until it answers, not asked.
    private(set) var showsReplyFailures = false
    private var askedForReplyFailures = false

    private func learnReplyFailures() async {
        guard !askedForReplyFailures else { return }
        do {
            showsReplyFailures = try await ReplyFailureOffers.shared.offered(token: token)
            askedForReplyFailures = true
        } catch NuphosAPI.Failure.http(404, _, _) {
            askedForReplyFailures = true
        } catch {}
    }

    private var readsStarted = 0
    private var lastApplied = 0

    /// Who is here, then the probe and the full read when the chat changed; `force` reads
    /// it without the probe, and no `probe` skips both. Files whose links ran out are read again.
    func refresh(force: Bool = false, probe: Bool = true) async {
        readsStarted += 1
        let ticket = readsStarted
        do {
            // Who is here is read every time: a computer coming back changes their
            // presence but not the chat, so the probe would never see it.
            async let listed = Self.listAgents(token: token, teamId: teamId, channelId: channelId)
            // The probe reads the newest post, so an open chat is read up to it: a
            // post's activity can land after the transcript change the probe compares.
            await learnReplyFailures()
            var changed = force || !loaded
            if !changed, probe {
                changed = try await NuphosAPI.conversationDetail(token: token, teamId: teamId, sessionId: channelId, tail: 1, replyFailures: showsReplyFailures).channelRevision != revision
            }
            if changed {
                // Read beside the chat and awaited before it shows, so the react button does not come in late.
                async let reactionsRead: Void = MexericaReactions.shared.refresh(token: token, teamId: teamId)
                let read = try await NuphosAPI.conversationDetail(token: token, teamId: teamId, sessionId: channelId, tail: Self.tail, replyFailures: showsReplyFailures)
                // A post this device sent replaces its sending row with its files read, so they
                // never drop out and come back; the rest show first and read theirs after.
                await resolveFiles(of: read.messages.compactMap(ChannelPost.init).filter { sendingUploads[$0.id] != nil })
                let people = try await listed
                await reactionsRead
                // A read that started before the one on screen is older, however late it lands.
                guard ticket > lastApplied else { return }
                lastApplied = ticket
                apply(read, agents: people)
                reads += 1
            } else {
                let people = try await listed
                if people != agents { agents = people }
            }
            await resolveFiles(of: stored)
            await resolveEntities()
        } catch {
            // Cancelled (the chat closed, the app left the foreground): not a
            // failure, and not loaded, so the next poll reads it (#3620).
            if !fresh, NuphosAPI.refusesChat(error) {
                // On screen is only what this device kept of a chat the server refuses.
                loaded = false
                lastRead = ([], 0)
                stored = []
                events = []
                agents = []
            }
            if !loaded, !Task.isCancelled { loadError = KeptChats.unread(error); loaded = true }
            if !Task.isCancelled { showsOnlyWords = !fresh && cut && loadError == nil }
        }
    }

    /// Mexerica (MEP-1743): the last read's messages with the first one's position, and the older ones read to open a post a search found.
    private var lastRead: (messages: [ChatMessage], first: Int) = ([], 0)
    @ObservationIgnored private lazy var earlier = EarlierTranscript<ChatMessage>(page: { [token, teamId, channelId] before, limit in
        try await NuphosAPI.earlierMessages(token: token, teamId: teamId, sessionId: channelId, before: before, limit: limit)
    })
    /// The server's read is on screen, not the one this device kept.
    var fresh: Bool { reads > 0 }

    func reach(_ target: MessageTarget) async -> Reached? {
        let reached = await earlier.reach(target, tail: { self.lastRead.messages }, base: { self.lastRead.first })
        stored = earlier.kept.shown(lastRead.messages, base: lastRead.first).compactMap(ChannelPost.init)
        return reached
    }

    private func apply(_ detail: AgentConversationDetail, agents listed: [ChannelAgent]) {
        lastRead = (detail.messages, detail.messagesFirstIndex ?? 0)
        earlier.follow(lastRead.messages, base: lastRead.first)
        stored = earlier.kept.shown(lastRead.messages, base: lastRead.first).compactMap(ChannelPost.init)
        sending = ChannelPost.stillSending(stored: stored, sending: sending)
        sendingUploads = sendingUploads.filter { id, _ in sending.contains { $0.id == id } }
        events = detail.timelineEvents
        rewinder.follow(detail)
        agents = listed
        // A teammate's Bot is in none of this viewer's lists: its face comes from the chat.
        for agent in listed { BotFaces.shared.learn(agent.sessionId, avatar: agent.avatar, background: agent.avatarBackground) }
        readOnly = detail.readOnly ?? false
        updateReactionViewer()
        if let title = detail.title, !title.isEmpty { self.title = title }
        faces = detail.faces
        groupPhoto = detail.groupPhoto
        botId = detail.botId
        questionsBotId = detail.questionsBotId ?? detail.botId
        revision = detail.channelRevision
        cut = detail.mexericaCut
        showsOnlyWords = false
        loadError = nil
        loaded = true
    }

    /// Anyone who may post here may react; a read-only viewer only sees the reactions.
    private func updateReactionViewer() {
        reactions.viewer = readOnly || !MexericaReactions.shared.capabilities(for: token).reactions ? nil : viewerId.map { MessageReaction.Reactor(type: "user", id: $0, name: me?.name ?? "") }
    }

    private func resolveFiles(of posts: [ChannelPost]) async {
        // Unread, or read with links that no longer load.
        let missing = Set(posts.flatMap { $0.uploads.map(\.groupId) + $0.downloads })
            .filter { files[$0]?.contains(where: \.linkExpired) ?? true }
        await withTaskGroup(of: (String, [TransferDownloadGroup.File]?).self) { group in
            for id in missing {
                group.addTask { [self] in
                    do { return (id, try await transferGroup(id).readyFiles) }
                    // Gone for good (expired, or purged at its expiry): no files, so the
                    // card shows it expired and no refresh reads it again.
                    catch AgentChatAPI.Conflict.other(_, _, let status) where status == 404 || status == 410 { return (id, []) }
                    catch { return (id, nil) }
                }
            }
            // Any other failed read stays out, so the next refresh, or the card itself, tries again.
            for await (id, ready) in group { if let ready { files[id] = ready } }
        }
        // The files this device just sent stay on it as their copies, so their cards draw
        // from the device rather than waiting on a link. A group keeps the order they went up in.
        // Copies dropped since the send stay dropped: those cards download theirs.
        for post in posts {
            guard let upload = sendingUploads[post.id], upload.clears == TransferFiles.clears else { continue }
            let sent = post.uploads.flatMap { files[$0.groupId] ?? [] }
            for (attachment, file) in zip(upload.attachments, sent) where attachment.uploadName == file.fileName {
                let local = TransferFiles.path(file)
                guard !FileManager.default.fileExists(atPath: local.path) else { continue }
                try? FileManager.default.createDirectory(at: local.deletingLastPathComponent(), withIntermediateDirectories: true)
                switch attachment.kind {
                case .image(let data): try? data.write(to: local)
                // A link, not a copy: a long video costs nothing before the post shows.
                case .file(let url): try? FileManager.default.linkItem(at: url, to: local)
                }
            }
        }
    }

    var entitiesRead = ContinuousClock.now

    /// Reads the objects the posts name, as cards or as links in their text: new ones at once,
    /// all of them again every 30 s, as the desktop does, so a to-do done elsewhere shows done.
    private func resolveEntities() async {
        let refs = Array(Set(stored.flatMap { $0.refs + EntityRef.linked(in: $0.text) }))
        let stale = ContinuousClock.now - entitiesRead > .seconds(30)
        guard !refs.isEmpty, stale || refs.contains(where: { entities[$0] == nil }) else { return }
        entitiesRead = .now
        for start in stride(from: 0, to: refs.count, by: 50) {
            let batch = Array(refs[start..<min(start + 50, refs.count)])
            let body = JSONValue.object(["refs": .array(batch.map { .object(["kind": .string($0.kind.rawValue), "id": .string($0.id)]) })])
            guard let read: Resolved = try? await WorkspaceAPI.request("teams/\(teamId)/entity-refs/resolve",
                                                                     token: token, method: "POST", body: body) else {
                // A failed read keeps what was read before; one never read shows as unavailable, as on the
                // desktop, until the read 30 s on.
                if !Task.isCancelled { for ref in batch where entities[ref] == nil { entities[ref] = .unavailable(ref) } }
                continue
            }
            let found = Dictionary(read.refs.map { ($0.ref, $0) }, uniquingKeysWith: { first, _ in first })
            // One the answer leaves out is one the viewer cannot see.
            for ref in batch { entities[ref] = found[ref] ?? .unavailable(ref) }
        }
    }

    private struct Resolved: Decodable { let refs: [ResolvedEntity] }

    /// A file posted here, with fresh links, for anyone who can read the chat.
    func transferGroup(_ groupId: String) async throws -> TransferDownloadGroup {
        try await WorkspaceAPI.request("agent/conversations/\(channelId)/attachments/\(groupId)",
                                       query: [URLQueryItem(name: "teamId", value: teamId)], token: token)
    }

    private struct AgentsEnvelope: Decodable { let agents: [ChannelAgent] }
    private static func agentsName(_ channelId: String) -> String { "\(channelId).agents" }

    private static func listAgents(token: String, teamId: String, channelId: String) async throws -> [ChannelAgent] {
        let data = try await AgentChatAPI.send(
            "GET", "agent/conversations/\(channelId)/agents", query: [URLQueryItem(name: "teamId", value: teamId)], token: token,
            body: JSONValue?.none, timeout: 60)
        let agents = try JSONDecoder().decode(AgentsEnvelope.self, from: data).agents
        if LaunchCache.hasChat(channelId, token: token) { LaunchCache.storeChat(data, as: agentsName(channelId), token: token) }
        return agents
    }

    // MARK: - Questions

    /// The chat the backend asks a Bot's questions in reads the pending listing, as the desktop's does;
    /// any other chat has none.
    func refreshQuestions() async {
        guard let bot = questionsBotId else { return }
        await questions.refresh { BotQuestions.under(bot: bot, rows: $0) }
    }

    /// A turn waits only while it runs, so an idle Bot's chat asks nothing after its first read.
    private func refreshApprovals() async {
        guard let bot = botId, botWorking || !approvals.list.isEmpty || !approvalsRead else { return }
        approvalsRead = true
        await approvals.refresh(bot)
    }

    /// Answers a question in this chat: the server wakes the agent that asked, which replies
    /// where it asked; no message is sent.
    func answer(_ question: BotQuestion, with answer: DecisionAnswer) {
        Task { await questions.answer(question, with: answer) }
    }

    /// Dismisses a question unanswered, as the desktop's Dismiss does: the agent that asked is told.
    func dismiss(_ question: BotQuestion) {
        Task { await questions.dismiss(question) }
    }

    // MARK: - Posting

    /// Shown at once; files upload first, then the post goes out with their group.
    struct BoxWake {
        let runtimeId: String
    }

    /// How often, and how many times, a waking computer is asked whether it is up: about 90 s.
    /// Variables only so `tests/ChannelWakeTests.swift` can shorten them.
    static var wakeCheckInterval: Duration = .seconds(2)
    static var wakeChecks = 45

    private(set) var wakingPostId: String?
    private(set) var wakeFailed = false
    private var waitingPost: (id: String, text: String, reply: ChannelReply?, box: BoxWake, submission: ComposerSubmission)?

    func send(_ submission: ComposerSubmission, waking box: BoxWake? = nil) {
        guard waitingPost == nil else { return }
        let text = submission.text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty || !submission.attachments.isEmpty else { return }
        let reply = replying
        replying = nil
        let id = postID(text: text, reply: reply, attachments: submission.attachments)
        sending.append(ChannelPost(
            id: id, senderId: viewerId ?? "", isAgent: false, name: me?.name ?? "You", avatar: me?.avatar,
            text: text, sentAt: .now, replyTo: reply, sending: true))
        let upload = submission.attachments.isEmpty ? nil : SendingUpload(attachments: submission.attachments)
        sendingUploads[id] = upload
        lastSubmittedRowID = "post.\(id)"
        if let box {
            waitingPost = (id, text, reply, box, submission)
            retryBoxWake()
        } else {
            submit(id: id, text: text, reply: reply, submission: submission)
        }
    }

    /// The words of the person's own last post, to send again after a Bot could not reply to it:
    /// not a file, not a teammate's post.
    var resendable: String? {
        guard let post = stored.last(where: { !$0.isAgent && !$0.isRecord }), post.isMine(viewerId: viewerId),
              post.uploads.isEmpty, post.downloads.isEmpty, !post.text.isEmpty else { return nil }
        return post.text
    }

    func retryReplyFailure() {
        guard let text = resendable else { return }
        retry = nil
        send(ComposerSubmission(text: text, attachments: []))
    }

    func retryBoxWake() {
        guard wakingPostId == nil, let post = waitingPost else { return }
        wakingPostId = post.id
        wakeFailed = false
        Task {
            defer { wakingPostId = nil }
            do {
                struct Status: Decodable { let online: Bool }
                let path = "teams/\(teamId)/agent-runtimes/\(post.box.runtimeId)/status"
                do {
                    let status: Status = try await WorkspaceAPI.request(
                        path, query: [URLQueryItem(name: "wake", value: "1")], token: token)
                    if status.online {
                        waitingPost = nil
                        submit(id: post.id, text: post.text, reply: post.reply, submission: post.submission)
                        return
                    }
                } catch AgentChatAPI.Conflict.runtimeOffline {
                    // A waking computer can still report offline until its runtime reconnects.
                }
                for _ in 0..<Self.wakeChecks {
                    try await Task.sleep(for: Self.wakeCheckInterval)
                    let current: Status? = try? await WorkspaceAPI.request(path, token: token)
                    if current?.online == true {
                        waitingPost = nil
                        submit(id: post.id, text: post.text, reply: post.reply, submission: post.submission)
                        return
                    }
                }
                wakeFailed = true
            } catch {
                wakeFailed = true
            }
        }
    }

    /// The share extension's one post (#5732): returns once the chat has it, or throws.
    /// `check` is its sign-in, run before the upload, before the post, and between them.
    func post(_ submission: ComposerSubmission, check: @escaping () throws -> Void) async throws {
        let text = submission.text.trimmingCharacters(in: .whitespacesAndNewlines)
        let upload = submission.attachments.isEmpty ? nil : SendingUpload(attachments: submission.attachments)
        let id = postID(text: text, reply: nil, attachments: submission.attachments)
        try await deliver(id: id, text: text, reply: nil, upload: upload, mentions: submission.botMentions, people: submission.mentions, check: check)
    }

    /// A post sent again unchanged keeps its id, so the server takes it once.
    private func postID(text: String, reply: ChannelReply?, attachments: [ComposerAttachment]) -> String {
        let key = ([reply?.id ?? "", text] + attachments.map { $0.id.uuidString }).joined(separator: "\n")
        let id = retry?.key == key ? retry!.id : UUID().uuidString.lowercased()
        retry = (key, id)
        return id
    }

    private func submit(id: String, text: String, reply: ChannelReply?, submission: ComposerSubmission) {
        let upload = sendingUploads[id]
        Task {
            do {
                try await deliver(id: id, text: text, reply: reply, upload: upload, mentions: submission.botMentions, people: submission.mentions)
                await refresh(force: true)
            } catch {
                sending.removeAll { $0.id == id }
                sendingUploads[id] = nil
                sendError = error.localizedDescription
                // Several can fail before the composer takes one back, as when the connection drops: each
                // comes back, the first to fail on top. A post that quoted nothing leaves the quote above
                // the composer: another failed post's, or one picked since.
                let failed = submission
                unsent = ComposerSubmission(
                    text: [unsent?.text ?? "", failed.text].filter { !$0.isEmpty }.joined(separator: "\n\n"),
                    attachments: (unsent?.attachments ?? []) + failed.attachments,
                    botMentions: (unsent?.botMentions ?? [:]).merging(failed.botMentions) { _, later in later },
                    mentions: (unsent?.mentions ?? []) + failed.mentions)
                replying = reply ?? replying
            }
        }
    }

    private func deliver(id: String, text: String, reply: ChannelReply?, upload: SendingUpload?,
                         mentions: [String: ChannelAgent.Mention], people: [ComposerMention],
                         check: (() throws -> Void)? = nil) async throws {
        var body: [String: JSONValue] = ["text": .string(text), "id": .string(id), "clientCapabilities": .object(["turnPause": .bool(true)])]
        if !people.isEmpty { body["mentions"] = .array(people.map { .string($0.id) }) }
        if !mentions.isEmpty {
            body["botMentions"] = .array(mentions.values.map { .object(["id": .string($0.id), "mode": .string($0.mode)]) })
        }
        if let replyId = reply?.id { body["replyTo"] = .string(replyId) }
        if let upload {
            let group = try await SubmissionAdmission.prepare(check: check) {
                try await WorkspaceAPI.upload(
                    token: token, team: teamId, attachments: upload.attachments, progress: upload.progress)
            }
            body["upload"] = .string(group.groupId)
        }
        try Task.checkCancellation()
        try check?()
        _ = try await AgentChatAPI.send(
            "POST", "agent/conversations/\(channelId)/channel-messages",
            query: [URLQueryItem(name: "teamId", value: teamId)], token: token, body: JSONValue.object(body))
        retry = nil
        if let botId {
            BotShareSuggestions.donate(botId: botId, name: title, provider: faces.first { $0.id == botId }?.agent?.provider, token: token)
        }
    }

    // MARK: - Members

    /// Who is in this chat: `agent/conversations/:id/participants`, as a Task's Share sheet reads it.
    func access<B: Encodable>(_ method: String, _ path: String = "participants", body: B? = JSONValue?.none) async throws -> SessionAccess {
        try await AgentChatAPI.access(method, path, body: body, token: token, teamId: teamId, sessionId: channelId)
    }

    /// The server's roster, not the outcome of any one write, decides who is missing.
    func addGroupSelection(people: Set<String>, bots: Set<String>, confirmedGuests: Set<String> = [], retry: Bool) async throws -> Set<String> {
        let requested = people.union(bots)
        if requested.isEmpty { return [] }
        func present() async throws -> Set<String> {
            let people = try await access("GET")
            agents = try await Self.listAgents(token: token, teamId: teamId, channelId: channelId)
            return Set(people.participants.map(\.id)).union(agents.map(\.sessionId))
        }
        var absent = requested
        if retry { absent.subtract(try await present()) }
        if absent.isEmpty { return [] }
        let invitees = people.intersection(absent).sorted()
        if !invitees.isEmpty {
            struct Invite: Encodable { let userIds: [String]; let grantComputerUse: Bool }
            _ = try? await access("POST", body: Invite(userIds: invitees, grantComputerUse: false))
        }
        for id in bots.intersection(absent).sorted() {
            try Task.checkCancellation()
            try? await addAgent(id, noticed: confirmedGuests.contains(id))
        }
        return requested.subtracting(try await present())
    }

    func teamMembers() async throws -> [TeamMember] {
        try await NuphosAPI.teamMembers(token: token, teamId: teamId, includeRemoved: false)
    }

    /// The team's people and their Bots, to offer teammates' public ones.
    func teamDirectory() async throws -> [TeamDirectoryMember] {
        try await AgentChatAPI.teamDirectory(token: token, teamId: teamId)
    }

    /// Brings in one of the viewer's Bots or a teammate's public one; the server answers with who is here now.
    func addAgent(_ agentId: String, noticed: Bool = false) async throws {
        struct InviteAgent: Encodable { let sessionId: String; let ownerReadsNoticed: Bool? }
        let data = try await AgentChatAPI.send(
            "POST", "agent/conversations/\(channelId)/agents",
            query: [URLQueryItem(name: "teamId", value: teamId)], token: token, body: InviteAgent(sessionId: agentId, ownerReadsNoticed: noticed ? true : nil))
        agents = try JSONDecoder().decode(AgentsEnvelope.self, from: data).agents
    }

    func removeAgent(_ agentId: String) async throws {
        _ = try await AgentChatAPI.send(
            "DELETE", "agent/conversations/\(channelId)/agents/\(agentId)",
            query: [URLQueryItem(name: "teamId", value: teamId)], token: token, body: JSONValue?.none)
        agents.removeAll { $0.sessionId == agentId }
    }
}
