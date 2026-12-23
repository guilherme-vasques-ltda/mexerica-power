import Foundation
import Observation

/// One message the server found (MEP-1743), in a conversation the person can open.
struct MessageHit: Identifiable, Equatable {
    let sessionId: String
    let conversationTitle: String
    let isChannel: Bool
    let isBot: Bool
    let messageId: String
    let messageIndex: Int
    let senderName: String?
    let createdAt: String?
    /// The attachment whose name or text matched, when it was not the message itself.
    let fileName: String?
    let snippet: String
    /// Where the words are in `snippet`.
    let matches: [Range<String.Index>]

    var id: String { "\(sessionId):\(messageId)" }

    /// The message to open, with the words as they are written in it.
    var target: MessageTarget {
        MessageTarget(messageId: messageId, index: messageIndex, words: matches.first.map { String(snippet[$0]) })
    }
}

struct MessageHits: Equatable {
    let hits: [MessageHit]
    let nextCursor: String?
    /// Older messages are still being added to the server's search.
    let indexing: Bool
}

/// A message to open a conversation at: its position finds it when it is older than what the app reads at first.
struct MessageTarget: Equatable {
    let messageId: String
    let index: Int
    var words: String?
}

/// What each conversation about to open should go to, by session.
@Observable
final class MessageTargets {
    static let shared = MessageTargets()
    var pending: [String: MessageTarget] = [:]
}

enum MessageSearchContract {
    static let maxQuery = 200
    static let page = 20

    /// The server has no search inside messages.
    struct Missing: Error {}
    struct Invalid: Error {}

    /// Fields this app does not know are ignored; a hit that cannot be opened is left out.
    static func parse(_ data: Data) throws -> MessageHits {
        guard let json = try? JSONDecoder().decode(JSONValue.self, from: data), let hits = json["hits"]?.arrayValue else { throw Invalid() }
        return MessageHits(hits: hits.compactMap(hit), nextCursor: text(json["nextCursor"]), indexing: json["indexingPending"]?.boolValue == true)
    }

    private static func text(_ json: JSONValue?) -> String? {
        json?.stringValue.flatMap { $0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : $0 }
    }

    private static func hit(_ json: JSONValue) -> MessageHit? {
        guard let kind = json["conversationKind"]?.stringValue, kind == "channel" || kind == "agent",
              let sessionId = text(json["sessionId"]), let messageId = text(json["messageId"]),
              let index = json["messageIndex"]?.numberValue, index >= 0, index < 1e9 else { return nil }
        let snippet = json["snippet"]?.stringValue ?? ""
        return MessageHit(
            sessionId: sessionId, conversationTitle: json["conversationTitle"]?.stringValue ?? "", isChannel: kind == "channel",
            isBot: json["isBot"]?.boolValue == true, messageId: messageId, messageIndex: Int(index),
            senderName: text(json["senderName"]), createdAt: text(json["createdAt"]), fileName: text(json["attachment"]?["fileName"]),
            snippet: snippet, matches: (json["matchRanges"]?.arrayValue ?? []).compactMap { range($0, in: snippet) })
    }

    /// The server counts UTF-16 units, as JavaScript does.
    private static func range(_ json: JSONValue, in snippet: String) -> Range<String.Index>? {
        guard let start = json["start"]?.numberValue, let end = json["end"]?.numberValue,
              start >= 0, end > start, end <= Double(snippet.utf16.count) else { return nil }
        return Range(NSRange(location: Int(start), length: Int(end) - Int(start)), in: snippet)
    }
}

/// The Search tab's messages for one team.
@Observable
final class MessageSearchState {
    typealias Fetch = (_ team: String, _ text: String, _ cursor: String?) async throws -> MessageHits
    enum Phase { case idle, searching, failed, found }

    private(set) var phase = Phase.idle
    private(set) var hits: [MessageHit] = []
    private(set) var indexing = false
    private(set) var loadingMore = false
    private(set) var moreFailed = false
    /// False once a server answered that it has no such search: nothing about messages is shown then.
    private(set) var available = true
    private var cursor: String?
    private var team = ""
    private var query = ""
    @ObservationIgnored private let fetch: Fetch

    var hasMore: Bool { cursor != nil }

    init(fetch: @escaping Fetch) { self.fetch = fetch }

    func clear() {
        query = ""
        hits = []
        cursor = nil
        indexing = false
        moreFailed = false
        phase = .idle
    }

    /// `wait` runs before the request, so typing on cancels it.
    func search(_ text: String, team: String?, wait: () async -> Void = {}) async {
        if let team, team != self.team {
            clear()
            self.team = team
            available = true
        }
        let asked = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !asked.isEmpty, team != nil, available else { return clear() }
        if asked == query, phase == .found { return }
        clear()
        query = asked
        phase = .searching
        let from = self.team
        await wait()
        guard !Task.isCancelled else { return }
        do {
            let page = try await fetch(from, asked, nil)
            guard !Task.isCancelled, asked == query, from == self.team else { return }
            hits = Self.unique(page.hits)
            cursor = page.nextCursor
            indexing = page.indexing
            phase = .found
        } catch is MessageSearchContract.Missing {
            guard from == self.team else { return }
            available = false
            clear()
        } catch {
            guard !Task.isCancelled, asked == query, from == self.team else { return }
            phase = .failed
        }
    }

    func more() async {
        guard let from = cursor, !loadingMore else { return }
        let asked = query, team = team
        loadingMore = true
        moreFailed = false
        defer { loadingMore = false }
        do {
            let page = try await fetch(team, asked, from)
            guard asked == query, team == self.team, cursor == from else { return }
            hits = Self.unique(hits + page.hits)
            cursor = page.nextCursor == from ? nil : page.nextCursor
        } catch {
            if asked == query, team == self.team { moreFailed = true }
        }
    }

    private static func unique(_ hits: [MessageHit]) -> [MessageHit] {
        var seen = Set<String>()
        return hits.filter { seen.insert($0.id).inserted }
    }
}
