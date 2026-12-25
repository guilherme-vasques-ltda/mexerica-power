import Foundation

/// What Berga and the Bots do without asking because it can be undone (MEP-1707), as the server names it.
enum AloneKind: String, CaseIterable, Sendable {
    case note, person, rename, task
    case botFace = "bot_face"

    static let allCases: [AloneKind] = [.note, .person, .botFace, .rename, .task]
    /// What a server from before My tasks lets the person choose.
    static let beforeTasks: [AloneKind] = [.note, .person, .botFace, .rename]
}

/// A value that was replaced, as the person saw it before and after.
struct AloneChange: Equatable, Sendable {
    let field: String
    let from: String
    let to: String
}

struct AloneSettings: Equatable, Sendable {
    var off: Bool
    var ask: Set<AloneKind>
    /// What this server lets the person choose, in the order shown.
    var kinds = AloneKind.beforeTasks
}

/// One action on the server's record, read from the result of the tool that did it.
struct ActedItem: Equatable, Sendable {
    let id: String
    let teamId: String
    let kind: AloneKind
    let title: String
    let changes: [AloneChange]
    var created = false
}

/// One line of the changes list. `undoId` is nil once undone.
struct AloneEntry: Equatable, Identifiable, Sendable {
    let id: String
    let at: Date
    let title: String
    let kind: AloneKind?
    let botId: String?
    let botName: String?
    let changes: [AloneChange]
    let undoId: String?
}

struct AlonePage: Equatable, Sendable {
    let entries: [AloneEntry]
    let nextCursor: String?
}

/// The wire shapes, parsed as Desktop's `act-alone/acted.ts` and `parse-history.ts` do.
enum ActAloneContract {
    struct Invalid: Error {}

    static let change = "change"
    private static let maxText = 12_000

    /// Only a server that keeps these actions announces it; an older one shows no settings.
    static func offered(_ data: Data?) -> Bool {
        guard let data, let json = try? JSONDecoder().decode(JSONValue.self, from: data) else { return false }
        return json["actAlone"]?.numberValue == 1
    }

    static func validId(_ value: String?) -> Bool {
        value?.range(of: "^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$", options: .regularExpression) != nil
    }

    /// What a finished call did that can be undone; nil for one that asked or did nothing.
    static func acted(toolName: String, output: JSONValue?) -> ActedItem? {
        let name = toolName.replacingOccurrences(of: "^.*(__|: )", with: "", options: .regularExpression)
        let saved: (kind: AloneKind, created: Bool)? = switch name {
        case "personal_person_create": (.person, true)
        case "personal_person_update": (.person, false)
        case "personal_note_create": (.note, true)
        case "personal_note_update": (.note, false)
        case "personal_task_update": (.task, false)
        default: nil
        }
        guard saved != nil || name == "rename_conversation" || name == "mexerica_settings_propose" else { return nil }
        let payload = payload(of: output)
        let item = saved == nil ? payload : object(payload?["created"]) ?? object(payload?["updated"]) ?? object(payload?["edited"])
        guard let acted = object(item?["acted"]), let id = acted["id"]?.stringValue, validId(id),
              let teamId = acted["teamId"]?.stringValue, !teamId.isEmpty else { return nil }
        if let saved {
            let title = item?["title"]?.stringValue?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            guard !title.isEmpty else { return nil }
            return ActedItem(id: id, teamId: teamId, kind: saved.kind, title: String(title.prefix(300)),
                             changes: changes(item?["changes"]), created: saved.created)
        }
        let changes = changes(acted["changes"])
        guard let kind = acted["kind"]?.stringValue.flatMap(AloneKind.init), kind == .rename || kind == .botFace, !changes.isEmpty else { return nil }
        return ActedItem(id: id, teamId: teamId, kind: kind, title: short(acted["title"]) ?? "", changes: changes)
    }

    static func settings(_ data: Data) throws -> AloneSettings {
        let json = try JSONDecoder().decode(JSONValue.self, from: data)
        guard let off = json["off"]?.boolValue, let ask = json["ask"]?.arrayValue else { throw Invalid() }
        let kinds = json["kinds"]?.arrayValue.map { $0.compactMap(\.stringValue) }
        return AloneSettings(off: off, ask: Set(ask.compactMap { $0.stringValue.flatMap(AloneKind.init) }),
                             kinds: kinds.map { names in AloneKind.allCases.filter { names.contains($0.rawValue) } } ?? AloneKind.beforeTasks)
    }

    static func undone(_ data: Data) throws -> Bool {
        try JSONDecoder().decode(JSONValue.self, from: data)["state"]?.stringValue == "undone"
    }

    /// An empty list never passes for "nothing happened" when the server could not read it.
    static func page(_ data: Data) throws -> AlonePage {
        let json = try JSONDecoder().decode(JSONValue.self, from: data)
        guard let rows = json["entries"]?.arrayValue,
              !(json["unavailable"]?.arrayValue ?? []).contains(.string(change)) else { throw Invalid() }
        let cursor = json["nextCursor"]?.stringValue
        return AlonePage(entries: rows.compactMap(entry), nextCursor: cursor?.isEmpty == true ? nil : cursor)
    }

    private static func entry(_ row: JSONValue) -> AloneEntry? {
        guard row["kind"]?.stringValue == change, let id = row["id"]?.stringValue, !id.isEmpty,
              let at = row["at"]?.stringValue.flatMap(date) else { return nil }
        let name = row["botName"]?.stringValue?.trimmingCharacters(in: .whitespacesAndNewlines)
        let undoId = row["undoId"]?.stringValue
        return AloneEntry(id: id, at: at, title: row["title"]?.stringValue ?? "", kind: row["subject"]?.stringValue.flatMap(AloneKind.init),
                          botId: row["botId"]?.stringValue, botName: name?.isEmpty == true ? nil : name,
                          changes: changes(row["changes"]), undoId: validId(undoId) ? undoId : nil)
    }

    static func date(_ text: String) -> Date? {
        (try? Date(text, strategy: Date.ISO8601FormatStyle(includingFractionalSeconds: true))) ?? (try? Date(text, strategy: .iso8601))
    }

    static func stamp(_ date: Date) -> String { date.formatted(Date.ISO8601FormatStyle(includingFractionalSeconds: true)) }

    private static func object(_ value: JSONValue?) -> JSONValue? {
        guard let value else { return nil }
        let read: JSONValue?
        if let text = value.stringValue { read = text.utf16.count < maxText ? JSONValue.parse(text) : nil } else { read = value }
        return read?.objectValue == nil ? nil : read
    }

    /// The tool's own payload, whether it arrived structured, as its one text block or bare.
    private static func payload(of output: JSONValue?) -> JSONValue? {
        let outer = object(output)
        if let structured = object(outer?["structuredContent"]) { return structured }
        if let blocks = outer?["content"]?.arrayValue, blocks.count == 1, blocks[0]["type"]?.stringValue == "text",
           let text = object(blocks[0]["text"]) { return text }
        return outer
    }

    private static func short(_ value: JSONValue?) -> String? { value?.stringValue.map { String($0.prefix(200)) } }

    private static func changes(_ value: JSONValue?) -> [AloneChange] {
        (value?.arrayValue ?? []).prefix(10).compactMap { row in
            guard let field = short(row["field"]), !field.isEmpty, let from = short(row["from"]), let to = short(row["to"]) else { return nil }
            return AloneChange(field: field, from: from, to: to)
        }
    }
}
