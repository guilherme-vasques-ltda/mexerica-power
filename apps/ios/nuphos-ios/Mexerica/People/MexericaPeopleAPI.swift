import Foundation

enum MexericaPeopleLimits {
    static let maxName = 120
    static let maxRelation = 60
    static let maxContact = 200
    static let maxNotes = 4_000
    static let maxLogText = 400
    static let maxLogEntries = 30

    enum Problem: Equatable, Sendable {
        case emptyName
        case nameTooLong(Int)
        case relationTooLong(Int)
        case contactTooLong(Int)
        case notesTooLong(Int)
        case emptyHistory
        case historyTooLong(Int)
    }

    static func validatePerson(name: String, relation: String, contact: String, notes: String) -> Problem? {
        let trimmedName = name.trimmingCharacters(in: .whitespacesAndNewlines)
        let trimmedRelation = relation.trimmingCharacters(in: .whitespacesAndNewlines)
        let trimmedContact = contact.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmedName.isEmpty { return .emptyName }
        if trimmedName.utf16.count > maxName { return .nameTooLong(trimmedName.utf16.count) }
        if trimmedRelation.utf16.count > maxRelation { return .relationTooLong(trimmedRelation.utf16.count) }
        if trimmedContact.utf16.count > maxContact { return .contactTooLong(trimmedContact.utf16.count) }
        if notes.utf16.count > maxNotes { return .notesTooLong(notes.utf16.count) }
        return nil
    }

    static func validateHistory(_ text: String) -> Problem? {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.isEmpty { return .emptyHistory }
        if trimmed.utf16.count > maxLogText { return .historyTooLong(trimmed.utf16.count) }
        return nil
    }
}

struct MexericaPeopleCapabilities: Equatable, Sendable {
    let teamName: String?
    let extras: Bool
    let history: Bool
}

struct MexericaPersonDate: Identifiable, Codable, Equatable, Hashable, Sendable {
    let id: String
    let label: String
    let month: Int
    let day: Int
    let year: Int?

    private enum CodingKeys: String, CodingKey { case id, label, month, day, year }

    /// The personal-people schema requires `"year": null` explicitly (not omitted) when unknown.
    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(id, forKey: .id)
        try c.encode(label, forKey: .label)
        try c.encode(month, forKey: .month)
        try c.encode(day, forKey: .day)
        try c.encode(year, forKey: .year)
    }
}

struct MexericaPersonRoutine: Identifiable, Codable, Equatable, Hashable, Sendable {
    let id: String
    let label: String
    let unit: String
    let every: Int
    let start: String
    let lastDone: String?
    let paused: Bool

    private enum CodingKeys: String, CodingKey { case id, label, unit, every, start, lastDone, paused }

    /// The personal-people schema requires `"lastDone": null` explicitly (not omitted) when never done.
    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(id, forKey: .id)
        try c.encode(label, forKey: .label)
        try c.encode(unit, forKey: .unit)
        try c.encode(every, forKey: .every)
        try c.encode(start, forKey: .start)
        try c.encode(lastDone, forKey: .lastDone)
        try c.encode(paused, forKey: .paused)
    }
}

struct MexericaPersonLogEntry: Identifiable, Codable, Equatable, Hashable, Sendable {
    let id: String
    let at: String
    let text: String
    let sessionId: String?

    private enum CodingKeys: String, CodingKey { case id, at, text, sessionId }

    /// `sessionId` is optional (omitted when nil, never null).
    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(id, forKey: .id)
        try c.encode(at, forKey: .at)
        try c.encode(text, forKey: .text)
        try c.encodeIfPresent(sessionId, forKey: .sessionId)
    }
}

struct MexericaPerson: Identifiable, Equatable, Hashable, Sendable, Decodable {
    let id: String
    let rev: Int
    let name: String
    let relation: String
    let notes: String
    let contact: String?
    let dates: [MexericaPersonDate]
    let routines: [MexericaPersonRoutine]
    let log: [MexericaPersonLogEntry]

    private enum CodingKeys: String, CodingKey {
        case id, rev, name, relation, notes, contact, dates, routines, log
    }

    init(
        id: String, rev: Int, name: String, relation: String = "", notes: String = "",
        contact: String? = nil, dates: [MexericaPersonDate] = [],
        routines: [MexericaPersonRoutine] = [], log: [MexericaPersonLogEntry] = []
    ) {
        self.id = id
        self.rev = rev
        self.name = name
        self.relation = relation
        self.notes = notes
        self.contact = contact
        self.dates = dates
        self.routines = routines
        self.log = log
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        rev = try c.decode(Int.self, forKey: .rev)
        name = (try? c.decode(String.self, forKey: .name)) ?? ""
        relation = (try? c.decode(String.self, forKey: .relation)) ?? ""
        notes = (try? c.decode(String.self, forKey: .notes)) ?? ""
        contact = try? c.decodeIfPresent(String.self, forKey: .contact)
        dates = (try? c.decode([MexericaPersonDate].self, forKey: .dates)) ?? []
        routines = (try? c.decode([MexericaPersonRoutine].self, forKey: .routines)) ?? []
        log = (try? c.decode([MexericaPersonLogEntry].self, forKey: .log)) ?? []
    }

    var initials: String {
        let parts = name.split(whereSeparator: \.isWhitespace)
        let chars = parts.prefix(2).compactMap(\.first)
        return chars.isEmpty ? "?" : String(chars).uppercased()
    }
}

struct MexericaPeopleSnapshot: Equatable, Sendable, Decodable {
    let revision: Int
    let people: [MexericaPerson]
}

struct MexericaPersonFields: Encodable, Equatable, Sendable {
    var name: String
    var relation: String
    var notes: String
    var contact: String?
    var dates: [MexericaPersonDate]
    var routines: [MexericaPersonRoutine]
    var log: [MexericaPersonLogEntry]?

    private enum CodingKeys: String, CodingKey {
        case name, relation, notes, contact, dates, routines, log
    }

    /// `contact` and `log` are optional keys in the strict schema: omit when nil.
    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(name, forKey: .name)
        try c.encode(relation, forKey: .relation)
        try c.encode(notes, forKey: .notes)
        try c.encodeIfPresent(contact, forKey: .contact)
        try c.encode(dates, forKey: .dates)
        try c.encode(routines, forKey: .routines)
        try c.encodeIfPresent(log, forKey: .log)
    }
}

struct MexericaHistoryDraft {
    let opId = MexericaPeopleAPI.newOpId()
    let entry: MexericaPersonLogEntry

    init(text: String) {
        entry = MexericaPersonLogEntry(
            id: UUID().uuidString.lowercased(),
            at: ISO8601DateFormatter().string(from: Date()),
            text: text.trimmingCharacters(in: .whitespacesAndNewlines),
            sessionId: nil
        )
    }
}

enum MexericaPeopleError: Error, Equatable {
    case unavailable
    case conflict
    case failed(String)
}

/// Talks directly to `/teams/:teamId/personal-people/v1` with the required `X-Mexerica-Expected-User` header.
struct MexericaPeopleAPI: Sendable {
    let token: String
    let teamId: String
    let userId: String

    private var base: String { "teams/\(teamId)/personal-people/v1" }
    private var headers: [String: String] { ["X-Mexerica-Expected-User": userId] }

    static func newOpId() -> String {
        let ms = Int64((Date().timeIntervalSince1970 * 1000.0).rounded())
        return "\(ms)-\(UUID().uuidString.lowercased())"
    }

    struct CreateBody: Encodable, Sendable {
        let kind = "person.create"
        let id: String
        let opId: String
        let fields: MexericaPersonFields
    }

    struct EditBody: Encodable, Sendable {
        let kind = "person.edit"
        let id: String
        let opId: String
        let baseRev: Int
        let fields: MexericaPersonFields
    }

    struct DeleteBody: Encodable, Sendable {
        let kind = "person.delete"
        let id: String
        let opId: String
        let baseRev: Int
    }

    /// Distinguishes server unavailability (403/404/unsupported) from network/5xx errors.
    func capability() async throws -> MexericaPeopleCapabilities {
        guard !token.isEmpty, !teamId.isEmpty, !userId.isEmpty else {
            throw MexericaPeopleError.unavailable
        }
        struct Wire: Decodable {
            let personalPeople: Bool?
            let version: Int?
            let personExtras: Int?
            let personLog: Int?
            let teamName: String?
        }
        let data = try await send("GET", "capability", body: Optional<Int>.none, timeout: 15)
        guard let wire = try? JSONDecoder().decode(Wire.self, from: data),
              wire.personalPeople == true, wire.version == 1 else {
            throw MexericaPeopleError.unavailable
        }
        return MexericaPeopleCapabilities(
            teamName: wire.teamName,
            extras: (wire.personExtras ?? 0) >= 1,
            history: (wire.personLog ?? 0) >= 1
        )
    }

    func snapshot() async throws -> MexericaPeopleSnapshot {
        let data = try await send("GET", "snapshot", body: Optional<Int>.none)
        return try JSONDecoder().decode(MexericaPeopleSnapshot.self, from: data)
    }

    func create(id: String, opId: String, fields: MexericaPersonFields) async throws {
        _ = try await send("POST", "apply", body: CreateBody(id: id, opId: opId, fields: fields))
    }

    func edit(id: String, opId: String, baseRev: Int, fields: MexericaPersonFields) async throws {
        _ = try await send("POST", "apply", body: EditBody(id: id, opId: opId, baseRev: baseRev, fields: fields))
    }

    func delete(id: String, opId: String, baseRev: Int) async throws {
        _ = try await send("POST", "apply", body: DeleteBody(id: id, opId: opId, baseRev: baseRev))
    }

    private func send<B: Encodable>(_ method: String, _ route: String, body: B?, timeout: TimeInterval = 20) async throws -> Data {
        do {
            return try await AgentChatAPI.send(method, "\(base)/\(route)", token: token, body: body, timeout: timeout, headers: headers)
        } catch AgentChatAPI.Conflict.other(let code, _, 404) where route == "apply" && code == "not_found" {
            throw MexericaPeopleError.conflict
        } catch AgentChatAPI.Conflict.other(_, _, let status) where status == 403 || status == 404 {
            throw MexericaPeopleError.unavailable
        } catch AgentChatAPI.Conflict.other(let code, let message, let status) where status == 409 {
            if code == "personal_people_conflict" || code == "personal_people_duplicate" { throw MexericaPeopleError.conflict }
            throw MexericaPeopleError.failed(message)
        } catch {
            throw MexericaPeopleError.failed(error.localizedDescription)
        }
    }
}
