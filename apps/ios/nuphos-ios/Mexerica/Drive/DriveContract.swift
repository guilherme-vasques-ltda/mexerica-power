import Foundation

/// A document as the Drive lists it (MEP-1833).
nonisolated struct DriveEntry: Equatable, Identifiable, Sendable {
    let id: String
    var title: String
    let folder: String
    let scope: String
    let ownerId: String
    let version: Int64
    let updatedAt: String
    let archived: Bool
    let canEdit: Bool
    let canManage: Bool

    /// A document someone shared sits in its owner's folders, which are not this person's.
    func shared(with userId: String) -> Bool { scope == DriveScope.personal.rawValue && ownerId != userId }

    static func parse(_ raw: Any?) -> DriveEntry? {
        guard let o = raw as? [String: Any], let id = o["id"] as? String, let title = o["title"] as? String, let folder = o["folder"] as? String,
              let scope = o["scope"] as? String, let owner = o["ownerId"] as? String, let version = BotStorageJSON.count(o["version"]),
              let updated = o["updatedAt"] as? String else { return nil }
        return DriveEntry(id: id, title: title, folder: folder, scope: scope, ownerId: owner, version: version, updatedAt: updated,
                          archived: BotStorageJSON.isTrue(o["archived"]), canEdit: BotStorageJSON.isTrue(o["canEdit"]),
                          canManage: BotStorageJSON.isTrue(o["canManage"]))
    }

    static func parseList(_ data: Data) throws -> [DriveEntry] {
        guard let list = (try? JSONSerialization.jsonObject(with: data)) as? [Any] else { throw DriveUnreadable() }
        return list.compactMap(parse)
    }
}

nonisolated struct DriveUnreadable: Error {}

/// An open document; `sequence` is what archiving and restoring answer to.
nonisolated struct DriveDocument: Equatable, Sendable {
    var entry: DriveEntry
    var content: String
    let template: Bool
    let sequence: Int64?

    static func parse(_ data: Data) throws -> DriveDocument {
        guard let o = BotStorageJSON.object(data), let entry = DriveEntry.parse(o), let content = o["content"] as? String else { throw DriveUnreadable() }
        return DriveDocument(entry: entry, content: content, template: BotStorageJSON.isTrue(o["template"]), sequence: BotStorageJSON.count(o["sequence"]))
    }
}

/// A computer of the person's that can keep their documents.
nonisolated struct DriveHost: Equatable, Identifiable, Sendable {
    let id: String
    let label: String
    let state: String

    static func parseList(_ data: Data) -> [DriveHost] {
        (BotStorageJSON.object(data)?["hosts"] as? [Any] ?? []).compactMap { raw in
            guard let o = raw as? [String: Any], let id = o["id"] as? String, let label = o["label"] as? String else { return nil }
            return DriveHost(id: id, label: label, state: o["state"] as? String ?? "")
        }
    }
}

/// What an open place of the Drive shows.
nonisolated struct DriveRows: Equatable, Sendable {
    let folders: [String]
    let documents: [DriveEntry]
    let files: [StoredFile]

    var isEmpty: Bool { folders.isEmpty && documents.isEmpty && files.isEmpty }

    /// The same rows the computer shows: a folder exists when a file, a document or a person made it.
    init(documents: [DriveEntry], listing: FileListing?, scope: DriveScope, folder: String, archived: Bool) {
        let here = documents.filter { $0.scope == scope.rawValue && $0.archived == archived }
        folders = Set((listing?.folders ?? []) + driveFolders(in: here.map(\.folder), at: folder))
            .sorted { $0.compare($1, options: [.caseInsensitive, .numeric]) == .orderedAscending }
        self.documents = here.filter { $0.folder == folder }.sorted { $0.updatedAt > $1.updatedAt }
        files = listing?.files ?? []
    }
}

/// The folders right inside `folder` that `paths` go through.
nonisolated func driveFolders(in paths: [String], at folder: String) -> [String] {
    let prefix = folder.isEmpty ? "" : folder + "/"
    var found: [String] = []
    for path in paths where path.hasPrefix(prefix) && path.count > prefix.count {
        let name = String(path.dropFirst(prefix.count).prefix { $0 != "/" })
        if !found.contains(name) { found.append(name) }
    }
    return found
}

/// A document's title is free text, unlike a file's name.
nonisolated func driveValidTitle(_ typed: String) -> String? {
    let title = typed.trimmingCharacters(in: .whitespacesAndNewlines).precomposedStringWithCanonicalMapping
    return title.isEmpty || title.utf16.count > 160 ? nil : title
}

nonisolated func driveValidContent(_ content: String) -> Bool { content.utf16.count <= 250_000 && !content.contains("\0") }

nonisolated func driveFolderPath(_ folder: String) -> String {
    folder.isEmpty ? String(localized: "Drive") : folder.replacingOccurrences(of: "/", with: " / ")
}

nonisolated extension BotStorageAPI {
    private func documents(_ method: String, _ rest: String, _ body: [String: Any]? = nil) async throws -> Data {
        guard let url = BotStoragePaths.url(base, "agent/teams/\(try BotStoragePaths.safeId(teamId ?? ""))/drive/\(rest)") else { throw URLError(.badURL) }
        let request = Self.request(url, method: method, token: token, clientHeader: clientHeader, consentVersion: consentVersion)
        return try await Self.send(session, body.map { Self.json(request, $0) } ?? request)
    }

    func documents() async throws -> [DriveEntry] { try DriveEntry.parseList(await documents("GET", "documents")) }
    func document(_ id: String) async throws -> DriveDocument { try DriveDocument.parse(await documents("GET", "documents/\(BotStoragePaths.safeId(id))")) }
    func documentHosts() async throws -> [DriveHost] { DriveHost.parseList(try await documents("GET", "hosts")) }

    /// An empty document in `folder`; `host` is the computer the person chose to keep it, when the server asked.
    func createDocument(in folder: String, title: String, host: String? = nil) async throws -> DriveDocument {
        guard let drive else { throw DriveUnreadable() }
        var body: [String: Any] = ["scope": drive.rawValue, "title": title, "content": "", "folder": folder, "template": false]
        if let host { body["host"] = host }
        return try DriveDocument.parse(await documents("POST", "documents", body))
    }

    /// Saves over `document` as it was read; a newer version on the server is refused, never overwritten.
    func edit(_ document: DriveDocument, title: String? = nil, content: String? = nil, folder: String? = nil) async throws {
        let change: [String: Any] = ["action": "edit", "title": title ?? document.entry.title, "content": content ?? document.content,
                                     "folder": folder ?? document.entry.folder, "template": document.template]
        _ = try await documents("PATCH", "documents/\(BotStoragePaths.safeId(document.entry.id))", ["version": document.entry.version, "change": change])
    }

    /// Renames or moves a document, keeping what is written in it.
    func changeDocument(_ id: String, title: String? = nil, folder: String? = nil) async throws {
        try await edit(try await document(id), title: title, folder: folder)
    }

    func setArchived(_ id: String, _ archived: Bool) async throws {
        let now = try await document(id)
        guard let sequence = now.sequence else { throw DriveUnreadable() }
        let change: [String: Any] = ["action": archived ? "archive" : "restore", "expectedSequence": sequence]
        _ = try await documents("PATCH", "documents/\(BotStoragePaths.safeId(id))", ["version": now.entry.version, "change": change])
    }
}
