// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import Foundation

/// An agent brought into a chat (`GET /agent/conversations/:id/agents`).
struct ChannelAgent: Decodable, Equatable, Identifiable, Sendable {
    let sessionId: String
    let title: String
    let ownerId: String
    var provider: String? = nil
    /// Its face, which every member of the chat reads, whoever owns the Bot.
    var avatar: String? = nil
    /// The tint its face sits on; nil for none.
    var avatarBackground: String? = nil
    /// Whether it can reply now, as the server works it out; nil from a server without it.
    var presence: BotPresence? = nil
    var inactiveGuest: Bool? = nil
    var mentionModes: Bool? = nil
    var ownerName: String? = nil
    var externalLinkId: String? = nil
    var runtimeState: JSONValue? = nil
    var supportsMentions: Bool { mentionModes == true && externalLinkId == nil }
    var mentionOwner: String {
        if let ownerName, !ownerName.isEmpty { return ownerName }
        return String((ownerId.isEmpty ? sessionId : ownerId).suffix(6))
    }

    struct Mention: Sendable, Equatable {
        let id: String
        let mode: String
    }

    /// The name an `@` calls it by.
    var mentionName: String { title.isEmpty ? sessionId : title }

    private var fullIdentity: String { mentionName + " (" + mentionOwner + " · " + String(sessionId.suffix(6)) + ")" }

    /// The bare name while no other agent of the chat has it; else its owner tells them apart,
    /// and the code too when the owner is the same. The two labels survive a text-only draft.
    func mentionLabel(reference: Bool, among agents: [ChannelAgent]) -> String {
        let namesakes = agents.filter { $0.sessionId != sessionId && $0.mentionName == mentionName }
        let identity = namesakes.isEmpty ? mentionName
            : namesakes.contains { $0.mentionOwner == mentionOwner } ? fullIdentity
            : mentionName + " (" + mentionOwner + ")"
        return reference ? "“\(identity)”" : "@\(identity)"
    }

    /// The picks still in `text`, and the agents a restored draft names. An `@` counts only as a
    /// whole name, longest first. A bare quoted name is ordinary writing, so only a pick makes it a
    /// citation. `taken`: names picked for a person or a link, which an agent's bare name leaves alone.
    static func mentions(in text: String, agents: [ChannelAgent], picks: [String: Mention], taken: [String] = []) -> [String: Mention] {
        var known: [String: Mention] = [:]
        for bot in agents where bot.supportsMentions {
            for reference in [true, false] {
                let full = reference ? "“\(bot.fullIdentity)”" : "@\(bot.fullIdentity)"
                for label in [bot.mentionLabel(reference: reference, among: agents), full] {
                    if label == "“\(bot.mentionName)”" || (label == "@\(bot.mentionName)" && taken.contains(bot.mentionName)) { continue }
                    known[label] = Mention(id: bot.sessionId, mode: reference ? "reference" : "wake")
                }
            }
        }
        known.merge(picks) { _, picked in picked }
        let calls = known.keys.filter { $0.hasPrefix("@") }.map { ComposerMention(id: $0, name: String($0.dropFirst())) }
        let called = Set(SessionMention.mentioned(in: text, picked: calls, others: agents.map(\.mentionName) + taken).map(\.id))
        return known.filter { $0.key.hasPrefix("@") ? called.contains($0.key) : text.contains($0.key) }
    }
    var id: String { sessionId }

    func typing(in channelId: String, own: RuntimeObservation?) -> Bool {
        guard let observation = own ?? runtimeState.map({ RuntimeObservation(snapshot: $0, observedAt: 0) }) else { return false }
        return observation.typing(in: channelId) && !observation.holdsRequest
    }
}

/// Whether a Bot can reply now (`presence`), read as Desktop and Android read it.
struct BotPresence: Codable, Hashable, Sendable {
    let state: String
    var reason: String? = nil
    var resetsAt: String? = nil

    enum Tone { case ready, waiting, down }

    /// Its dot's tone and the word beside it.
    var tag: (tone: Tone, word: String) {
        switch (state, reason) {
        case ("online", _): (.ready, String(localized: "Online"))
        case ("busy", _): (.ready, String(localized: "Busy"))
        case (_, "computer_offline"): (.down, String(localized: "Offline"))
        case (_, "sign_in_required"): (.waiting, String(localized: "Needs sign-in"))
        case (_, "usage_limit"): (.waiting, String(localized: "Out of usage"))
        default: (.down, String(localized: "Unavailable"))
        }
    }

    /// Who is looking: the Bot's owner fixes it; anyone else is told to ask its owner, by name when known.
    struct Viewer: Equatable {
        let owner: Bool
        var ownerName: String? = nil
    }

    /// Why it cannot reply and what to do next, in Desktop's words (#6838); nil while it can.
    func note(_ viewer: Viewer, now: Date = .now) -> String? {
        guard state == "offline", let why else { return nil }
        // Its own key: "%@ %@" is a chat timestamp, and Japanese and Chinese join these two without a space.
        return String(localized: "bot.presence.note", defaultValue: "\(why) \(nextStep(viewer, now: now))")
    }

    private var why: String? {
        switch reason {
        case "agent_unavailable": String(localized: "The computer is connected, but the tool is unavailable.")
        case "computer_offline": String(localized: "The computer this Bot runs on is asleep or disconnected.")
        case "sign_in_required": String(localized: "This Bot is signed out on its computer.")
        case "usage_limit": String(localized: "This Bot ran out of usage.")
        case "runtime_deleted": String(localized: "This Bot’s runtime was deleted.")
        case "runtime_disabled": String(localized: "This Bot’s runtime was turned off.")
        case "owner_removed": String(localized: "This Bot’s owner left the team.")
        default: nil
        }
    }

    private func nextStep(_ viewer: Viewer, now: Date) -> String {
        switch (reason, viewer.owner, viewer.ownerName) {
        case ("owner_removed", _, _): return String(localized: "It needs a new owner before it can reply.")
        case ("usage_limit", _, _):
            guard let time = RuntimeQuota.resetsDuration(resetsAt.flatMap(NuphosAPI.parseDate), now: now) else {
                return String(localized: "It can reply again once its usage resets.")
            }
            return String(localized: "It can reply again in \(time).")
        case ("computer_offline", true, _):
            return String(localized: "Wake or reconnect the computer, or reopen Mexerica after an update. You can also switch this Bot to a Box or another runtime.")
        case ("sign_in_required", true, _): return String(localized: "Sign in again on its computer, or switch this Bot to another runtime.")
        case (_, true, _): return String(localized: "Switch this Bot to another runtime.")
        case (_, false, nil): return String(localized: "Ask the Bot’s owner to fix this.")
        case ("computer_offline", false, let owner?): return String(localized: "Ask \(owner) to reconnect this Bot.")
        case ("sign_in_required", false, let owner?): return String(localized: "Ask \(owner) to sign this Bot in again.")
        case (_, false, let owner?): return String(localized: "Ask \(owner) to switch this Bot to another runtime.")
        }
    }

    /// The line above the composer while an agent's computer is away: a Bot's own
    /// chat says it as its Task does; a group chat names the agent.
    static func offlineStrip(_ agents: [ChannelAgent], botId: String?) -> String? {
        guard let away = agents.first(where: { $0.presence?.state == "offline" && $0.presence?.reason == "computer_offline" })
        else { return nil }
        return away.sessionId == botId
            ? String(localized: "The computer running this runtime is offline. Open Mexerica on it, or switch to another runtime.")
            : String(localized: "\(away.title)’s computer is offline.")
    }
}

/// The post a reply answers, as the server quoted it when the reply was sent.
struct ChannelReply: Equatable, Sendable {
    /// The original's id in this chat; it may since be gone.
    let id: String?
    let authorName: String
    let text: String
}

/// One post in a chat, read from the stored message as the desktop's
/// `ChannelMessage` reads it: who sent it, its words, and its files.
struct ChannelPost: Equatable, Identifiable, Sendable {
    let id: String
    /// The sender's id; an agent's is its session. Consecutive posts from one sender form a run.
    let senderId: String
    let isAgent: Bool
    let name: String
    let avatar: URL?
    let runtime: String?
    let text: String
    /// A person's uploads.
    let uploads: [TransferUpload]
    /// An agent's pushed files, as their transfer groups.
    let downloads: [String]
    let sentAt: Date?
    /// The post this one replies to.
    let replyTo: ChannelReply?
    /// Shown at once, before the chat returns it.
    var sending = false
    /// The record an answer to an agent's question leaves here: a line from Nuphos, not a post.
    var isRecord = false
    /// The question card this post answers, when its answer was given in the Inbox (#3548).
    var inboxRequest: String?
    /// The emoji people and agents reacted with, under the post.
    var reactions: [MessageReaction] = []
    /// The Nuphos objects it names, shown under it as live cards (#6602).
    var refs: [EntityRef] = []
    /// Sent by a removed person (MEP-1272).
    var removed = false

    init(id: String, senderId: String, isAgent: Bool, name: String, avatar: URL? = nil, runtime: String? = nil,
         text: String, uploads: [TransferUpload] = [], downloads: [String] = [], sentAt: Date?,
         replyTo: ChannelReply? = nil, sending: Bool = false) {
        self.id = id
        self.senderId = senderId
        self.isAgent = isAgent
        self.name = name
        self.avatar = avatar
        self.runtime = runtime
        self.text = text
        self.uploads = uploads
        self.downloads = downloads
        self.sentAt = sentAt
        self.replyTo = replyTo
        self.sending = sending
    }

    /// Nil for a message without a sender, with nothing to show, or not posted
    /// by a person or an agent: a chat shows only their posts, and the records
    /// Nuphos leaves (answers to questions, a new owner).
    init?(_ message: ChatMessage) {
        let metadata = message.metadata
        guard let sender = metadata?["sender"], let type = sender["type"]?.stringValue,
              type == "user" || type == "agent" || sender["id"]?.stringValue.map(Self.records.contains) == true,
              let senderId = sender["id"]?.stringValue else { return nil }
        let attributed = message.sender
        guard attributed != nil || type == "system" else { return nil }
        let uploads = message.parts.compactMap(TransferUpload.init)
        let downloads = message.parts.compactMap { part -> String? in
            guard case .other(let json) = part, json["type"]?.stringValue == "transfer-download" else { return nil }
            return json["groupId"]?.stringValue
        }
        let text = message.parts.compactMap { part -> String? in
            guard case .text(let value) = part, TransferUpload(part) == nil else { return nil }
            return value.text
        }.joined(separator: "\n")
        let refs = message.parts.compactMap { part -> EntityRef? in
            guard case .other(let json) = part else { return nil }
            return EntityRef(part: json)
        }
        guard !text.isEmpty || !uploads.isEmpty || !downloads.isEmpty || !refs.isEmpty else { return nil }
        let sentAt = metadata?["sentAt"]?.stringValue.flatMap(NuphosAPI.parseDate) ?? message.createdAt
        let reply = metadata?["replyTo"]
        let replyTo = reply?["authorName"]?.stringValue.flatMap { name in
            reply?["text"]?.stringValue.map { ChannelReply(id: reply?["id"]?.stringValue, authorName: name, text: $0) }
        }
        self.init(id: message.id, senderId: senderId, isAgent: type == "agent", name: attributed?.name ?? "Mexerica",
                  avatar: attributed?.avatar, runtime: sender["agentRuntime"]?.stringValue,
                  text: text, uploads: uploads, downloads: downloads, sentAt: sentAt, replyTo: replyTo)
        isRecord = type == "system"
        inboxRequest = metadata?["answeredIn"]?.stringValue == "inbox" ? metadata?["requestId"]?.stringValue : nil
        reactions = message.reactions
        self.refs = refs
        removed = attributed?.removed == true
    }

    /// The senders of the records Nuphos leaves in a chat: an answer to a
    /// question, and a change of owner when the owner leaves.
    static let records: Set<String> = ["nuphos:decision", "nuphos:chat"]

    /// What a reply to this post quotes until the chat stores its own snapshot.
    var asReply: ChannelReply {
        let words = String(text.trimmingCharacters(in: .whitespacesAndNewlines).prefix(200))
        return ChannelReply(id: id, authorName: name, text: words.isEmpty ? String(localized: "File") : words)
    }

    func isMine(viewerId: String?) -> Bool { !isAgent && senderId == viewerId }
}

/// What a chat's transcript shows, in the order it happened.
enum ChannelItem: Equatable, Sendable {
    /// `first` starts a run: it carries the avatar and the name.
    case post(ChannelPost, first: Bool)
    /// A centered time above a post that follows a pause.
    case time(Date)
    /// A line from the chat itself: its loop guard paused agents.
    case paused(String)
    /// "Yuanlin answered: Question → answer": the record an answer to a question left before answers were posts.
    case record(String)
    /// "Answered in Inbox", under the last answer of a question card.
    case answeredInInbox(ChannelPost)
    /// A Bot that could not reply, under the post it left unanswered.
    case replyFailed(MexericaReplyFailure.Reason)
    /// The latest message waits for memory on the Bot's computer, and starts by itself.
    case memoryWait
    /// Agents in a turn right now, or a 1:1 Bot's compact fallback working line.
    case typing([ChannelAgent], fallback: Bool = false)
    /// In a Bot's chat: a question the Bot or an agent under it waits on (#1848).
    case question(BotQuestion)
    /// In a Bot's chat: a tool call the Bot's turn waits on.
    case approval(ChatApproval)
    /// In a Bot's chat: an artifact or chart the Bot made in its own conversation, for a viewer who may open it.
    case card(ToolCard)
}

extension ChannelPost {
    /// The posts still on their way: the chat has not returned them yet.
    static func stillSending(stored: [ChannelPost], sending: [ChannelPost]) -> [ChannelPost] {
        let ids = Set(stored.map(\.id))
        return sending.filter { !ids.contains($0.id) }
    }

    /// Posts, the loop guard's lines and the typing bubble, as rows.
    static func items(posts: [ChannelPost], events: [AgentConversationDetail.TimelineEvent],
                      typing: [ChannelAgent], questions: [BotQuestion] = [],
                      cards: [(at: Date, card: ToolCard)] = [],
                      fallback: ChannelAgent? = nil, replyFailures: Bool = false,
                      approvals: [ChatApproval] = [], waitsForMemory: Bool = false) -> [(id: String, item: ChannelItem)] {
        var rows: [(at: Date, id: String, item: ChannelItem)] = []
        var previous: Date?
        for (index, post) in posts.enumerated() {
            // A post on its way is the newest, whatever the clocks say. Its time
            // shows at once, so the chat returning it adds no row above it.
            let at = post.sending ? Date.distantFuture : post.sentAt ?? Date.distantPast
            let timed = ChatTime.showsTimestamp(post.sentAt, after: previous)
            if timed, let sentAt = post.sentAt { rows.append((at: at, id: "time.\(post.id)", item: ChannelItem.time(sentAt))) }
            previous = post.sentAt ?? previous
            if post.isRecord {
                rows.append((at: at, id: "record.\(post.id)", item: ChannelItem.record(post.text)))
                continue
            }
            let first = timed || index == 0 || posts[index - 1].senderId != post.senderId
            rows.append((at: at, id: "post.\(post.id)", item: ChannelItem.post(post, first: first)))
            if let request = post.inboxRequest, index == posts.count - 1 || posts[index + 1].inboxRequest != request {
                rows.append((at: at, id: "answered.\(post.id)", item: ChannelItem.answeredInInbox(post)))
            }
        }
        for event in events where event.kind == "agents_paused" {
            rows.append((at: event.at, id: "paused.\(event.at.timeIntervalSince1970)", item: ChannelItem.paused(event.text)))
        }
        // Only a read that asked for them has them; a Bot that has posted since has answered.
        for event in events where replyFailures && event.kind == MexericaReplyFailure.kind {
            let answered = posts.contains { $0.isAgent && $0.senderId == event.agentId && ($0.sentAt ?? .distantPast) > event.at }
            if !answered {
                rows.append((at: event.at, id: "failed.\(event.agentId ?? "")", item: ChannelItem.replyFailed(.init(code: event.reason))))
            }
        }
        // A question sits where it was asked, as on the desktop.
        for question in questions {
            let at = question.request.askedAt.flatMap(NuphosAPI.parseDate) ?? .distantPast
            rows.append((at: at, id: "question.\(question.id)", item: ChannelItem.question(question)))
        }
        for approval in approvals {
            rows.append((at: Date(timeIntervalSince1970: approval.askedAt / 1000), id: "approval.\(approval.id)", item: ChannelItem.approval(approval)))
        }
        for (at, card) in cards { rows.append((at: at, id: "card.\(card.id)", item: ChannelItem.card(card))) }
        // Stable: posts keep their order where their times tie.
        var sorted: [(id: String, item: ChannelItem)] = rows.enumerated().sorted { a, b in
            a.element.at == b.element.at ? a.offset < b.offset : a.element.at < b.element.at
        }.map { (id: $0.element.id, item: $0.element.item) }
        if !typing.isEmpty { sorted.append((id: "typing", item: ChannelItem.typing(typing))) }
        else if let fallback { sorted.append((id: "typing", item: ChannelItem.typing([fallback], fallback: true))) }
        // Under the message left without an answer, or in a new Bot's chat still without any.
        else if waitsForMemory, posts.last?.isAgent != true { sorted.append((id: "memory-wait", item: ChannelItem.memoryWait)) }
        return sorted
    }
}

/// What leaving a group chat does, as the server decides it: the owner's chat
/// passes to whoever joined first, and the last one out archives it.
enum ChannelLeave: Equatable {
    case archives, handsOver(to: String), leaves

    /// `people` in the server's order: the owner, then by when each joined.
    init(people: [(id: String, name: String, isOwner: Bool)], viewerId: String?) {
        if people.count <= 1 { self = .archives }
        else if people.first(where: \.isOwner)?.id == viewerId, let next = people.first(where: { !$0.isOwner }) { self = .handsOver(to: next.name) }
        else { self = .leaves }
    }
}

extension [AgentConversation] {
    /// The viewer's own Bots not in the chat yet; teammates' public ones are `teammateBots`.
    func addable(to agents: [ChannelAgent]) -> [AgentConversation] {
        let here = Set(agents.map(\.sessionId))
        return filter { $0.isBot && !here.contains($0.sessionId) }
    }
}

/// A teammate and their Bots (`GET /agent/team-directory`).
struct TeamDirectoryMember: Decodable, Equatable, Sendable {
    struct Bot: Decodable, Equatable, Sendable {
        let sessionId: String
        let name: String
        let avatar: String?
        let `public`: Bool
        let reserved: Bool?
    }

    let id: String
    let name: String
    let email: String
    let bots: [Bot]
}

/// A teammate's public Bot, which anyone on the team may add to a chat.
struct TeammateBot: Equatable, Identifiable, Sendable {
    let id: String
    var reserved = false
    /// Named with its owner, as on Desktop: "Atlas · Riley Chen".
    let name: String
    func matches(_ search: String) -> Bool {
        let query = search.trimmingCharacters(in: .whitespacesAndNewlines)
        return query.isEmpty || name.localizedCaseInsensitiveContains(query) || email.localizedCaseInsensitiveContains(query)
    }

    /// Its owner's, to search by and not shown.
    let email: String
}

extension [TeamDirectoryMember] {
    /// Teammates' public Bots not in the chat yet, as Desktop's `teammateBots`. A private Bot is never listed.
    func teammateBots(viewerId: String?, notIn agents: [ChannelAgent]) -> [TeammateBot] {
        guard let viewerId, !viewerId.isEmpty else { return [] }
        let here = Set(agents.map(\.sessionId))
        return filter { $0.id != viewerId }.flatMap { member in
            member.bots.filter { $0.public && ($0.reserved != true || here.isEmpty) && !here.contains($0.sessionId) }
                .map { TeammateBot(id: $0.sessionId, reserved: $0.reserved == true, name: "\($0.name) · \(member.name)", email: member.email) }
        }
    }
}
