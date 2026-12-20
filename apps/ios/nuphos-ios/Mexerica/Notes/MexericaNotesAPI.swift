import Foundation

struct MexericaNotesCapabilities: Equatable, Sendable {
    let teamName: String?
    let extras: Bool
}

struct MexericaNoteSummary: Identifiable, Equatable, Hashable, Sendable, Decodable {
    let id: String
    let rev: Int
    let title: String
    let category: String
    let color: String
    let pinned: Bool
    let archived: Bool
    let preview: String
    let createdAt: String
    let updatedAt: String

    private enum CodingKeys: String, CodingKey {
        case id, rev, title, category, color, pinned, archived, preview, createdAt, updatedAt
    }

    init(
        id: String, rev: Int, title: String, category: String, color: String = "",
        pinned: Bool = false, archived: Bool = false, preview: String = "",
        createdAt: String = "", updatedAt: String = ""
    ) {
        self.id = id
        self.rev = rev
        self.title = title
        self.category = category
        self.color = color
        self.pinned = pinned
        self.archived = archived
        self.preview = preview
        self.createdAt = createdAt
        self.updatedAt = updatedAt
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        rev = try c.decode(Int.self, forKey: .rev)
        title = (try? c.decode(String.self, forKey: .title)) ?? ""
        category = (try? c.decode(String.self, forKey: .category)) ?? ""
        color = (try? c.decode(String.self, forKey: .color)) ?? ""
        pinned = (try? c.decode(Bool.self, forKey: .pinned)) ?? false
        archived = (try? c.decode(Bool.self, forKey: .archived)) ?? false
        preview = (try? c.decode(String.self, forKey: .preview)) ?? ""
        createdAt = (try? c.decode(String.self, forKey: .createdAt)) ?? ""
        updatedAt = (try? c.decode(String.self, forKey: .updatedAt)) ?? ""
    }
}

struct MexericaNote: Identifiable, Equatable, Sendable, Decodable {
    let id: String
    let rev: Int
    let title: String
    let body: String
    let category: String
    let color: String
    let pinned: Bool
    let archived: Bool
    let createdAt: String
    let updatedAt: String

    private enum CodingKeys: String, CodingKey {
        case id, rev, title, body, category, color, pinned, archived, createdAt, updatedAt
    }

    init(
        id: String, rev: Int, title: String, body: String, category: String,
        color: String = "", pinned: Bool = false, archived: Bool = false,
        createdAt: String = "", updatedAt: String = ""
    ) {
        self.id = id
        self.rev = rev
        self.title = title
        self.body = body
        self.category = category
        self.color = color
        self.pinned = pinned
        self.archived = archived
        self.createdAt = createdAt
        self.updatedAt = updatedAt
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        rev = try c.decode(Int.self, forKey: .rev)
        title = (try? c.decode(String.self, forKey: .title)) ?? ""
        body = (try? c.decode(String.self, forKey: .body)) ?? ""
        category = (try? c.decode(String.self, forKey: .category)) ?? ""
        color = (try? c.decode(String.self, forKey: .color)) ?? ""
        pinned = (try? c.decode(Bool.self, forKey: .pinned)) ?? false
        archived = (try? c.decode(Bool.self, forKey: .archived)) ?? false
        createdAt = (try? c.decode(String.self, forKey: .createdAt)) ?? ""
        updatedAt = (try? c.decode(String.self, forKey: .updatedAt)) ?? ""
    }
}

struct MexericaNoteFields: Encodable, Sendable {
    var title: String
    var body: String
    var category: String
    var color: String?
    var pinned: Bool?
    var archived: Bool?
}

enum MexericaNotesError: Error, Equatable {
    case unavailable
    case conflict
    case failed(String)
}

/// Talks directly to `/teams/:teamId/personal-notes/v1` using the app's auth transport and the
/// required `X-Mexerica-Expected-User` isolation header.
struct MexericaNotesAPI: Sendable {
    let token: String
    let teamId: String
    let userId: String

    private var base: String { "teams/\(teamId)/personal-notes/v1" }
    private var headers: [String: String] { ["X-Mexerica-Expected-User": userId] }

    static func newOpId() -> String {
        let ms = Int64((Date().timeIntervalSince1970 * 1000.0).rounded())
        return "\(ms)-\(UUID().uuidString.lowercased())"
    }

    func capability() async -> MexericaNotesCapabilities? {
        guard !token.isEmpty, !teamId.isEmpty, !userId.isEmpty else { return nil }
        struct Wire: Decodable {
            let personalNotes: Bool?
            let version: Int?
            let noteExtras: Int?
            let teamName: String?
        }
        guard let data = try? await AgentChatAPI.send(
            "GET", "\(base)/capability", token: token, body: Optional<Int>.none, timeout: 15, headers: headers
        ),
              let wire = try? JSONDecoder().decode(Wire.self, from: data),
              wire.personalNotes == true, wire.version == 1 else {
            return nil
        }
        return MexericaNotesCapabilities(teamName: wire.teamName, extras: (wire.noteExtras ?? 0) >= 1)
    }

    func list() async throws -> [MexericaNoteSummary] {
        struct Wire: Decodable { let notes: [MexericaNoteSummary] }
        let data = try await send("GET", "notes", body: Optional<Int>.none)
        return try JSONDecoder().decode(Wire.self, from: data).notes
    }

    func read(id: String) async throws -> MexericaNote {
        let data = try await send("GET", "notes/\(id)", body: Optional<Int>.none)
        return try JSONDecoder().decode(MexericaNote.self, from: data)
    }

    func search(query: String) async throws -> [MexericaNoteSummary] {
        struct Body: Encodable { let query: String }
        struct Wire: Decodable { let notes: [MexericaNoteSummary] }
        let data = try await send("POST", "search", body: Body(query: query))
        return try JSONDecoder().decode(Wire.self, from: data).notes
    }

    func create(id: String, fields: MexericaNoteFields) async throws {
        struct Body: Encodable {
            let kind = "note.create"
            let id: String
            let opId: String
            let fields: MexericaNoteFields
        }
        _ = try await send("POST", "apply", body: Body(id: id, opId: Self.newOpId(), fields: fields))
    }

    func edit(id: String, baseRev: Int, fields: MexericaNoteFields) async throws {
        struct Body: Encodable {
            let kind = "note.edit"
            let id: String
            let opId: String
            let baseRev: Int
            let fields: MexericaNoteFields
        }
        _ = try await send("POST", "apply", body: Body(id: id, opId: Self.newOpId(), baseRev: baseRev, fields: fields))
    }

    func delete(id: String, baseRev: Int) async throws {
        struct Body: Encodable {
            let kind = "note.delete"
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
            throw MexericaNotesError.unavailable
        } catch AgentChatAPI.Conflict.other(let code, let message, let status) where status == 409 {
            if code == "personal_notes_conflict" || code == "personal_notes_gone" {
                throw MexericaNotesError.conflict
            }
            throw MexericaNotesError.failed(message)
        } catch {
            throw MexericaNotesError.failed(error.localizedDescription)
        }
    }
}
