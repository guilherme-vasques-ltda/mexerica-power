import Foundation

/// What a Mexerica server announces for emoji reactions. Each key is present
/// only when on. An older server answers 404; that, any other error, or an
/// answer that cannot be read leave reactions and their setting off.
struct MexericaReactionCapabilities: Equatable, Sendable {
    var reactions = false
    var botReactionsSetting = false

    static let off = MexericaReactionCapabilities()

    static func decode(_ data: Data) -> MexericaReactionCapabilities {
        guard let json = try? JSONDecoder().decode(JSONValue.self, from: data), case .object = json else { return .off }
        func on(_ key: String) -> Bool { json[key]?.boolValue == true }
        return MexericaReactionCapabilities(reactions: on("reactions"), botReactionsSetting: on("botReactionsSetting"))
    }
}

/// One emoji on a message and who put it there, in the order the server keeps.
struct MessageReaction: Equatable, Sendable {
    struct Reactor: Equatable, Sendable {
        var type: String
        var id: String
        var name: String
    }

    var emoji: String
    var by: [Reactor]

    func includes(userId: String?) -> Bool {
        guard let userId else { return false }
        return by.contains { $0.type == "user" && $0.id == userId }
    }
}

enum MessageReactions {
    /// The short row offered when adding a reaction.
    static let common = ["👍", "❤️", "😂", "🎉", "👀", "✅", "🙏", "😮"]

    /// The message's `reactions`, grouped by emoji. Absent, or anything that is
    /// not a list, is no reactions; an entry that does not read is skipped.
    static func decode(_ json: JSONValue?) -> [MessageReaction]? {
        guard let items = json?.arrayValue else { return nil }
        let groups: [MessageReaction] = items.compactMap { item in
            guard let emoji = item["emoji"]?.stringValue, !emoji.isEmpty else { return nil }
            let by: [MessageReaction.Reactor] = (item["by"]?.arrayValue ?? []).compactMap { who in
                guard let type = who["type"]?.stringValue, let id = who["id"]?.stringValue, !id.isEmpty else { return nil }
                return MessageReaction.Reactor(type: type, id: id, name: who["name"]?.stringValue ?? "")
            }
            return by.isEmpty ? nil : MessageReaction(emoji: emoji, by: by)
        }
        return groups.isEmpty ? nil : groups
    }

    /// `groups` with `me` added to or taken from `emoji`; an emoji no one keeps goes away.
    static func toggled(_ groups: [MessageReaction]?, emoji: String, me: MessageReaction.Reactor, adding: Bool) -> [MessageReaction]? {
        var result = groups ?? []
        if let index = result.firstIndex(where: { $0.emoji == emoji }) {
            result[index].by.removeAll { $0.type == me.type && $0.id == me.id }
            if adding { result[index].by.append(me) }
            if result[index].by.isEmpty { result.remove(at: index) }
        } else if adding {
            result.append(MessageReaction(emoji: emoji, by: [me]))
        }
        return result.isEmpty ? nil : result
    }

    /// One emoji typed by hand: a single character that shows as an emoji.
    static func single(_ text: String) -> String? {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard trimmed.count == 1, let character = trimmed.first,
              character.unicodeScalars.contains(where: { $0.properties.isEmojiPresentation || $0.properties.isEmoji && $0.value > 0xFF }) else { return nil }
        return trimmed
    }

    /// `…/messages/:id/reactions/:emoji`; the request percent-encodes the emoji as one path segment.
    static func path(sessionId: String, messageId: String, emoji: String) -> String {
        "agent/conversations/\(sessionId)/messages/\(messageId)/reactions/\(emoji)"
    }

    /// The person's bot reactions setting: on unless the server says `false`.
    static func botReactions(_ data: Data) -> Bool {
        guard let json = try? JSONDecoder().decode(JSONValue.self, from: data) else { return true }
        return json["botReactions"]?.boolValue != false
    }
}

/// What this device shows while its own change to a message's reactions is on
/// its way: kept until the server's reactions for that message change.
struct PendingReactions: Equatable, Sendable {
    private struct Entry: Equatable, Sendable {
        var base: [MessageReaction]?
        var value: [MessageReaction]?
    }

    private var shown: [String: Entry] = [:]

    /// The reactions to draw for `messageId` while the server still answers `server`.
    func reactions(_ messageId: String, server: [MessageReaction]?) -> [MessageReaction]? {
        guard let entry = shown[messageId], entry.base == server else { return server }
        return entry.value
    }

    mutating func show(_ value: [MessageReaction]?, for messageId: String, server: [MessageReaction]?) {
        shown[messageId] = Entry(base: server, value: value)
    }

    mutating func drop(_ messageId: String) { shown[messageId] = nil }
}

extension ChatMessage {
    /// Whether \`rowId\` is the transcript's row for this message's last text, where its reactions go.
    func isLastTextRow(_ rowId: String) -> Bool {
        guard let index = parts.lastIndex(where: {
            if case .text(let part) = $0 { return !part.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
            return false
        }) else { return false }
        return rowId == "text.\(id).\(index)"
    }
}
