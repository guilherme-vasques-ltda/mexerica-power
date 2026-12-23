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

    var id: String {
        switch self {
        case .create(let path): "create-\(path)"
        case .renameFolder(let path): "rename-\(path)"
        case .moveFolder(let path): "move-\(path)"
        case .deleteFolder(let path): "delete-\(path)"
        case .renameFile(let file): "rename-file-\(file.id)"
        case .moveFile(let file): "move-file-\(file.id)"
        }
    }

    /// The name it has now; empty for a new folder.
    var name: String {
        switch self {
        case .create: ""
        case .renameFolder(let path), .moveFolder(let path), .deleteFolder(let path): botPathName(path)
        case .renameFile(let file), .moveFile(let file): file.name
        }
    }

    /// Where it may be moved to; nil is the list of the Bot's folders, which holds nothing itself.
    func canMove(to folder: String?) -> Bool {
        guard let folder else { return false }
        switch self {
        case .moveFile(let file):
            return folder != file.folder && botUploadFolderAllowed(folder)
        case .moveFolder(let path):
            return (folder == botFolderRoot || folder.hasPrefix(botFolderRoot + "/"))
                && folder != botPathParent(path) && !(folder + "/").hasPrefix(path + "/")
        default:
            return false
        }
    }
}

nonisolated func botPathName(_ path: String) -> String { path.split(separator: "/").last.map(String.init) ?? "" }
nonisolated func botPathParent(_ path: String) -> String { path.split(separator: "/").dropLast().joined(separator: "/") }

/// Where a folder can be made or changed: only on a server that says so, and only under "gerados".
nonisolated func botCanHoldFolders(_ place: String?, canWrite: Bool, capabilities: StorageCapabilities) -> Bool {
    guard capabilities.folders, canWrite, let parts = place?.split(separator: "/") else { return false }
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
        let (path, query) = try BotStoragePaths.at(bot: bot, teamId: teamId, rest)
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
        let (path, query) = try BotStoragePaths.at(bot: bot, teamId: teamId, "folders", [("folder", folder)])
        guard let url = BotStoragePaths.url(base, path, query) else { throw URLError(.badURL) }
        _ = try await Self.send(session, Self.request(url, method: "DELETE", token: token, clientHeader: clientHeader, consentVersion: consentVersion))
    }

    /// Does what was asked, with the new `name` or the chosen `folder`.
    func perform(_ ask: BotFolderAsk, name: String = "", folder: String = "") async throws {
        switch ask {
        case .create(let inside): try await createFolder("\(inside)/\(name)")
        case .renameFolder(let path): try await renameFolder(path, to: "\(botPathParent(path))/\(name)")
        case .moveFolder(let path): try await renameFolder(path, to: "\(folder)/\(botPathName(path))")
        case .deleteFolder(let path): try await deleteFolder(path)
        case .renameFile(let file): try await renameFile(file.id, name: name)
        case .moveFile(let file): try await moveFile(file.id, folder: folder)
        }
    }
}
