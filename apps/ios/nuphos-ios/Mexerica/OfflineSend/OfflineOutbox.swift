import Foundation
import Observation

/// A message this device keeps until the server says it took it (MEP-725).
struct KeptSend: Codable, Equatable, Identifiable {
    /// `offline`: never left this device. `unconfirmed`: it may have arrived, and sending it
    /// again cannot run it twice. `failed`: refused or too old, and only its person sends it again.
    enum State: String, Codable { case offline, unconfirmed, failed }

    struct File: Codable, Equatable {
        let name: String
        /// Its copy's name in the message's folder.
        let copy: String
    }

    /// The files' place on the server, to go on from the parts already there.
    struct Transfer: Codable, Equatable {
        let groupId: String
        /// The server's id of each file, by its path in the group.
        let items: [String: String]
    }

    let id: String
    let teamId: String
    let sessionId: String
    var order = 0
    var keptAt: Date
    var state = State.offline
    let text: String
    var files: [File] = []
    /// The body of a normal send, without its files.
    let request: JSONValue
    /// The fields that start a conversation, while this message would be its first.
    var creation: [String: JSONValue]?
    /// The conversation's agent reads files as a part; the built-in one as an instruction.
    let native: Bool
    var transfer: Transfer?

    var isFirst: Bool { creation != nil }

    /// The turn a message starts: the same on every try, and never the message's own id. The server stores the
    /// reply under the turn's id, and one id holds one message, so sharing it lost the reply.
    static func turnId(_ messageId: String) -> String { messageId + "-turn" }

    /// What goes to `POST /agent/chat`, the same on every try.
    func body(attachment: JSONValue?) -> JSONValue {
        var body = request.objectValue ?? [:]
        body.merge(creation ?? [:]) { _, new in new }
        body["sendOnce"] = .bool(true)
        body["streamId"] = .string(Self.turnId(id))
        if let attachment, var message = body["messages"]?[0]?.objectValue {
            message["parts"] = .array((message["parts"]?.arrayValue ?? []) + [attachment])
            body["messages"] = .array([.object(message)])
        }
        return .object(body)
    }
}

/// The kept messages of the account that is open, one folder each with the copies of its files.
@Observable
final class OfflineOutbox {
    enum Source { case data(Data), file(URL) }
    struct Full: Error {}

    static let limit = 20
    static let defaultRoot = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        .appending(path: "mexerica-outbox", directoryHint: .isDirectory)

    private(set) var items: [KeptSend] = []
    @ObservationIgnored private let root: URL
    @ObservationIgnored private var folder: URL?

    init(root: URL = OfflineOutbox.defaultRoot) { self.root = root }

    /// Shows only what `account` kept; nil shows nothing and leaves every copy where it is.
    func open(_ account: String?) {
        items = []
        folder = account.map { Self.folder($0, root) }
        guard let folder else { return }
        try? FileManager.default.removeItem(at: folder.appending(path: Self.unclaimed))
        let kept = (try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)) ?? []
        items = kept.compactMap { copy in
            let record = copy.appending(path: Self.record)
            guard FileManager.default.fileExists(atPath: record.path) else {
                // The app closed while its files were copied: the message was never kept.
                try? FileManager.default.removeItem(at: copy)
                return nil
            }
            return (try? Data(contentsOf: record)).flatMap { try? JSONDecoder().decode(KeptSend.self, from: $0) }
        }.sorted { $0.order < $1.order }
    }

    func waiting(in sessionId: String) -> [KeptSend] { items.filter { $0.sessionId == sessionId } }

    subscript(id: String) -> KeptSend? { items.first { $0.id == id } }

    func keep(_ send: KeptSend, files: [(name: String, source: Source)]) throws {
        guard let folder else { throw CocoaError(.fileNoSuchFile) }
        guard self[send.id] == nil else { return }
        guard waiting(in: send.sessionId).count < Self.limit else { throw Full() }
        var send = send
        send.order = (items.map(\.order).max() ?? 0) + 1
        let home = folder.appending(path: send.id, directoryHint: .isDirectory)
        do {
            try FileManager.default.createDirectory(at: home, withIntermediateDirectories: true, attributes: Self.protection)
            Self.excludeFromBackup(root)
            for (index, file) in files.enumerated() {
                let type = (file.name as NSString).pathExtension.filter { $0.isLetter || $0.isNumber }
                let copy = type.isEmpty ? "\(index)" : "\(index).\(type)"
                let url = home.appending(path: copy)
                switch file.source {
                case .data(let data): try data.write(to: url)
                case .file(let original): try FileManager.default.copyItem(at: original, to: url)
                }
                try Self.protect(url)
                send.files.append(.init(name: file.name, copy: copy))
            }
            try write(send, in: home)
        } catch {
            try? FileManager.default.removeItem(at: home)
            throw error
        }
        items.append(send)
    }

    func url(of file: KeptSend.File, in send: KeptSend) -> URL? {
        folder?.appending(path: send.id).appending(path: file.copy)
    }

    /// Nil when the message is no longer kept: its person cancelled it meanwhile.
    @discardableResult
    func update(_ id: String, _ change: (inout KeptSend) -> Void) -> KeptSend? {
        guard let folder, let index = items.firstIndex(where: { $0.id == id }) else { return nil }
        var send = items[index]
        change(&send)
        guard send != items[index] else { return send }
        items[index] = send
        try? write(send, in: folder.appending(path: id))
        return send
    }

    func remove(_ id: String) {
        guard let folder, self[id] != nil else { return }
        items.removeAll { $0.id == id }
        try? FileManager.default.removeItem(at: folder.appending(path: id))
    }

    /// Signing out takes the account's messages and copies with it.
    static func erase(_ account: String, root: URL = OfflineOutbox.defaultRoot) {
        try? FileManager.default.removeItem(at: folder(account, root))
    }

    /// How long the messages of an account nobody is signed in to wait for its next sign-in.
    static let unclaimedLifetime: TimeInterval = 30 * 24 * 60 * 60

    /// A refused session keeps its messages for the same account's next sign-in, which a deleted
    /// account never has: they go once nobody was signed in to it for `unclaimedLifetime`.
    static func eraseUnclaimed(signedIn: [String], now: Date = .now, root: URL = OfflineOutbox.defaultRoot) {
        let claimed = Set(signedIn.map { folder($0, root).lastPathComponent })
        for name in (try? FileManager.default.contentsOfDirectory(atPath: root.path)) ?? [] {
            let folder = root.appending(path: name, directoryHint: .isDirectory)
            let mark = folder.appending(path: unclaimed)
            if claimed.contains(name) {
                try? FileManager.default.removeItem(at: mark)
            } else if let since = (try? String(contentsOf: mark, encoding: .utf8)).flatMap(TimeInterval.init), since <= now.timeIntervalSince1970 {
                if now.timeIntervalSince1970 - since >= unclaimedLifetime { try? FileManager.default.removeItem(at: folder) }
            } else {
                try? Data("\(now.timeIntervalSince1970)".utf8).write(to: mark, options: .atomic)
            }
        }
    }

    private static let record = "message.json"
    /// Since when nobody is signed in to the folder's account; opening the account clears it.
    private static let unclaimed = "unclaimed"

    private static func folder(_ account: String, _ root: URL) -> URL {
        root.appending(path: account.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? account, directoryHint: .isDirectory)
    }

    private func write(_ send: KeptSend, in home: URL) throws {
        let url = home.appending(path: Self.record)
        try JSONEncoder().encode(send).write(to: url, options: .atomic)
        try Self.protect(url)
    }

    #if canImport(Darwin)
    private static let protection: [FileAttributeKey: Any] = [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication]
    private static func protect(_ url: URL) throws { try FileManager.default.setAttributes(protection, ofItemAtPath: url.path) }
    private static func excludeFromBackup(_ url: URL) {
        var url = url
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try? url.setResourceValues(values)
    }
    #else
    private static let protection: [FileAttributeKey: Any] = [:]
    private static func protect(_: URL) throws {}
    private static func excludeFromBackup(_: URL) {}
    #endif
}
