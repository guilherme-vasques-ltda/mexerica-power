import Foundation

/// The Search tab's rules (MEP-413), apart from its view: what matches, which part of a line to
/// show, and the searches kept on this device. Bots and Inbox questions are matched in the app,
/// ignoring accents and case; Tasks come from the conversations listing's own `search`.
enum HomeSearch {
    enum Filter: String, CaseIterable, Identifiable, Sendable {
        case all, bots, tasks, projects, messages, inbox, areas
        var id: String { rawValue }

        func shows(_ kind: Filter) -> Bool { self == .all || self == kind }
    }

    /// The query as typed, without the spaces around it.
    static func normalized(_ query: String) -> String {
        query.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    /// Keep every existing character and append the question at most once.
    static func addingBergaQuestion(_ question: String, to draft: String) -> String {
        guard !normalized(draft).isEmpty else { return question }
        guard !draft.split(whereSeparator: \.isNewline).contains(where: { $0 == question }) else { return draft }
        return draft + (draft.last?.isNewline == true ? "" : "\n") + question
    }

    /// Where `query` first appears in `text`, ignoring accents and case ("acao" finds "Ação").
    static func match(_ query: String, in text: String) -> Range<String.Index>? {
        let query = normalized(query)
        guard !query.isEmpty else { return nil }
        return text.range(of: query, options: [.caseInsensitive, .diacriticInsensitive])
    }

    static func matches(_ query: String, _ texts: [String?]) -> Bool {
        texts.contains { text in text.map { match(query, in: $0) != nil } ?? false }
    }

    /// A one-line piece of `text` that shows the match: the start when it fits, else from a little
    /// before the match, with "…" where it was cut. `range` is where the match sits in the piece.
    static func snippet(_ text: String, query: String, lead: Int = 24) -> (text: String, range: Range<String.Index>?) {
        let line = text.split(whereSeparator: \.isNewline).joined(separator: " ")
        guard let found = match(query, in: line) else { return (line, nil) }
        let before = line.distance(from: line.startIndex, to: found.lowerBound)
        guard before > lead else { return (line, found) }
        var start = line.index(found.lowerBound, offsetBy: -lead)
        // Start on a word, not inside one.
        if let space = line[start..<found.lowerBound].firstIndex(of: " ") { start = line.index(after: space) }
        let piece = "…" + line[start...]
        let offset = line.distance(from: start, to: found.lowerBound) + 1
        let length = line.distance(from: found.lowerBound, to: found.upperBound)
        let lower = piece.index(piece.startIndex, offsetBy: offset)
        return (piece, lower..<piece.index(lower, offsetBy: length))
    }

    /// The searches kept on this device, newest first, without repeats.
    struct Recents: Equatable, Sendable {
        static let limit = 8
        private(set) var items: [String]

        init(_ items: [String] = []) { self.items = Array(items.prefix(Self.limit)) }

        mutating func add(_ query: String) {
            let query = HomeSearch.normalized(query)
            guard !query.isEmpty else { return }
            let key = query.folding(options: [.caseInsensitive, .diacriticInsensitive], locale: nil)
            items.removeAll { $0.folding(options: [.caseInsensitive, .diacriticInsensitive], locale: nil) == key }
            items.insert(query, at: 0)
            if items.count > Self.limit { items.removeLast(items.count - Self.limit) }
        }

        mutating func remove(_ query: String) { items.removeAll { $0 == query } }
        mutating func clear() { items = [] }
    }
}
