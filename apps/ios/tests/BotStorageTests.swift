import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

// A Bot's files (MEP-180): what the app reads of the server, and what it refuses.

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

private func data(_ json: String) -> Data { Data(json.utf8) }

/// Answers every request from a table by path ending, records the requests; 404 for the rest.
nonisolated final class StubServer: URLProtocol, @unchecked Sendable {
    nonisolated(unsafe) static var answers: [String: (Int, String, [String: String])] = [:]
    nonisolated(unsafe) static var seen: [URLRequest] = []
    /// Seconds to wait before answering a path ending; a request stopped meanwhile is never answered and is kept in `stopped`.
    nonisolated(unsafe) static var delays: [String: Double] = [:]
    nonisolated(unsafe) static var stopped: [String] = []
    private let lock = NSLock()
    private var finished = false

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func stopLoading() {
        lock.lock()
        let early = !finished
        finished = true
        lock.unlock()
        if early { Self.stopped.append(request.url?.path ?? "") }
    }

    override func startLoading() {
        Self.seen.append(request)
        let path = request.url?.path ?? ""
        let delay = Self.delays.first { path.hasSuffix($0.key) }?.value ?? 0
        if delay > 0 {
            DispatchQueue.global().asyncAfter(deadline: .now() + delay) { [self] in answer(path) }
        } else {
            answer(path)
        }
    }

    private func answer(_ path: String) {
        lock.lock()
        let stop = finished
        finished = true
        lock.unlock()
        if stop { return }
        let (status, body, headers) = Self.answers.first { path.hasSuffix($0.key) }?.value ?? (404, "", [:])
        let response = HTTPURLResponse(url: request.url!, statusCode: status, httpVersion: "HTTP/1.1", headerFields: headers)!
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: Data(body.utf8))
        client?.urlProtocolDidFinishLoading(self)
    }
}

private func stubSession() -> URLSession {
    let configuration = URLSessionConfiguration.ephemeral
    configuration.protocolClasses = [StubServer.self]
    return URLSession(configuration: configuration, delegate: MexericaNoRedirect.Refuser(), delegateQueue: nil)
}

@main
enum BotStorageTests {
    static func main() async {
        // An old server: no capabilities, or anything but exactly true, hides the screen.
        for old in [nil, data(""), data("{}"), data("[]"), data("nope"), data(#"{"botStorage":"true"}"#), data(#"{"botStorage":1}"#),
                    data(#"{"botStorageQuota":true}"#)] {
            check(StorageCapabilities.parse(old) == .none, "an old server's answer hides the files: \(String(describing: old.map { String(decoding: $0, as: UTF8.self) }))")
        }
        let session = stubSession()
        let base = URL(string: "https://files.example.test")!
        StubServer.answers = [:]
        let off = await BotStorageAPI.capabilities(token: "tok", base: base, session: session)
        check(off == .none, "a server answering 404 shows nothing")
        let noQuota = await BotStorageAPI.quota(token: "tok", base: base, capabilities: off, session: session)
        check(noQuota == nil, "no quota on an old server")

        // A new server: the screen and, only when announced, the quota.
        StubServer.answers = [
            "/agent/mexerica-storage/capabilities": (200, #"{"botStorage":true,"botStorageQuota":true,"botStorageS3":true,"later":1}"#, [:]),
            "/agent/mexerica-storage/usage": (200, #"{"bytes":900,"limitBytes":1000,"freeBytes":100}"#, [:]),
        ]
        StubServer.seen = []
        let on = await BotStorageAPI.capabilities(token: "tok", base: base, consentVersion: "v1", session: session)
        check(on == StorageCapabilities(botStorage: true, shared: false, quota: true, s3: true), "a new server shows the files")
        check(StubServer.seen.first?.value(forHTTPHeaderField: "x-nuphos-ai-consent-version") == "v1", "the capabilities call carries the consent version")
        let quota = await BotStorageAPI.quota(token: "tok", base: base, capabilities: on, session: session)
        check(quota == StorageQuota(bytes: 900, limitBytes: 1000, freeBytes: 100), "the quota of a server that announces it")
        StubServer.seen = []
        let unasked = await BotStorageAPI.quota(token: "tok", base: base,
                                                capabilities: StorageCapabilities(botStorage: true, shared: false, quota: false), session: session)
        check(unasked == nil && StubServer.seen.isEmpty, "the quota is never asked of a server that does not announce it")

        // Nothing managed without the capability: the screen has no such option in any language.
        let managed = StorageCapabilities.parse(data(#"{"botStorage":true,"botStorageManaged":true}"#))
        check(managed.botStorage, "an unknown key does not hide the files")
        let sources = CommandLine.arguments.dropFirst().filter { $0.hasSuffix(".swift") }
        for path in sources {
            let text = (try? String(contentsOfFile: path, encoding: .utf8)) ?? ""
            check(!text.isEmpty && text.range(of: "managed", options: .caseInsensitive) == nil, "\(path) offers no managed space")
        }
        check(sources.count == 7, "the screen's seven files are checked")

        // A bucket of the person's own: every confirmation and card that deletes for good says what stays with its owner.
        let note = "If these files are in a bucket of your own, older versions and copies left there stay with whoever owns that bucket."
        let count = { (n: Int) in "\(n) files" }, size = { (n: Int64) in "\(n) B" }
        let asked = DeletionRequest(id: "d1", fileIds: ["f1", "f2"], bytes: 3, reason: "", confirmed: false)
        let one = BotFilesAsk.file(StoredFile(id: "f1", folder: "gerados", name: "a.txt", size: 5, ready: true,
                                              createdAt: "2026-12-01", purgeAfter: nil)).words(count: count, size: size)
        check(one.message == "This cannot be undone. The file is deleted for good and cannot be recovered.\n\n" + note, "deleting one file for good shows the bucket note")
        let request = BotFilesAsk.deletion(asked).words(count: count, size: size)
        check(request.message == "This cannot be undone. 2 files (3 B) will be deleted for good and cannot be recovered.\n\n" + note,
              "confirming the Bot's deletion shows the bucket note")
        let trash = BotFilesAsk.trash(TrashSnapshot(fileIds: ["f1"], bytes: 5)).words(count: count, size: size)
        check(trash.message == "This cannot be undone. 1 files (5 B) will be deleted for good and cannot be recovered.\n\n" + note,
              "emptying the trash shows the bucket note")
        let card = BotFilesAsk.deletionCard(asked, count: count, size: size)
        check(card.lost == "What will be lost: 2 files, 3 B. This cannot be undone." && card.note == note, "the Bot's deletion card shows the bucket note")
        let catalog = (try? JSONSerialization.jsonObject(with: Data(contentsOf: URL(fileURLWithPath: "Shared/Localizable.xcstrings")))) as? [String: Any]
        let noted = ((catalog?["strings"] as? [String: Any])?[note] as? [String: Any])?["localizations"] as? [String: [String: [String: String]]]
        check(Set(noted?.keys.map { $0 } ?? []) == ["bn", "de", "es", "es-AR", "fr", "gn", "hi", "id", "it", "ja", "ko", "pl", "pt-BR", "pt-PT", "ru", "th", "uk", "ur", "zh-Hans", "zh-Hant"], "the bucket note in every language")
        check(noted?["pt-BR"]?["stringUnit"]?["value"] == "Se os arquivos estão num espaço de armazenamento próprio, as versões antigas e as cópias que ficarem lá continuam com quem é dono desse espaço.",
              "the bucket note in Portuguese")

        // Listings, usage, requests.
        let file = #"{"id":"f1","folder":"gerados","name":"a.pdf","size":2048,"state":"ready","origin":"bot","createdAt":"2026-12-01T10:00:00.000Z","updatedAt":"2026-12-01T10:00:00.000Z"}"#
        let listing = FileListing.parse(data(#"{"files":["# + file + #",{"id":3}],"folders":["rel",4],"canWrite":true}"#))
        check(listing.files.map(\.id) == ["f1"] && listing.folders == ["rel"] && listing.canWrite, "reads a listing")
        check(!FileListing.parse(data(#"{"files":[],"canWrite":"yes"}"#)).canWrite, "canWrite only when true")
        let usage = SpaceUsage.parse(data(#"{"bytes":700,"folders":{"gerados":{"bytes":500,"files":2},"recebidos":{"bytes":100,"files":1}},"trash":{"bytes":100,"files":1}}"#))
        check(usage.biggest().map(\.folder) == ["gerados", "recebidos", nil], "biggest first")
        let requests = DeletionRequest.parseList(data(#"{"deletions":[{"id":"r1","fileIds":["f1","x"],"bytes":10,"reason":"old","createdAt":"a","expiresAt":"b","confirmed":true},{"id":"bad"}]}"#))
        check(requests.count == 1 && requests[0].confirmed, "reads a confirmed request")
        let (found, unknown) = requests[0].files(in: listing.files)
        check(found.map(\.id) == ["f1"] && unknown == 1, "only the person's own files are named")

        // A zero limit is real, a null one is none.
        check(StorageQuota.parse(data(#"{"bytes":0,"limitBytes":0,"freeBytes":0}"#))?.meter().map { $0.percent == 100 && $0.level == .full } == true, "zero limit is full")
        check(StorageQuota.parse(data(#"{"bytes":5,"limitBytes":null}"#)).map { $0.meter() == nil } == true, "null limit has no meter")
        check(StorageQuota.parse(data(#"{"bytes":900,"limitBytes":1000}"#))?.meter().map { $0.percent == 90 && $0.level == .near } == true, "near from 90%")
        check(StorageQuota.parse(data(#"{"bytes":500,"limitBytes":1000,"freeBytes":500}"#))?.meter().map { $0.level == .ok } == true, "ok below")
        check(StorageQuota.parse(data(#"{"bytes":1200,"limitBytes":1000}"#))?.meter().map { $0.level == .full } == true, "over is full")
        check(StorageQuota.parse(data("{}")) == nil, "no bytes, no quota")

        // Only the server's own ticket link.
        let ok = "https://files.example.test/mexerica-storage/objects/eyJm.abc-_9"
        check(botDownloadURL(data(#"{"url":"\#(ok)"}"#), server: base)?.absoluteString == ok, "the server's ticket link")
        check(botDownloadURL(data(#"{"url":"https://files.example.test/api/mexerica-storage/objects/t1"}"#),
                             server: URL(string: "https://files.example.test/api")!) != nil, "under the API's path")
        for bad in ["https://bucket.example.test/mexerica-storage/objects/t1", "http://files.example.test/mexerica-storage/objects/t1",
                    "https://files.example.test:8443/mexerica-storage/objects/t1", "https://user:pw@files.example.test/mexerica-storage/objects/t1",
                    "https://files.example.test/mexerica-storage/objects/t1?x=1", "https://files.example.test/mexerica-storage/objects/t1?",
                    "https://files.example.test/mexerica-storage/objects/t1#f", "https://files.example.test/mexerica-storage/objects/a/b",
                    "https://files.example.test/mexerica-storage/objects/..", "https://files.example.test/mexerica-storage/objects/",
                    "https://files.example.test/agent/mexerica-storage/objects/t1", "https://files.example.test/mexerica-storage/objects/t%2F1",
                    "javascript:alert(1)"] {
            check(botDownloadURL(data(#"{"url":"\#(bad)"}"#), server: base) == nil, "refuses \(bad)")
        }
        check(botDownloadURL(data(#"{"url":"https://files.example.test/other/mexerica-storage/objects/t1"}"#),
                             server: URL(string: "https://files.example.test/api")!) == nil, "outside the API's path")
        check(botDownloadURL(data("{}"), server: base) == nil && botDownloadURL(nil, server: base) == nil, "no link")

        // The download takes the ticket without the sign-in and never follows a redirect.
        StubServer.answers = [
            "/files/ok/download": (200, #"{"url":"https://files.example.test/mexerica-storage/objects/t1"}"#, [:]),
            "/files/hop/download": (200, #"{"url":"https://files.example.test/mexerica-storage/objects/t2"}"#, [:]),
            "/files/far/download": (200, #"{"url":"https://elsewhere.example.test/x"}"#, [:]),
            "/mexerica-storage/objects/t1": (200, "bytes", [:]),
            "/mexerica-storage/objects/t2": (302, "", ["Location": "https://elsewhere.example.test/stolen"]),
            "/files/big/download": (200, #"{"url":"https://files.example.test/mexerica-storage/objects/t3"}"#, [:]),
            "/mexerica-storage/objects/t3": (200, String(repeating: "x", count: 3_000_000), [:]),
            "/files/gone/download": (200, #"{"url":"https://files.example.test/mexerica-storage/objects/t4"}"#, [:]),
            "/mexerica-storage/objects/t4": (500, "nope", [:]),
            "/files/home/download": (200, #"{"url":"https://files.example.test/mexerica-storage/objects/t7"}"#, [:]),
            "/mexerica-storage/objects/t7": (503, #"{"error":{"code":"storage_unavailable","message":"off"}}"#, [:]),
        ]
        let api = BotStorageAPI(token: "tok", teamId: "team", bot: "bot1", base: base, clientHeader: "test", consentVersion: "v1",
                                session: session)
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        StubServer.seen = []
        let saved = try? await api.download("ok", name: "../a.txt", into: folder)
        check(saved.flatMap { try? String(contentsOf: $0, encoding: .utf8) } == "bytes", "the bytes are saved")
        check(saved?.lastPathComponent == "_a.txt", "a safe name")
        check(StubServer.seen.first?.value(forHTTPHeaderField: "Authorization") == "Bearer tok", "the server call is signed in")
        check(StubServer.seen.last?.value(forHTTPHeaderField: "Authorization") == nil, "the ticket goes without the sign-in")
        check(StubServer.seen.first?.value(forHTTPHeaderField: "x-nuphos-ai-consent-version") == "v1", "the server call carries the consent version")
        check(StubServer.seen.first?.url?.query == "teamId=team", "the team goes with the call")
        StubServer.seen = []
        let hopped = try? await api.download("hop", name: "b", into: folder)
        check(hopped == nil && !StubServer.seen.contains { $0.url?.host == "elsewhere.example.test" }, "a redirect is never followed")
        StubServer.seen = []
        let far = try? await api.download("far", name: "c", into: folder)
        check(far == nil && StubServer.seen.count == 1, "a link elsewhere is never fetched")
        check(!FileManager.default.fileExists(atPath: folder.appendingPathComponent("b").path), "a refused redirect leaves no file")
        let big = try? await api.download("big", name: "big.bin", into: folder)
        let bigSize = big.flatMap { try? FileManager.default.attributesOfItem(atPath: $0.path)[.size] as? Int }
        check(bigSize == 3_000_000, "a large file is streamed to disk whole")
        StubServer.seen = []
        let gone = try? await api.download("gone", name: "gone.bin", into: folder)
        check(gone == nil && !FileManager.default.fileExists(atPath: folder.appendingPathComponent("gone.bin").path), "a failed ticket leaves no file")
        check(StubServer.seen.last?.value(forHTTPHeaderField: "Authorization") == nil, "the streamed ticket goes without the sign-in")
        // A file on the person's computer while it is off (S11): told apart from a failure, and no file is left.
        do {
            _ = try await api.download("home", name: "home.bin", into: folder)
            check(false, "a computer that is off gives no file")
        } catch {
            check((error as? BotStorageAPI.Failed)?.deviceOff == true, "a computer that is off is told apart")
        }
        check(!FileManager.default.fileExists(atPath: folder.appendingPathComponent("home.bin").path), "a computer that is off leaves no file")
        check(((try? FileManager.default.contentsOfDirectory(atPath: folder.path)) ?? []).allSatisfy { !$0.hasSuffix(".error") },
              "the refused answer's body is not left behind")

        try? FileManager.default.removeItem(at: folder)

        // Leaving while the ticket is asked: no folder is made and the bytes are never asked for.
        StubServer.answers["/files/wait/download"] = (200, #"{"url":"https://files.example.test/mexerica-storage/objects/t5"}"#, [:])
        StubServer.answers["/files/slow/download"] = (200, #"{"url":"https://files.example.test/mexerica-storage/objects/t6"}"#, [:])
        StubServer.answers["/mexerica-storage/objects/t5"] = (200, "bytes", [:])
        StubServer.answers["/mexerica-storage/objects/t6"] = (200, "bytes", [:])
        StubServer.delays = ["/files/wait/download": 0.4, "/mexerica-storage/objects/t6": 0.6]
        StubServer.seen = []
        let waiting = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        let ticket = Task { try await api.download("wait", name: "w.bin", into: waiting) }
        try? await Task.sleep(nanoseconds: 100_000_000)
        ticket.cancel()
        let ticketResult = await ticket.result
        try? await Task.sleep(nanoseconds: 500_000_000)
        check((try? ticketResult.get()) == nil, "leaving while the ticket is asked ends the download")
        check(!FileManager.default.fileExists(atPath: waiting.path), "leaving while the ticket is asked makes no folder")
        check(!StubServer.seen.contains { $0.url?.path.hasSuffix("/objects/t5") == true }, "leaving while the ticket is asked never asks for the bytes")

        // Leaving while the bytes come cancels the network task, and nothing lands.
        StubServer.seen = []
        StubServer.stopped = []
        let slowFolder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        let slow = Task { try await api.download("slow", name: "s.bin", into: slowFolder) }
        try? await Task.sleep(nanoseconds: 300_000_000)
        check(StubServer.seen.contains { $0.url?.path.hasSuffix("/objects/t6") == true }, "the slow download started")
        slow.cancel()
        let slowResult = await slow.result
        try? await Task.sleep(nanoseconds: 700_000_000)
        check((try? slowResult.get()) == nil, "leaving while the bytes come ends the download")
        check(StubServer.stopped.contains { $0.hasSuffix("/objects/t6") }, "leaving while the bytes come cancels the network task")
        check(!FileManager.default.fileExists(atPath: slowFolder.appendingPathComponent("s.bin").path), "leaving while the bytes come lands nothing")
        try? FileManager.default.removeItem(at: slowFolder)
        StubServer.delays = [:]

        // A download whose task is already cancelled never starts its network task.
        StubServer.seen = []
        let early = folder.appendingPathComponent("early.bin")
        let born = Task {
            withUnsafeCurrentTask { $0?.cancel() }
            return try await MexericaNoRedirect.download(for: URLRequest(url: URL(string: "https://files.example.test/mexerica-storage/objects/t1")!),
                                                         to: early, session: session)
        }
        let bornResult = await born.result
        try? await Task.sleep(nanoseconds: 300_000_000)
        check((try? bornResult.get()) == nil && StubServer.seen.isEmpty && !FileManager.default.fileExists(atPath: early.path),
              "a download already cancelled never starts")

        // Each export has its own folder and its own cleanup: two at once never share one.
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        func landing(after delay: UInt64) -> @MainActor (URL) async throws -> URL {
            { folder in
                try? await Task.sleep(nanoseconds: delay)
                try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
                let target = folder.appendingPathComponent("a.bin")
                try Data("bytes".utf8).write(to: target)
                return target
            }
        }
        func settle() async { try? await Task.sleep(nanoseconds: 500_000_000) }
        final class Answers { var all: [String] = [] }
        let answers = Answers()
        let first = BotExport(in: root), second = BotExport(in: root)
        first.start(landing(after: 100_000_000)) { answers.all.append("first \($0)") }
        second.start(landing(after: 150_000_000)) { answers.all.append("second \($0)") }
        await settle()
        check(first.folder != second.folder && Set(answers.all) == ["first true", "second true"], "two exports at once each get their own file")
        first.discard()
        check(!FileManager.default.fileExists(atPath: first.folder.path) && second.file.map { FileManager.default.fileExists(atPath: $0.path) } == true,
              "closing one sheet removes only its own export")
        second.discard()
        check(!FileManager.default.fileExists(atPath: second.folder.path), "closing the other removes its own")

        // Leaving before the download ends cancels it and leaves nothing, even when the bytes land after the cancel.
        answers.all = []
        let left = BotExport(in: root)
        left.start(landing(after: 200_000_000)) { answers.all.append("left \($0)") }
        left.discard()
        await settle()
        check(!FileManager.default.fileExists(atPath: left.folder.path) && answers.all.isEmpty, "leaving before the end leaves nothing behind")
        let refused = BotExport(in: root)
        refused.start({ folder in
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            throw URLError(.badServerResponse)
        }) { answers.all.append("refused \($0)") }
        await settle()
        check(!FileManager.default.fileExists(atPath: refused.folder.path) && answers.all == ["refused false"], "a failed download leaves nothing")
        check(((try? FileManager.default.contentsOfDirectory(atPath: root.path)) ?? []).isEmpty, "nothing is left in the temporary folder")
        try? FileManager.default.removeItem(at: root)

        // Emptying the trash deletes only what the person saw, never a file that arrived after.
        let shown = #"{"id":"f1","folder":"gerados","name":"a.pdf","size":2048,"state":"ready","origin":"bot","createdAt":"2026-12-01T10:00:00.000Z","updatedAt":"2026-12-01T10:00:00.000Z"}"#
        let late = shown.replacingOccurrences(of: #""f1""#, with: #""f2""#)
        let snapshot = FileListing.parse(data(#"{"files":["# + shown + #"],"folders":[],"canWrite":true}"#)).trashSnapshot
        check(snapshot == TrashSnapshot(fileIds: ["f1"], bytes: 2048), "the trash is frozen when the person is asked")
        StubServer.answers = [
            "/files": (200, #"{"files":["# + shown + "," + late + #"],"folders":[],"canWrite":true}"#, [:]),
            "/files/f1": (200, "{}", [:]),
            "/files/f2": (200, "{}", [:]),
        ]
        StubServer.seen = []
        let emptied: Void? = try? await api.emptyTrash(snapshot)
        check(emptied != nil, "the frozen trash is emptied")
        check(StubServer.seen.map(\.httpMethod) == ["DELETE"] && StubServer.seen.first?.url?.path.hasSuffix("/files/f1") == true,
              "only the file the person saw is deleted")
        check(!StubServer.seen.contains { $0.url?.path.hasSuffix("/files/f2") == true }, "a file that arrived after is never deleted")

        // Ids and names.
        check((try? BotStoragePaths.at(bot: "b-1", teamId: "t1", "files", [("folder", "gerados/rel")]))?.path == "agent/bots/b-1/mexerica-storage/files", "the path")
        for bad in ["../x", "a/b", "", "a?b", "é"] { check((try? BotStoragePaths.safeId(bad)) == nil, "refuses id \(bad)") }
        check(BotStoragePaths.url(URL(string: "https://h.test/api/")!, "agent/x", [URLQueryItem(name: "teamId", value: "a b")])?.absoluteString
              == "https://h.test/api/agent/x?teamId=a%20b", "keeps the API's path")
        check(botSavedName("a/b.txt") == "a_b.txt" && botSavedName("...") == "file", "saved names")
        print("BotStorageTests passed")
    }
}
