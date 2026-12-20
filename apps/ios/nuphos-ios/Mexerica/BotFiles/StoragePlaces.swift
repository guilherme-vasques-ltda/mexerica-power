import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// The person's own bucket in a team, as a person reads it (MEP-180 S6). Only read here: its keys are set elsewhere.
nonisolated struct StorageConnection: Equatable, Sendable {
    enum State: String, Sendable { case ok, reconnect, retired }

    let label: String
    let bucket: String
    let state: State

    /// No bucket, or one this app cannot read, is the server's own place.
    static func parse(_ data: Data?) -> StorageConnection? {
        guard let root = BotStorageJSON.object(data), let raw = root["connection"] as? [String: Any],
              let service = raw["service"] as? String, let bucket = raw["bucket"] as? String,
              let state = (raw["state"] as? String).flatMap(State.init(rawValue:))
        else { return nil }
        let known = (root["services"] as? [Any] ?? []).compactMap { $0 as? [String: Any] }.first { $0["id"] as? String == service }
        return StorageConnection(label: known?["label"] as? String ?? service, bucket: bucket, state: state)
    }
}

/// Moving the person's files in a team to where new files go now.
nonisolated struct StorageMove: Equatable, Identifiable, Sendable {
    enum State: String, Sendable { case copying, copied, cancelled, cleaning, done }

    struct Failure: Equatable, Sendable {
        let fileId: String
        let name: String?
        let retrying: Bool
    }

    let id: String
    let state: State
    /// It stopped on its own: where new files go changed under it.
    let stoppedByChange: Bool
    /// The bucket it moves files to; nil for the server's own place.
    let toBucket: String?
    let total: Int64
    let copied: Int64
    let oldCopies: Int64
    let failures: [Failure]

    /// Copied files whose old copies still wait for the person's yes.
    var kept: Int64 { state == .copied || state == .cancelled ? oldCopies : 0 }
    var running: Bool { state == .copying || state == .cleaning }
    /// A new move can start: none ran, the last one finished, or it stopped with nothing kept.
    static func canStart(_ latest: StorageMove?) -> Bool {
        guard let latest else { return true }
        return latest.state == .done || (latest.state == .cancelled && latest.kept == 0)
    }

    static func parse(_ raw: Any?) -> StorageMove? {
        guard let o = raw as? [String: Any], let id = o["id"] as? String,
              let state = (o["state"] as? String).flatMap(State.init(rawValue:)), o["createdAt"] is String
        else { return nil }
        let counts = o["files"] as? [String: Any] ?? [:]
        let files = { (key: String) in BotStorageJSON.usage(counts[key]).files }
        let to = o["to"] as? [String: Any] ?? [:]
        return StorageMove(
            id: id, state: state, stoppedByChange: o["reason"] as? String == "destination_changed",
            toBucket: to["provider"] as? String == "s3" ? to["bucket"] as? String : nil,
            total: counts.keys.reduce(0) { $0 + files($1) }, copied: files("moved") + files("removed"),
            oldCopies: BotStorageJSON.count(o["oldCopies"]) ?? 0,
            failures: (o["failures"] as? [Any] ?? []).compactMap { item in
                guard let f = item as? [String: Any], let fileId = f["fileId"] as? String else { return nil }
                return Failure(fileId: fileId, name: f["name"] as? String, retrying: BotStorageJSON.isTrue(f["retrying"]))
            })
    }

    /// The person's moves in the team, newest first; what this app cannot read is left out.
    static func parseList(_ data: Data?) -> [StorageMove] {
        (BotStorageJSON.object(data)?["moves"] as? [Any] ?? []).compactMap(parse)
    }

    static func parseAnswer(_ data: Data?) -> StorageMove? { parse(BotStorageJSON.object(data)?["move"]) }
}

/// A copy a Bot saved into its own space (S10), and how many items did not fit in it.
nonisolated struct SavedCopy: Equatable, Sendable {
    let file: StoredFile
    let left: Int64

    /// `left` is a count, or the counts of each kind of item left out, added up.
    static func parse(_ data: Data?) -> SavedCopy? {
        guard let root = BotStorageJSON.object(data), let raw = root["file"], let file = BotStorageJSON.file(raw) else { return nil }
        let left = BotStorageJSON.count(root["left"])
            ?? (root["left"] as? [String: Any] ?? [:]).values.reduce(0) { $0 + (BotStorageJSON.count($1) ?? 0) }
        return SavedCopy(file: file, left: left)
    }
}

/// Where the person's files are in a team, and the copies a Bot saves of itself. Asked only of a server that announces them.
nonisolated extension BotStorageAPI {
    struct NoTeam: Error {}

    static func teamPath(_ teamId: String?, _ rest: String) throws -> String {
        guard let teamId else { throw NoTeam() }
        return "agent/teams/\(try BotStoragePaths.safeId(teamId))/mexerica-storage/\(rest)"
    }

    func teamCall(_ method: String, _ rest: String, json: [String: Any]? = nil) async throws -> Data {
        guard let url = BotStoragePaths.url(base, try Self.teamPath(teamId, rest)) else { throw URLError(.badURL) }
        let request = Self.request(url, method: method, token: token, clientHeader: clientHeader, consentVersion: consentVersion)
        return try await Self.send(session, json.map { Self.json(request, $0) } ?? request)
    }

    private func botCall(_ rest: String, body: [String: String] = [:]) async throws -> Data {
        let (path, query) = try BotStoragePaths.at(bot: bot, teamId: teamId, rest)
        guard let url = BotStoragePaths.url(base, path, query) else { throw URLError(.badURL) }
        return try await Self.send(session, Self.request(url, method: "POST", token: token, clientHeader: clientHeader,
                                                         consentVersion: consentVersion, body: body))
    }

    private func move(_ id: String, _ action: String) async throws -> StorageMove? {
        StorageMove.parseAnswer(try await teamCall("POST", "moves/\(try BotStoragePaths.safeId(id))/\(action)"))
    }

    func connection() async throws -> StorageConnection? { StorageConnection.parse(try await teamCall("GET", "connection")) }
    func moves() async throws -> [StorageMove] { StorageMove.parseList(try await teamCall("GET", "moves")) }
    func startMove() async throws -> StorageMove? { StorageMove.parseAnswer(try await teamCall("POST", "moves")) }
    func confirmMove(_ id: String) async throws -> StorageMove? { try await move(id, "confirm") }
    func cancelMove(_ id: String) async throws -> StorageMove? { try await move(id, "cancel") }
    func backup() async throws -> SavedCopy? { SavedCopy.parse(try await botCall("backup")) }

    /// All the Bot's conversations, or only `conversationId`.
    func exportConversations(_ conversationId: String? = nil) async throws -> SavedCopy? {
        SavedCopy.parse(try await botCall("conversations/export", body: conversationId.map { ["conversationId": $0] } ?? [:]))
    }
}
