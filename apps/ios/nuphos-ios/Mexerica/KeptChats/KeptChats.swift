import Foundation

/// What of a person's chats stays on this device, as on the computer: who wrote, when and the words.
/// Steps, reasoning, images and files do not, nor anything said to a reserved Bot or in what belongs to it.
enum KeptChats {
    /// What decides whether a chat may stay: its own marks and the conversations it belongs to.
    nonisolated struct Links: Decodable, Sendable {
        nonisolated struct Source: Decodable, Sendable { let sessionId: String }

        var reservedFromBots: Bool?
        var reservedMemberId: String?
        var externalBotDirect: Bool?
        var externalBotPrivateRoom: Bool?
        var isOwner: Bool?
        var parentSessionId: String?
        var botTopicOf: String?
        var credentialSource: Source?
        var agentSessionIds: [String]?

        /// Reserved, or still kept with a reserved Bot that left it.
        var closed: Bool {
            reservedFromBots == true || externalBotDirect == true || externalBotPrivateRoom == true || reservedMemberId != nil
        }

        var above: [String] { [parentSessionId, botTopicOf, credentialSource?.sessionId].compactMap { $0 } + (agentSessionIds ?? []) }
    }

    /// A read as this device keeps it.
    nonisolated struct Read: Sendable {
        let links: Links
        let data: Data
    }

    private struct Known {
        var open: Set<String> = []
        var shut: Set<String> = []
        /// Reads of chats no listing has told apart yet, kept in memory until one does.
        var waiting: [String: Read] = [:]
    }

    private static let waitingLimit = 20
    private static var known: [String: Known] = [:]

    // MARK: - Which chats

    /// The listed conversations that may stay: none that is reserved, nor one that belongs to a
    /// conversation not known to be open.
    static func open(_ rows: [AgentConversation]) -> Set<String> {
        let shut = Set(rows.filter(\.links.closed).map(\.sessionId))
        var open = Set(rows.map(\.sessionId)).subtracting(shut)
        var rest = rows.filter { open.contains($0.sessionId) }
        while true {
            let kept = rest.filter { $0.links.above.allSatisfy(open.contains) }
            if kept.count == rest.count { return open }
            for row in rest where !row.links.above.allSatisfy(open.contains) { open.remove(row.sessionId) }
            rest = kept
        }
    }

    /// Takes a whole listing. True when a chat known to this launch may no longer stay.
    @discardableResult
    static func learn(_ rows: [AgentConversation], token: String) -> Bool {
        let account = LaunchCache.accountKey(token)
        var now = known[account] ?? Known()
        let before = now.shut
        now.open = open(rows)
        let shut = Set(rows.map(\.sessionId)).subtracting(now.open)
        now.shut = shut
        for id in shut.subtracting(before) {
            now.waiting[id] = nil
            LaunchCache.dropWords(id, token: token)
        }
        let settled = now.waiting.filter { mayKeep($0.key, $0.value.links, now) }
        for id in settled.keys { now.waiting[id] = nil }
        known[account] = now
        for (id, read) in settled { LaunchCache.storeChat(read.data, as: id, token: token) }
        return !shut.isSubset(of: before)
    }

    private static func mayKeep(_ id: String, _ links: Links, _ known: Known) -> Bool {
        !links.closed && !known.shut.contains(id) && (links.isOwner != false || known.open.contains(id))
            && links.above.allSatisfy(known.open.contains)
    }

    /// Writes a read of the server's, or takes the chat out when it may not stay.
    static func keep(_ read: Read?, as id: String, token: String) {
        guard let read, !LaunchCache.hasEnded(token) else { return }
        let account = LaunchCache.accountKey(token)
        var now = known[account] ?? Known()
        now.waiting[id] = nil
        if mayKeep(id, read.links, now) {
            LaunchCache.storeChat(read.data, as: id, token: token)
        } else {
            LaunchCache.dropWords(id, token: token)
            if !read.links.closed, !now.shut.contains(id), now.waiting.count < waitingLimit { now.waiting[id] = read }
        }
        known[account] = now
    }

    /// The server refused the chat, or the account left: nothing read of it is written later.
    static func forget(_ id: String, token: String) { known[LaunchCache.accountKey(token)]?.waiting[id] = nil }
    static func forgetAll() { known = [:] }

    // MARK: - What of a row

    /// The rows a launch shows. A Bot or a chat that may not stay keeps only its name and face, so a
    /// tap can say it needs a connection; a Task of it goes whole, since its title tells what was asked.
    static func rows(_ rows: [AgentConversation], open: Set<String>) -> [AgentConversation] {
        rows.compactMap { row in
            var kept = row
            kept.inputRequests = nil
            guard !open.contains(row.sessionId) else { return kept }
            return row.isBot || row.isChannel ? kept.withoutWords : nil
        }
    }

    // MARK: - What of a chat

    private nonisolated static let detailFields: Set<String> = [
        "sessionId", "teamId", "title", "kind", "group", "avatar", "avatarBackground", "faces", "groupPhoto", "agentSessionIds",
        "credentialSource", "credentialAccess", "questionsBotId", "messageCount", "messagesFirstIndex", "transcriptUpdatedAt",
        "isOwner", "canManage", "canArchive", "readOnly", "shareable", "watching", "archivedAt", "agentRuntime", "runtimeId",
        "runtimeLabel", "activitySeq", "readSeq", "readMarkVersion", "canRewind", "rewinds",
    ]
    private nonisolated static let messageFields: Set<String> = ["id", "role", "createdAt", "turnOrigin", "stoppedByUser"]
    private nonisolated static let metadataFields: Set<String> = [
        "version", "source", "sender", "sentAt", "sourceSessionId", "replyTo", "answeredIn", "requestId", "channelPost", "voice",
    ]
    // Parts nobody sees in the chat, so nothing is missing without them.
    private nonisolated static let unseen: Set<String> = ["data-model-context", "data-mexerica-turn", "step-start"]

    /// A chat's read reduced to its words, off the main actor. A field not named here is never written.
    @concurrent static func words(of data: Data) async -> Read? {
        guard let links = try? JSONDecoder().decode(Links.self, from: data),
              let detail = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return nil }
        var cut = false
        var kept = detail.filter { detailFields.contains($0.key) }
        kept["messages"] = (detail["messages"] as? [Any] ?? []).map { message -> [String: Any] in
            guard let message = message as? [String: Any] else { return [:] }
            var words = message.filter { messageFields.contains($0.key) }
            words["metadata"] = (message["metadata"] as? [String: Any])?.filter { metadataFields.contains($0.key) }
            words["parts"] = (message["parts"] as? [[String: Any]] ?? []).compactMap { part -> [String: Any]? in
                let type = part["type"] as? String ?? ""
                if type == "text", let text = part["text"] as? String, !isUpload(text) {
                    return ["type": type, "text": text, "state": "done"]
                }
                if !unseen.contains(type) { cut = true }
                return nil
            }
            return words
        }
        if cut { kept[cutKey] = true }
        guard let data = try? JSONSerialization.data(withJSONObject: kept) else { return nil }
        return Read(links: links, data: data)
    }

    /// On a kept read that had something else than words.
    nonisolated static let cutKey = "mexericaCut"

    /// The line that tells an agent where the files of a message are, which the chat shows as files.
    private nonisolated static func isUpload(_ text: String) -> Bool {
        text.hasPrefix("[The user uploaded ") && text.contains("file-transfer store")
    }

    // MARK: - Without a connection

    /// What a chat this device does not keep says when it could not be read.
    static func unread(_ error: Error) -> String {
        needsConnection(error) ? String(localized: "This conversation needs a connection to open.") : error.localizedDescription
    }

    static func needsConnection(_ error: Error) -> Bool {
        (error as? URLError).map { $0.code != .cancelled } ?? false
    }
}

extension AgentConversation {
    var links: KeptChats.Links {
        KeptChats.Links(reservedFromBots: reservedFromBots, reservedMemberId: reservedMemberId, externalBotDirect: externalBotDirect,
                        externalBotPrivateRoom: externalBotPrivateRoom, isOwner: isOwner, parentSessionId: parentSessionId,
                        botTopicOf: botTopicOf, credentialSource: credentialSource.map { .init(sessionId: $0.sessionId) },
                        agentSessionIds: agentSessionIds)
    }
}
