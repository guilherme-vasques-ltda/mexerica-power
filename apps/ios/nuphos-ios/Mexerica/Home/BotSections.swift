import Foundation

/// A person's Sessions on Bots (MEP-413): named groups of Bots, kept per person and per team on the
/// server (`/teams/:teamId/mexerica-home/sections`). A Bot belongs to one Session at most; a Bot in
/// none is under "My Bots". The order of `sessionIds` is the order on screen.
struct BotSection: Codable, Equatable, Identifiable, Sendable {
    var id: String
    var name: String
    var collapsed: Bool
    var sessionIds: [String]

    init(id: String, name: String, collapsed: Bool = false, sessionIds: [String] = []) {
        self.id = id
        self.name = name
        self.collapsed = collapsed
        self.sessionIds = sessionIds
    }
}

/// What `GET` and `PUT /sections` answer, and what a `409 bot_sections_changed` carries.
struct BotSectionsSnapshot: Codable, Equatable, Sendable {
    var sections: [BotSection]
    var revision: Int
    var updatedAt: String?

    static let empty = BotSectionsSnapshot(sections: [], revision: 0, updatedAt: nil)
}

/// One change a person makes. The same change is applied on screen at once, sent to the server, and
/// applied again over the server's copy when another device saved first (409).
enum BotSectionsEdit: Equatable, Sendable {
    case create(id: String, name: String, sessionIds: [String])
    case rename(id: String, name: String)
    case delete(id: String)
    case setCollapsed(id: String, collapsed: Bool)
    /// Into a Session (at `index`, or at the end), or out of every Session when `sectionId` is nil.
    case move(sessionId: String, sectionId: String?, index: Int?)
    /// Back to a list kept before, as Undo does.
    case restore([BotSection])

    /// The list after this change. A change naming a Session that is gone changes nothing, so a
    /// change replayed over another device's list never brings a deleted Session back.
    func apply(to sections: [BotSection]) -> [BotSection] {
        var sections = sections
        switch self {
        case .create(let id, let name, let sessionIds):
            guard !sections.contains(where: { $0.id == id }) else { return sections }
            let sessionIds = sessionIds.filter { BotSections.isSessionId($0) }
            let moved = Set(sessionIds)
            for i in sections.indices { sections[i].sessionIds.removeAll { moved.contains($0) } }
            let unique = sessionIds.reduce(into: [String]()) { if !$0.contains($1) { $0.append($1) } }
            sections.append(BotSection(id: id, name: name, sessionIds: unique))
        case .rename(let id, let name):
            guard let i = sections.firstIndex(where: { $0.id == id }) else { return sections }
            sections[i].name = name
        case .delete(let id):
            sections.removeAll { $0.id == id }
        case .setCollapsed(let id, let collapsed):
            guard let i = sections.firstIndex(where: { $0.id == id }) else { return sections }
            sections[i].collapsed = collapsed
        case .move(let sessionId, let sectionId, let index):
            guard BotSections.isSessionId(sessionId) else { return sections }
            if let sectionId, !sections.contains(where: { $0.id == sectionId }) { return sections }
            var position: Int?
            for i in sections.indices {
                if let at = sections[i].sessionIds.firstIndex(of: sessionId) {
                    sections[i].sessionIds.remove(at: at)
                    if sections[i].id == sectionId { position = at }
                }
            }
            guard let sectionId, let i = sections.firstIndex(where: { $0.id == sectionId }) else { return sections }
            // An index counts the list as it was, with the Bot still in it.
            var target = index ?? sections[i].sessionIds.count
            if let position, target > position { target -= 1 }
            sections[i].sessionIds.insert(sessionId, at: min(max(0, target), sections[i].sessionIds.count))
        case .restore(let kept):
            return kept
        }
        return sections
    }
}

enum BotSections {
    static let maxNameLength = 40
    static let maxSections = 50
    /// The longest Bot id a Session keeps, as the server allows.
    static let maxSessionIdLength = 64

    static func isSessionId(_ id: String) -> Bool { !id.isEmpty && id.count <= maxSessionIdLength }

    /// The ids of `section` among the Bots this app received, in order. An id the Sessions list and
    /// the Bots list does not have is never fetched nor opened: it only stays on the server as it was.
    static func listed(_ section: BotSection, among received: Set<String>) -> [String] {
        section.sessionIds.filter(received.contains)
    }

    enum NameProblem: Equatable, Sendable {
        case empty
        case duplicate
        case tooLong
    }

    /// Two names that read the same to a person are the same name, as the server compares them.
    static func nameKey(_ name: String) -> String {
        name.precomposedStringWithCompatibilityMapping
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .lowercased()
    }

    static func trimmed(_ name: String) -> String {
        name.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    /// Why `name` cannot be saved, or nil when it can. `excluding` is the Session being renamed.
    static func problem(with name: String, among sections: [BotSection], excluding id: String? = nil) -> NameProblem? {
        let name = trimmed(name)
        if name.isEmpty { return .empty }
        if name.count > maxNameLength { return .tooLong }
        let key = nameKey(name)
        if sections.contains(where: { $0.id != id && nameKey($0.name) == key }) { return .duplicate }
        return nil
    }

    /// A new Session id the server accepts (`[A-Za-z0-9_-]{1,64}`).
    static func newId() -> String {
        "s" + UUID().uuidString.replacingOccurrences(of: "-", with: "").prefix(20).lowercased()
    }

    /// The Session `sessionId` is in, or nil when it is under "My Bots".
    static func section(of sessionId: String, in sections: [BotSection]) -> BotSection? {
        sections.first { $0.sessionIds.contains(sessionId) }
    }

    /// Each top-level row with the rows below it, in order.
    static func families<Row>(_ rows: [Row], isTopLevel: (Row) -> Bool) -> [[Row]] {
        rows.reduce(into: []) { families, row in
            if isTopLevel(row) || families.isEmpty { families.append([row]) }
            else { families[families.count - 1].append(row) }
        }
    }

    /// Rows grouped as the Bots page shows them: each Session with its listed Bots in its order, then
    /// the Bots in none. A row below the top level (a thread a Bot opened) follows the row above it.
    /// A Bot listed in a Session but not on screen (archived) is left out of the group.
    static func group<Row>(
        _ rows: [Row], in sections: [BotSection], id: (Row) -> String, isTopLevel: (Row) -> Bool
    ) -> (sections: [(section: BotSection, rows: [Row])], loose: [Row]) {
        var families: [String: [Row]] = [:]
        var order: [String] = []
        var current: String?
        for row in rows {
            if isTopLevel(row) || current == nil {
                current = id(row)
                order.append(id(row))
            }
            families[current!, default: []].append(row)
        }
        var placed = Set<String>()
        let grouped = sections.map { section -> (section: BotSection, rows: [Row]) in
            var members: [Row] = []
            for sessionId in section.sessionIds where !placed.contains(sessionId) {
                guard let family = families[sessionId] else { continue }
                placed.insert(sessionId)
                members += family
            }
            return (section, members)
        }
        let loose = order.filter { !placed.contains($0) }.flatMap { families[$0] ?? [] }
        return (grouped, loose)
    }
}

/// Saves a change optimistically with the server's revision: applied on screen first, sent with the
/// revision it was made on, applied again once over the newer list a 409 brings, and undone on screen
/// when it still cannot be saved. Kept apart from the network so its rules can be tested.
struct BotSectionsSaver: Sendable {
    /// The server's answer to a save that lost the race, with the list it holds now.
    struct Conflict: Error, Sendable {
        let current: BotSectionsSnapshot?
    }

    enum Outcome: Equatable, Sendable {
        /// Saved: the server's list from now on.
        case saved(BotSectionsSnapshot)
        /// Not saved: show this list (the one before the change, or the server's latest) and say so.
        case failed(BotSectionsSnapshot, conflict: Bool)
    }

    let put: @Sendable (_ expectedRevision: Int, _ sections: [BotSection]) async throws -> BotSectionsSnapshot
    let get: @Sendable () async throws -> BotSectionsSnapshot

    func save(_ edit: BotSectionsEdit, over before: BotSectionsSnapshot) async -> Outcome {
        do {
            return .saved(try await put(before.revision, edit.apply(to: before.sections)))
        } catch let conflict as Conflict {
            // Another device saved first: the same change once more over what it saved.
            let latest: BotSectionsSnapshot
            if let current = conflict.current {
                latest = current
            } else if let read = try? await get() {
                latest = read
            } else {
                return .failed(before, conflict: true)
            }
            if let saved = try? await put(latest.revision, edit.apply(to: latest.sections)) { return .saved(saved) }
            return .failed((try? await get()) ?? latest, conflict: true)
        } catch {
            return .failed(before, conflict: false)
        }
    }
}
