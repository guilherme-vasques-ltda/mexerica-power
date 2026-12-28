import Foundation

/// The one fixed folder of a Bot that takes folders of the person's own (MEP-1805).
nonisolated let botFolderRoot = "gerados"

/// What the person asked to do with a folder or a file, in a sheet or an alert.
nonisolated enum BotFolderAsk: Identifiable, Equatable, Sendable {
    case create(inside: String)
    case renameFolder(String)
    case moveFolder(String)
    case deleteFolder(String)
    case renameFile(StoredFile)
    case moveFile(StoredFile)
    case trashFile(StoredFile)
    case renameDocument(DriveEntry)
    case moveDocument(DriveEntry)
    case archiveDocument(DriveEntry)
    /// Several items picked in the Drive, moved to one folder.
    case moveMany([BotFolderAsk])

    var id: String {
        switch self {
        case .create(let path): "create-\(path)"
        case .renameFolder(let path): "rename-\(path)"
        case .moveFolder(let path): "move-\(path)"
        case .deleteFolder(let path): "delete-\(path)"
        case .renameFile(let file): "rename-file-\(file.id)"
        case .moveFile(let file): "move-file-\(file.id)"
        case .trashFile(let file): "trash-file-\(file.id)"
        case .renameDocument(let document): "rename-document-\(document.id)"
        case .moveDocument(let document): "move-document-\(document.id)"
        case .archiveDocument(let document): "archive-document-\(document.id)"
        case .moveMany(let asks): "move-many-" + asks.map(\.id).joined(separator: ",")
        }
    }

    /// The name it has now; empty for a new folder.
    var name: String {
        switch self {
        case .create: ""
        case .renameFolder(let path), .moveFolder(let path), .deleteFolder(let path): botPathName(path)
        case .renameFile(let file), .moveFile(let file), .trashFile(let file): file.name
        case .renameDocument(let document), .moveDocument(let document), .archiveDocument(let document): document.title
        case .moveMany(let asks): String(localized: "\(asks.count) selected")
        }
    }

    /// Where it may be moved to; nil is the list of the Bot's folders, which holds nothing itself. The [drive] takes it anywhere.
    func canMove(to folder: String?, drive: Bool = false) -> Bool {
        guard let folder else { return false }
        switch self {
        case .moveFile(let file):
            return folder != file.folder && (drive || botUploadFolderAllowed(folder))
        case .moveDocument(let document):
            return folder != document.folder
        case .moveFolder(let path):
            return (drive || folder == botFolderRoot || folder.hasPrefix(botFolderRoot + "/"))
                && folder != botPathParent(path) && !(folder + "/").hasPrefix(path + "/")
        case .moveMany(let asks):
            return !asks.isEmpty && asks.allSatisfy { $0.canMove(to: folder, drive: drive) }
        default:
            return false
        }
    }
}

nonisolated func botPathName(_ path: String) -> String { path.split(separator: "/").last.map(String.init) ?? "" }
nonisolated func botPathParent(_ path: String) -> String { path.split(separator: "/").dropLast().joined(separator: "/") }

/// [name] inside [folder], where "" is the top of the Drive.
nonisolated func botPathIn(_ folder: String, _ name: String) -> String { folder.isEmpty ? name : "\(folder)/\(name)" }

/// Where a folder can be made or changed: only on a server that says so, and in a Bot's files only under "gerados".
nonisolated func botCanHoldFolders(_ place: String?, canWrite: Bool, capabilities: StorageCapabilities, drive: Bool = false) -> Bool {
    guard capabilities.folders, canWrite, let parts = place?.split(separator: "/") else { return false }
    if drive { return parts.count < 8 }
    return parts.first.map(String.init) == botFolderRoot && parts.count < 8
}

/// One folder or file name as the server takes it, or nil.
nonisolated func botValidName(_ typed: String) -> String? {
    let name = typed.trimmingCharacters(in: .whitespacesAndNewlines).precomposedStringWithCanonicalMapping
    guard !name.isEmpty, !name.hasSuffix("."), name.utf8.count <= 255,
          !name.unicodeScalars.contains(where: { "/\\:*?\"<>|".unicodeScalars.contains($0) || CharacterSet.controlCharacters.contains($0) })
    else { return nil }
    return name
}

nonisolated extension BotStorageAPI {
    private func change(_ method: String, _ rest: String, _ body: [String: Any]) async throws {
        let (path, query) = try at(rest)
        guard let url = BotStoragePaths.url(base, path, query) else { throw URLError(.badURL) }
        let request = Self.request(url, method: method, token: token, clientHeader: clientHeader, consentVersion: consentVersion)
        _ = try await Self.send(session, Self.json(request, body))
    }

    func createFolder(_ folder: String) async throws { try await change("POST", "folders", ["folder": folder]) }
    /// Renames or moves a folder with everything in it.
    func renameFolder(_ folder: String, to: String) async throws { try await change("PATCH", "folders", ["folder": folder, "to": to]) }
    func renameFile(_ id: String, name: String) async throws { try await change("PATCH", try BotStoragePaths.file(id), ["name": name]) }
    func moveFile(_ id: String, folder: String) async throws { try await change("PATCH", try BotStoragePaths.file(id), ["folder": folder]) }

    /// Its files go to the trash and its documents are archived.
    func deleteFolder(_ folder: String) async throws {
        let (path, query) = try at("folders", [("folder", folder)])
        guard let url = BotStoragePaths.url(base, path, query) else { throw URLError(.badURL) }
        _ = try await Self.send(session, Self.request(url, method: "DELETE", token: token, clientHeader: clientHeader, consentVersion: consentVersion))
    }

    /// Does what was asked, with the new `name` or the chosen `folder`.
    func perform(_ ask: BotFolderAsk, name: String = "", folder: String = "") async throws {
        switch ask {
        case .create(let inside): try await createFolder(botPathIn(inside, name))
        case .renameFolder(let path): try await renameFolder(path, to: botPathIn(botPathParent(path), name))
        case .moveFolder(let path): try await renameFolder(path, to: botPathIn(folder, botPathName(path)))
        case .deleteFolder(let path): try await deleteFolder(path)
        case .renameFile(let file): try await renameFile(file.id, name: name)
        case .moveFile(let file): try await moveFile(file.id, folder: folder)
        case .trashFile(let file): try await trash(file.id)
        case .renameDocument(let document): try await changeDocument(document.id, title: name)
        case .moveDocument(let document): try await changeDocument(document.id, folder: folder)
        case .archiveDocument(let document): try await setArchived(document.id, true)
        case .moveMany(let asks): for ask in asks { try await perform(ask, folder: folder) }
        }
    }

    /// Moves one at a time; what is refused does not stop the others and comes back to stay picked.
    func moveEach(_ asks: [BotFolderAsk], to folder: String) async -> [(ask: BotFolderAsk, error: Error)] {
        var failed: [(ask: BotFolderAsk, error: Error)] = []
        for ask in asks {
            do { try await perform(ask, folder: folder) } catch { failed.append((ask, error)) }
        }
        return failed
    }
}
