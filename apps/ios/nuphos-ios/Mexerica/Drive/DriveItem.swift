import Foundation

/// A folder, a document or a file of an open place of the Drive (MEP-2204), with the rules the computer follows.
nonisolated enum DriveItem: Identifiable, Equatable, Sendable {
    case folder(String)
    case document(DriveEntry)
    case file(StoredFile)

    var id: String {
        switch self {
        case .folder(let path): "dir:\(path)"
        case .document(let document): "doc:\(document.id)"
        case .file(let file): "file:\(file.id)"
        }
    }

    var name: String {
        switch self {
        case .folder(let path): botPathName(path)
        case .document(let document): document.title
        case .file(let file): file.name
        }
    }

    var updatedAt: String? {
        switch self {
        case .folder: nil
        case .document(let document): document.updatedAt
        case .file(let file): file.updatedAt
        }
    }

    var size: Int64? { if case .file(let file) = self { file.size } else { nil } }
}

nonisolated enum DriveOrder: String, CaseIterable, Sendable { case name, reverse, modified, size }

/// Folders first; inside each group by `order`, and by name when two tie or have no date or size.
nonisolated func driveItems(_ rows: DriveRows, in folder: String, order: DriveOrder) -> [DriveItem] {
    func byName(_ a: DriveItem, _ b: DriveItem) -> Bool {
        a.name.compare(b.name, options: [.caseInsensitive, .diacriticInsensitive, .numeric]) == .orderedAscending
    }
    func before(_ a: DriveItem, _ b: DriveItem) -> Bool {
        switch order {
        case .name: byName(a, b)
        case .reverse: byName(b, a)
        case .modified: a.updatedAt == b.updatedAt ? byName(a, b) : (a.updatedAt ?? "") > (b.updatedAt ?? "")
        case .size: a.size == b.size ? byName(a, b) : (a.size ?? -1) > (b.size ?? -1)
        }
    }
    let folders = rows.folders.map { DriveItem.folder(botPathIn(folder, $0)) }
    let others = rows.documents.map(DriveItem.document) + rows.files.map(DriveItem.file)
    return folders.sorted(by: before) + others.sorted(by: before)
}

/// Date and size are offered only when something on screen has one.
nonisolated func driveOrders(_ items: [DriveItem]) -> [DriveOrder] {
    DriveOrder.allCases.filter { order in
        switch order {
        case .name, .reverse: true
        case .modified: items.contains { $0.updatedAt != nil }
        case .size: items.contains { $0.size != nil }
        }
    }
}

/// A starting folder the server refuses to rename, move or delete. An older server does not list them, so their names tell.
nonisolated func driveLocked(_ path: String, lockedFolders: [String]?) -> Bool {
    guard !path.isEmpty, !path.contains("/") else { return false }
    if let lockedFolders { return lockedFolders.contains(path) }
    return driveStartingKind(path) != nil
}

/// Which starting folder a name is, in any language: its position in `driveStartingFolders`.
nonisolated func driveStartingKind(_ name: String) -> Int? {
    let wanted = name.precomposedStringWithCanonicalMapping.lowercased()
    for names in driveStartingFolders {
        if let index = names.firstIndex(where: { $0.precomposedStringWithCanonicalMapping.lowercased() == wanted }) { return index }
    }
    return nil
}

/// The emblem on a folder; only a starting folder at the top of the Drive has one.
nonisolated func driveEmblem(_ path: String) -> String? {
    guard !path.contains("/"), let kind = driveStartingKind(path) else { return nil }
    return ["doc.text", "tablecells", "photo", "play", "tray", "shippingbox"][kind]
}

nonisolated enum DriveFileKind: Equatable, Sendable {
    case image, video, audio, archive, pdf, sheet, text, code, other

    var symbol: String {
        switch self {
        case .image: "photo"
        case .video: "film"
        case .audio: "waveform"
        case .archive: "doc.zipper"
        case .pdf: "doc.richtext"
        case .sheet: "tablecells"
        case .text: "doc.text"
        case .code: "chevron.left.forwardslash.chevron.right"
        case .other: "doc"
        }
    }
}

nonisolated func driveExtension(_ name: String) -> String {
    guard let dot = name.lastIndex(of: "."), dot != name.startIndex else { return "" }
    return name[name.index(after: dot)...].lowercased()
}

nonisolated func driveFileKind(_ name: String, contentType: String?) -> DriveFileKind {
    let ext = driveExtension(name)
    let type = contentType ?? ""
    func any(_ list: String) -> Bool { list.split(separator: " ").contains { $0 == ext } }
    if type.hasPrefix("image/") || any("png svg jpg jpeg webp gif heic avif") { return .image }
    if type.hasPrefix("video/") || any("mp4 mov webm mkv") { return .video }
    if type.hasPrefix("audio/") || any("mp3 m4a wav ogg flac") { return .audio }
    if any("zip tar gz tgz 7z rar") { return .archive }
    if any("pdf") { return .pdf }
    if any("xlsx xls csv tsv numbers") { return .sheet }
    if any("md txt doc docx rtf") { return .text }
    if any("ts tsx js jsx py go rs sh json yaml yml toml sql html css") { return .code }
    return .other
}

/// What moving `item` asks the server, or nil when this person may not move it.
nonisolated func driveMove(_ item: DriveItem, userId: String, canWrite: Bool, holdsFolders: Bool, lockedFolders: [String]?) -> BotFolderAsk? {
    guard canWrite else { return nil }
    switch item {
    case .folder(let path): return holdsFolders && !driveLocked(path, lockedFolders: lockedFolders) ? .moveFolder(path) : nil
    case .document(let document): return document.canEdit && !document.archived && !document.shared(with: userId) ? .moveDocument(document) : nil
    case .file(let file): return file.ready ? .moveFile(file) : nil
    }
}

/// The items that did not move: up to three names and how many more.
nonisolated func driveFailedNames(_ names: [String]) -> String {
    let shown = names.prefix(3).joined(separator: ", ")
    return names.count > 3 ? shown + " " + String(localized: "+\(names.count - 3) more") : shown
}
