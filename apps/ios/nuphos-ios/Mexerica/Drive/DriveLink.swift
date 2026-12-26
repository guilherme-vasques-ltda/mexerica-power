import Foundation

/// An internal link to something in a Drive (MEP-2204), in the format of the computer's "Copy link". It grants nothing: the
/// server decides what whoever opens it may see.
nonisolated struct DriveLinkPage: Equatable, Identifiable, Sendable {
    let teamId: String
    let filter: String
    var id: String { teamId + "/" + filter }

    /// `<web>/teams/<teamId>/drive/<filter>`, only on the app's own web origin.
    static func target(in url: URL) -> DriveLinkPage? {
        if url.scheme != nil || url.host() != nil {
            guard url.scheme == "https", url.host()?.lowercased() == URL(string: SessionLink.webBase)?.host(), url.port == nil,
                  url.user() == nil else { return nil }
        }
        let parts = url.path(percentEncoded: true).split(separator: "/").map(String.init)
        guard parts.count == 4, parts[0] == "teams", parts[2] == "drive", parts[1].wholeMatch(of: #/[0-9a-fA-F]{24}/#) != nil,
              let filter = parts[3].removingPercentEncoding, filter.hasPrefix("browse:") else { return nil }
        return DriveLinkPage(teamId: parts[1], filter: filter)
    }

    var url: URL? {
        URL(string: "\(SessionLink.webBase)/teams/\(SessionLink.segment(teamId))/drive/\(SessionLink.segment(filter))")
    }
}

/// What a link's filter points at, for the person opening it.
nonisolated enum DriveLinkTarget: Equatable, Sendable {
    case document(String)
    case folder(DriveScope, String)
    /// `folder` is nil when the server finds a file by its id alone.
    case file(DriveScope, folder: String?, id: String)
    /// Someone else's personal Drive, a Bot's or a group's, which the phone has no screen for, or a broken link.
    case unavailable

    static func parse(_ filter: String, userId: String) -> DriveLinkTarget {
        func id(_ value: Any?) -> String? { (value as? String).flatMap { try? BotStoragePaths.safeId($0) } }
        if filter.hasPrefix("browse:link:") {
            let json = Data(filter.dropFirst("browse:link:".count).utf8)
            guard let raw = (try? JSONSerialization.jsonObject(with: json)) as? [Any], raw.count == 4,
                  let scope = (raw[0] as? String).flatMap(DriveScope.init(rawValue:)),
                  raw[1] as? String == (scope == .personal ? userId : ""),
                  raw[2] is NSNull || (raw[2] as? String).map({ $0.utf16.count <= 1024 }) == true else { return .unavailable }
            let folder = raw[2] as? String
            if raw[3] is NSNull { return folder.map { $0.isEmpty ? .unavailable : .folder(scope, $0) } ?? .unavailable }
            return id(raw[3]).map { .file(scope, folder: folder, id: $0) } ?? .unavailable
        }
        if filter.hasPrefix("browse:folder:") { return .folder(.team, String(filter.dropFirst("browse:folder:".count))) }
        return id(String(filter.dropFirst("browse:".count))).map { .document($0) } ?? .unavailable
    }
}

/// The filter the computer writes for an item; nil where there is nothing to link to.
nonisolated func driveLinkFilter(_ item: DriveItem, scope: DriveScope, userId: String, fileLinks: Bool) -> String? {
    func link(_ folder: String?, _ file: String?) -> String? {
        let parts: [Any] = [scope.rawValue, scope == .personal ? userId : "", folder ?? NSNull(), file ?? NSNull()]
        guard let data = try? JSONSerialization.data(withJSONObject: parts, options: [.withoutEscapingSlashes]) else { return nil }
        return "browse:link:" + String(decoding: data, as: UTF8.self)
    }
    switch item {
    case .document(let document): return "browse:" + document.id
    case .folder(let path): return link(path, nil)
    case .file(let file): return file.ready ? link(fileLinks ? nil : file.folder, file.id) : nil
    }
}
