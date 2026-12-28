import Foundation

/// What the server offers for a Bot's files (MEP-180), from `GET /agent/mexerica-storage/capabilities`.
/// Each key counts only when exactly true: an old server answers 404 or {} and nothing is shown.
nonisolated struct StorageCapabilities: Equatable, Sendable {
    let botStorage: Bool
    let shared: Bool
    let quota: Bool
    /// Moving the person's files to where new files go (S6), backups and exports (S10), files on the person's computer (S11).
    var move = false
    var backup = false
    var device = false
    /// Connecting a bucket of the person's own from the app (MEP-1270).
    var s3 = false
    /// Folders made, renamed and deleted on their own (MEP-1805).
    var folders = false
    /// The personal and team Drive, with its documents (MEP-1833).
    var drive = false
    /// The person may keep the pages their Bots make online (MEP-2205).
    var pages = false
    /// The server builds the file of a page, so the phone may publish and update one (MEP-2213).
    var pagesPublish = false

    static let none = StorageCapabilities(botStorage: false, shared: false, quota: false)

    static func parse(_ data: Data?) -> StorageCapabilities {
        guard let root = BotStorageJSON.object(data), BotStorageJSON.isTrue(root["botStorage"]) else { return .none }
        return StorageCapabilities(botStorage: true, shared: BotStorageJSON.isTrue(root["botStorageShared"]),
                                   quota: BotStorageJSON.isTrue(root["botStorageQuota"]),
                                   move: BotStorageJSON.isTrue(root["botStorageMove"]),
                                   backup: BotStorageJSON.isTrue(root["botStorageBackup"]),
                                   device: BotStorageJSON.isTrue(root["botStorageDevice"]),
                                   s3: BotStorageJSON.isTrue(root["botStorageS3"]),
                                   folders: BotStorageJSON.isTrue(root["driveFolders"]),
                                   drive: BotStorageJSON.isTrue(root["botStorageShared"]) && BotStorageJSON.isTrue(root["botStorageDocuments"]),
                                   pages: BotStorageJSON.isTrue(root["botPages"]),
                                   pagesPublish: BotStorageJSON.isTrue(root["botPages"]) && BotStorageJSON.isTrue(root["botPagesAssemble"]))
    }
}

/// The two Drives of a team on the phone (MEP-1833).
nonisolated enum DriveScope: String, CaseIterable, Sendable { case personal, team }

/// The six folders every Bot has, in the order the Desktop shows them.
nonisolated let botFolders = ["recebidos", "gerados", "whatsapp", "conversas", "backups", "exportacoes"]

nonisolated struct StoredFile: Equatable, Identifiable, Sendable {
    let id: String
    let folder: String
    let name: String
    let size: Int64
    let ready: Bool
    let createdAt: String
    var purgeAfter: String?
    var updatedAt: String?
    var contentType: String?
}

nonisolated struct FileListing: Equatable, Sendable {
    let files: [StoredFile]
    let folders: [String]
    let canWrite: Bool
    /// The top folders the server keeps as they are; nil on an older server, or below the top.
    var lockedFolders: [String]?
    /// The server finds a file by its id alone, so a link need not name its folder.
    var fileLinks = false

    static let empty = FileListing(files: [], folders: [], canWrite: false)

    /// The files shown in the trash when the person is asked, frozen: only these are deleted.
    var trashSnapshot: TrashSnapshot { TrashSnapshot(fileIds: files.map(\.id), bytes: files.reduce(0) { $0 + $1.size }) }

    static func parse(_ data: Data?) -> FileListing {
        guard let root = BotStorageJSON.object(data) else { return .empty }
        return FileListing(files: (root["files"] as? [Any] ?? []).compactMap(BotStorageJSON.file),
                           folders: (root["folders"] as? [Any] ?? []).compactMap { $0 as? String },
                           canWrite: BotStorageJSON.isTrue(root["canWrite"]),
                           lockedFolders: (root["lockedFolders"] as? [Any])?.compactMap { $0 as? String },
                           fileLinks: BotStorageJSON.isTrue(root["fileLinks"]))
    }
}

nonisolated struct UsageCount: Equatable, Sendable {
    let bytes: Int64
    let files: Int64
}

nonisolated struct SpaceUsage: Equatable, Sendable {
    let bytes: Int64
    let folders: [String: UsageCount]
    let trash: UsageCount

    /// The folders and the trash (nil), biggest first: what takes up the most of the Bot's space.
    func biggest() -> [(folder: String?, bytes: Int64)] {
        let all: [(folder: String?, bytes: Int64)] = botFolders.map { ($0, folders[$0]?.bytes ?? 0) } + [(nil, trash.bytes)]
        return all.filter { $0.bytes > 0 }.enumerated().sorted { $0.element.bytes != $1.element.bytes ? $0.element.bytes > $1.element.bytes : $0.offset < $1.offset }.map(\.element)
    }

    static func parse(_ data: Data?) -> SpaceUsage {
        guard let root = BotStorageJSON.object(data) else { return SpaceUsage(bytes: 0, folders: [:], trash: UsageCount(bytes: 0, files: 0)) }
        let folders = (root["folders"] as? [String: Any] ?? [:]).mapValues(BotStorageJSON.usage)
        return SpaceUsage(bytes: BotStorageJSON.count(root["bytes"]) ?? 0, folders: folders, trash: BotStorageJSON.usage(root["trash"]))
    }
}

nonisolated struct DeletionRequest: Equatable, Identifiable, Sendable {
    let id: String
    let fileIds: [String]
    let bytes: Int64
    let reason: String
    /// The person already said yes and the deletion stopped half way: it can only be resumed.
    let confirmed: Bool

    /// The files named that the person can see in her own Bot's space; the rest are only counted.
    func files(in known: [StoredFile]) -> (found: [StoredFile], unknown: Int) {
        let byId = Dictionary(known.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        let found = fileIds.compactMap { byId[$0] }
        return (found, fileIds.count - found.count)
    }

    static func parseList(_ data: Data?) -> [DeletionRequest] {
        guard let list = BotStorageJSON.object(data)?["deletions"] as? [Any] else { return [] }
        return list.compactMap { item in
            guard let o = item as? [String: Any], let id = o["id"] as? String, let ids = o["fileIds"] as? [Any],
                  let bytes = BotStorageJSON.count(o["bytes"]), o["createdAt"] is String, o["expiresAt"] is String else { return nil }
            return DeletionRequest(id: id, fileIds: ids.compactMap { $0 as? String }, bytes: bytes,
                                   reason: o["reason"] as? String ?? "", confirmed: BotStorageJSON.isTrue(o["confirmed"]))
        }
    }
}

/// The person's quota. A nil limit is no limit; a zero limit is a real one, with no space at all.
nonisolated struct StorageQuota: Equatable, Sendable {
    enum Level: Equatable, Sendable { case ok, near, full }

    let bytes: Int64
    let limitBytes: Int64?
    let freeBytes: Int64?

    /// How full it is: near from 90%, full when nothing is left; nil without a limit.
    func meter() -> (percent: Int, level: Level)? {
        guard let limit = limitBytes else { return nil }
        if limit == 0 { return (100, .full) }
        let percent = Int(min(100, (Double(bytes) / Double(limit) * 100).rounded()))
        let level: Level = (freeBytes ?? 0) <= 0 ? .full : percent >= 90 ? .near : .ok
        return (percent, level)
    }

    static func parse(_ data: Data?) -> StorageQuota? {
        guard let root = BotStorageJSON.object(data), let bytes = BotStorageJSON.count(root["bytes"]) else { return nil }
        let limit = BotStorageJSON.count(root["limitBytes"])
        let free = limit.map { BotStorageJSON.count(root["freeBytes"]) ?? max(0, $0 - bytes) }
        return StorageQuota(bytes: bytes, limitBytes: limit, freeBytes: free)
    }
}

/// The routes of one Bot's space, with its team as a query. Ids are checked before they go in a path.
nonisolated enum BotStoragePaths {
    struct InvalidId: Error {}

    static let capabilities = "agent/mexerica-storage/capabilities"
    static let quota = "agent/mexerica-storage/usage"

    static func safeId(_ value: String) throws -> String {
        guard !value.isEmpty, value.count <= 128,
              value.unicodeScalars.allSatisfy({ CharacterSet.alphanumerics.contains($0) && $0.isASCII || $0 == "_" || $0 == "-" })
        else { throw InvalidId() }
        return value
    }

    /// The path and query under the API base, e.g. `agent/bots/<bot>/mexerica-storage/files?folder=…&teamId=…`.
    static func at(bot: String, teamId: String?, _ rest: String, _ extra: [(String, String?)] = []) throws -> (path: String, query: [URLQueryItem]) {
        let items = (extra + [("teamId", teamId)]).compactMap { name, value in value.map { URLQueryItem(name: name, value: $0) } }
        return ("agent/bots/\(try safeId(bot))/mexerica-storage/\(rest)", items)
    }

    /// The same routes for the person's own Drive in a team, or the team's (MEP-1833).
    static func drive(teamId: String?, _ scope: DriveScope, _ rest: String, _ extra: [(String, String?)] = []) throws -> (path: String, query: [URLQueryItem]) {
        let items = extra.compactMap { name, value in value.map { URLQueryItem(name: name, value: $0) } }
        return ("agent/teams/\(try safeId(teamId ?? ""))/\(scope == .personal ? "personal/" : "")mexerica-storage/\(rest)", items)
    }

    static func file(_ id: String) throws -> String { "files/\(try safeId(id))" }
    static func deletion(_ id: String) throws -> String { "deletions/\(try safeId(id))" }

    /// The full URL of a path under the API base, keeping the base's own path.
    static func url(_ base: URL, _ path: String, _ query: [URLQueryItem] = []) -> URL? {
        guard var parts = URLComponents(url: base, resolvingAgainstBaseURL: false) else { return nil }
        let prefix = parts.percentEncodedPath.hasSuffix("/") ? String(parts.percentEncodedPath.dropLast()) : parts.percentEncodedPath
        parts.percentEncodedPath = prefix + "/" + path
        parts.queryItems = query.isEmpty ? nil : query
        return parts.url
    }
}

/// The link a file's bytes may be fetched from, or nil. Only this app's own server: the same scheme,
/// host and port as the configured API, under its path, at `/mexerica-storage/objects/<ticket>`, with no
/// credentials, query or fragment. Anything else is refused.
nonisolated func botDownloadURL(_ data: Data?, server: URL) -> URL? {
    guard let link = BotStorageJSON.object(data)?["url"] as? String else { return nil }
    return botObjectURL(link, server: server)
}

/// The same check for a link the bytes are sent to or fetched from: this app's own server's ticket link, nothing else.
nonisolated func botObjectURL(_ link: String, server: URL) -> URL? {
    guard !link.contains(where: { $0 == "?" || $0 == "#" || $0 == "\\" || $0.isWhitespace }),
          let url = URLComponents(string: link), let base = URLComponents(url: server, resolvingAgainstBaseURL: false),
          let scheme = url.scheme?.lowercased(), scheme == base.scheme?.lowercased(), scheme == "https" || scheme == "http",
          let host = url.host?.lowercased(), host == base.host?.lowercased(), !host.isEmpty,
          (url.port ?? defaultPort(scheme)) == (base.port ?? defaultPort(scheme)),
          url.user == nil, url.password == nil, url.query == nil, url.fragment == nil else { return nil }
    let prefix = base.percentEncodedPath.hasSuffix("/") ? String(base.percentEncodedPath.dropLast()) : base.percentEncodedPath
    let start = prefix + "/mexerica-storage/objects/"
    guard url.percentEncodedPath.hasPrefix(start) else { return nil }
    let ticket = url.percentEncodedPath.dropFirst(start.count)
    guard !ticket.isEmpty, !ticket.allSatisfy({ $0 == "." }),
          ticket.unicodeScalars.allSatisfy({ $0.isASCII && (CharacterSet.alphanumerics.contains($0) || "_.-".unicodeScalars.contains($0)) })
    else { return nil }
    return url.url
}

private nonisolated func defaultPort(_ scheme: String) -> Int { scheme == "https" ? 443 : 80 }

/// A name the save sheet can offer: one segment, without separators or control characters.
nonisolated func botSavedName(_ name: String) -> String {
    let clean = String(name.unicodeScalars.map { "/\\:*?\"<>|".unicodeScalars.contains($0) || $0.value < 0x20 ? "_" : Character($0) })
        .trimmingCharacters(in: .whitespaces)
    let noDots = clean.drop(while: { $0 == "." })
    return noDots.isEmpty ? "file" : String(noDots.prefix(200))
}

nonisolated enum BotStorageJSON {
    static func object(_ data: Data?) -> [String: Any]? {
        guard let data else { return nil }
        return (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
    }

    static func isTrue(_ value: Any?) -> Bool {
        guard let number = value as? NSNumber, CFGetTypeID(number) == CFBooleanGetTypeID() else { return false }
        return number.boolValue
    }

    static func count(_ value: Any?) -> Int64? {
        guard let number = value as? NSNumber, CFGetTypeID(number) != CFBooleanGetTypeID() else { return nil }
        let double = number.doubleValue
        guard double.isFinite, double >= 0, double < 9e18 else { return nil }
        return Int64(double)
    }

    static func usage(_ value: Any?) -> UsageCount {
        let o = value as? [String: Any]
        return UsageCount(bytes: count(o?["bytes"]) ?? 0, files: count(o?["files"]) ?? 0)
    }

    static func file(_ raw: Any) -> StoredFile? {
        guard let o = raw as? [String: Any], let id = o["id"] as? String, let folder = o["folder"] as? String,
              let name = o["name"] as? String, let size = count(o["size"]), let created = o["createdAt"] as? String,
              let updated = o["updatedAt"] as? String else { return nil }
        return StoredFile(id: id, folder: folder, name: name, size: size, ready: o["state"] as? String == "ready",
                          createdAt: created, purgeAfter: o["purgeAfter"] as? String, updatedAt: updated,
                          contentType: o["contentType"] as? String)
    }
}

/// The trash the person agreed to empty: these ids and nothing that arrived after.
nonisolated struct TrashSnapshot: Equatable, Sendable {
    let fileIds: [String]
    let bytes: Int64
}

/// A deletion for good the person is asked to confirm.
enum BotFilesAsk: Identifiable {
    case file(StoredFile)
    case deletion(DeletionRequest)
    case trash(TrashSnapshot)

    var id: String {
        switch self {
        case .file(let file): "file-\(file.id)"
        case .deletion(let request): "deletion-\(request.id)"
        case .trash: "trash"
        }
    }

    static var bucketNote: String {
        String(localized: "If these files are in a bucket of your own, older versions and copies left there stay with whoever owns that bucket.")
    }

    /// Every confirmation that deletes for good ends with what stays in a bucket of the person's own.
    func words(count: (Int) -> String, size: (Int64) -> String) -> (title: String, message: String) {
        let title: String
        let body: String
        switch self {
        case .file(let file):
            title = String(localized: "Delete “\(file.name)” for good?")
            body = String(localized: "This cannot be undone. The file is deleted for good and cannot be recovered.")
        case .deletion(let request):
            title = String(localized: "Delete these files for good?")
            body = String(localized: "This cannot be undone. \(count(request.fileIds.count)) (\(size(request.bytes))) will be deleted for good and cannot be recovered.")
        case .trash(let snapshot):
            title = String(localized: "Empty the trash?")
            body = String(localized: "This cannot be undone. \(count(snapshot.fileIds.count)) (\(size(snapshot.bytes))) will be deleted for good and cannot be recovered.")
        }
        return (title, body + "\n\n" + Self.bucketNote)
    }

    /// What a Bot's deletion request loses, and what stays in a bucket of the person's own.
    static func deletionCard(_ request: DeletionRequest, count: (Int) -> String, size: (Int64) -> String) -> (lost: String, note: String) {
        (String(localized: "What will be lost: \(count(request.fileIds.count)), \(size(request.bytes)). This cannot be undone."), bucketNote)
    }
}
