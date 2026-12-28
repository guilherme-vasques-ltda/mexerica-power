import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// The routes of one Bot's files (MEP-180) on the signed-in server. Redirects are never followed.
nonisolated struct BotStorageAPI: Sendable {
    struct Failed: Error, Equatable {
        let status: Int
        /// The server's own error code, e.g. `storage_unavailable` when the file is on a computer that is off.
        var code: String?
        /// The server's own words for it, already in the person's language.
        var message: String?

        /// The file is kept on the person's computer and that computer is off (MEP-180 S11): not a failure, a place.
        var deviceOff: Bool { status == 503 && code == "storage_unavailable" }

        static func from(_ status: Int, _ body: Data?) -> Failed {
            let error = BotStorageJSON.object(body)?["error"] as? [String: Any]
            return Failed(status: status, code: error?["code"] as? String, message: error?["message"] as? String)
        }
    }
    struct RefusedLink: Error {}

    let token: String
    let teamId: String?
    let bot: String
    let base: URL
    var clientHeader: String?
    var consentVersion: String?
    var session: URLSession = MexericaNoRedirect.session
    /// Set for the Drive of [teamId] in place of the Bot's files (MEP-1833).
    var drive: DriveScope?

    /// What the server announces; an old server (404), {} or any failure shows nothing.
    static func capabilities(token: String, base: URL, consentVersion: String? = nil,
                             session: URLSession = MexericaNoRedirect.session) async -> StorageCapabilities {
        guard let url = BotStoragePaths.url(base, BotStoragePaths.capabilities),
              let data = try? await send(session, request(url, method: "GET", token: token, clientHeader: nil, consentVersion: consentVersion))
        else { return .none }
        return StorageCapabilities.parse(data)
    }

    /// The person's quota, asked only of a server that announces it.
    static func quota(token: String, base: URL, capabilities: StorageCapabilities, consentVersion: String? = nil,
                      session: URLSession = MexericaNoRedirect.session) async -> StorageQuota? {
        guard capabilities.botStorage, capabilities.quota, let url = BotStoragePaths.url(base, BotStoragePaths.quota),
              let data = try? await send(session, request(url, method: "GET", token: token, clientHeader: nil, consentVersion: consentVersion))
        else { return nil }
        return StorageQuota.parse(data)
    }

    static func request(_ url: URL, method: String, token: String?, clientHeader: String?,
                        consentVersion: String?, body: [String: String] = [:]) -> URLRequest {
        var request = URLRequest(url: url)
        request.httpMethod = method
        request.timeoutInterval = 30
        request.cachePolicy = .reloadIgnoringLocalCacheData
        if let token { request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        if let clientHeader { request.setValue(clientHeader, forHTTPHeaderField: "x-atlas-client") }
        if let consentVersion { request.setValue(consentVersion, forHTTPHeaderField: "x-mexerica-ai-consent-version")
        request.setValue(consentVersion, forHTTPHeaderField: "x-nuphos-ai-consent-version") }
        if method == "POST" || method == "PATCH" {
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = (try? JSONSerialization.data(withJSONObject: body)) ?? Data("{}".utf8)
        }
        return request
    }

    /// The request with a JSON body, for any method.
    static func json(_ request: URLRequest, _ body: [String: Any]) -> URLRequest {
        var request = request
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = (try? JSONSerialization.data(withJSONObject: body)) ?? Data("{}".utf8)
        return request
    }

    static func send(_ session: URLSession, _ request: URLRequest) async throws -> Data {
        let (data, response) = try await MexericaNoRedirect.data(for: request, session: session)
        guard (200..<300).contains(response.statusCode) else { throw Failed.from(response.statusCode, data) }
        return data
    }

    func at(_ rest: String, _ extra: [(String, String?)] = []) throws -> (path: String, query: [URLQueryItem]) {
        if let drive { return try BotStoragePaths.drive(teamId: teamId, drive, rest, extra) }
        return try BotStoragePaths.at(bot: bot, teamId: teamId, rest, extra)
    }

    private func call(_ method: String, _ rest: String, _ extra: [(String, String?)] = []) async throws -> Data {
        let (path, query) = try at(rest, extra)
        guard let url = BotStoragePaths.url(base, path, query) else { throw URLError(.badURL) }
        return try await Self.send(session, Self.request(url, method: method, token: token, clientHeader: clientHeader, consentVersion: consentVersion))
    }

    func list(_ folder: String) async throws -> FileListing { FileListing.parse(try await call("GET", "files", [("folder", folder)])) }
    func trashList() async throws -> FileListing { FileListing.parse(try await call("GET", "files", [("trash", "true")])) }
    /// One file by its id, wherever it is now.
    func file(_ fileId: String) async throws -> StoredFile {
        let data = try await call("GET", try BotStoragePaths.file(fileId))
        guard let file = BotStorageJSON.object(data).flatMap(BotStorageJSON.file) else { throw URLError(.cannotParseResponse) }
        return file
    }
    func usage() async throws -> SpaceUsage { SpaceUsage.parse(try await call("GET", "usage")) }
    func deletions() async throws -> [DeletionRequest] { DeletionRequest.parseList(try await call("GET", "deletions")) }
    func trash(_ fileId: String) async throws { _ = try await call("POST", try BotStoragePaths.file(fileId) + "/trash") }
    func restore(_ fileId: String) async throws { _ = try await call("POST", try BotStoragePaths.file(fileId) + "/restore") }
    func delete(_ fileId: String) async throws { _ = try await call("DELETE", try BotStoragePaths.file(fileId)) }
    func confirmDeletion(_ id: String) async throws { _ = try await call("POST", try BotStoragePaths.deletion(id) + "/confirm") }
    func dismissDeletion(_ id: String) async throws { _ = try await call("POST", try BotStoragePaths.deletion(id) + "/dismiss") }

    /// Deletes the trash the person saw, one file at a time, never a file that arrived after; stops at the first refusal.
    func emptyTrash(_ snapshot: TrashSnapshot) async throws {
        for id in snapshot.fileIds { try await delete(id) }
    }

    /// The file's bytes, from the server's own short-lived ticket link only, without the sign-in.
    /// Written to a new file in [directory] named [name].
    func download(_ fileId: String, name: String, into directory: URL) async throws -> URL {
        let answer = try await call("GET", try BotStoragePaths.file(fileId) + "/download")
        guard let link = botDownloadURL(answer, server: base) else { throw RefusedLink() }
        var request = URLRequest(url: link)
        request.timeoutInterval = 600
        try Task.checkCancellation()
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        let target = directory.appendingPathComponent(botSavedName(name))
        try Task.checkCancellation()
        let refusal = directory.appendingPathComponent(UUID().uuidString + ".error")
        let response = try await MexericaNoRedirect.download(for: request, to: target, errorBody: refusal, session: session)
        guard (200..<300).contains(response.statusCode) else {
            let body = try? Data(contentsOf: refusal)
            try? FileManager.default.removeItem(at: refusal)
            throw Failed.from(response.statusCode, body)
        }
        return target
    }

}

/// One download for the share sheet, with its own temporary folder and its own cleanup: the folder goes when its sheet
/// closes, when the download fails, or when it is discarded before it ends (the screen left), even if the bytes land after.
@MainActor final class BotExport: Identifiable {
    let id = UUID()
    let folder: URL
    private(set) var file: URL?
    /// Why the download failed, when it did.
    private(set) var error: Error?
    private var task: Task<Void, Never>?
    private var discarded = false

    init(in temporary: URL = FileManager.default.temporaryDirectory) {
        folder = temporary.appendingPathComponent(id.uuidString, isDirectory: true)
    }

    /// Runs `fetch` into this export's folder; `done` says whether a file is ready to share, never after a discard.
    func start(_ fetch: @escaping @MainActor (URL) async throws -> URL, done: @escaping @MainActor (Bool) -> Void) {
        task = Task { [folder] in
            var landed: URL?
            do { landed = try await fetch(folder) } catch { self.error = error }
            if discarded || landed == nil {
                remove()
                if !discarded { done(false) }
                return
            }
            file = landed
            done(true)
        }
    }

    func discard() {
        discarded = true
        task?.cancel()
        remove()
    }

    private func remove() { try? FileManager.default.removeItem(at: folder) }
}
