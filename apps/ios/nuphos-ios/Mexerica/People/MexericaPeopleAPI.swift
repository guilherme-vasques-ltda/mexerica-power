import Foundation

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
}

struct MexericaPersonRoutine: Identifiable, Codable, Equatable, Hashable, Sendable {
    let id: String
    let label: String
    let unit: String
    let every: Int
    let start: String
    let lastDone: String?
    let paused: Bool
}

struct MexericaPersonLogEntry: Identifiable, Codable, Equatable, Hashable, Sendable {
    let id: String
    let at: String
    let text: String
    let sessionId: String?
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

struct MexericaPersonFields: Encodable, Sendable {
    var name: String
    var relation: String
    var notes: String
    var contact: String?
    var dates: [MexericaPersonDate]
    var routines: [MexericaPersonRoutine]
    var log: [MexericaPersonLogEntry]?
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

    func capability() async -> MexericaPeopleCapabilities? {
        guard !token.isEmpty, !teamId.isEmpty, !userId.isEmpty else { return nil }
        struct Wire: Decodable {
            let personalPeople: Bool?
            let version: Int?
            let personExtras: Int?
            let personLog: Int?
            let teamName: String?
        }
        guard let data = try? await AgentChatAPI.send(
            "GET", "\(base)/capability", token: token, body: Optional<Int>.none, timeout: 15, headers: headers
        ),
              let wire = try? JSONDecoder().decode(Wire.self, from: data),
              wire.personalPeople == true, wire.version == 1 else {
            return nil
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

    func create(id: String, fields: MexericaPersonFields) async throws {
        struct Body: Encodable {
            let kind = "person.create"
            let id: String
            let opId: String
            let fields: MexericaPersonFields
        }
        _ = try await send("POST", "apply", body: Body(id: id, opId: Self.newOpId(), fields: fields))
    }

    func edit(id: String, baseRev: Int, fields: MexericaPersonFields) async throws {
        struct Body: Encodable {
            let kind = "person.edit"
            let id: String
            let opId: String
            let baseRev: Int
            let fields: MexericaPersonFields
        }
        _ = try await send("POST", "apply", body: Body(id: id, opId: Self.newOpId(), baseRev: baseRev, fields: fields))
    }

    func delete(id: String, baseRev: Int) async throws {
        struct Body: Encodable {
            let kind = "person.delete"
            let id: String
            let opId: String
            let baseRev: Int
        }
        _ = try await send("POST", "apply", body: Body(id: id, opId: Self.newOpId(), baseRev: baseRev))
    }

    private func send<B: Encodable>(_ method: String, _ route: String, body: B?) async throws -> Data {
        do {
            return try await AgentChatAPI.send(method, "\(base)/\(route)", token: token, body: body, timeout: 20, headers: headers)
        } catch AgentChatAPI.Conflict.other(_, _, let status) where status == 403 || status == 404 {
            throw MexericaPeopleError.unavailable
        } catch AgentChatAPI.Conflict.other(let code, let message, let status) where status == 409 {
            if code == "personal_people_conflict" { throw MexericaPeopleError.conflict }
            throw MexericaPeopleError.failed(message)
        } catch {
            throw MexericaPeopleError.failed(error.localizedDescription)
        }
    }
}
