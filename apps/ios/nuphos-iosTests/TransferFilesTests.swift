// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import Foundation
import Testing
@testable import nuphos_ios

/// A file opened once opens again from disk: no re-signed link, no download,
/// so the viewer shows no spinner. Links change on every read, as the store's do.
enum TransferFilesTests {
    @Test(.timeLimit(.minutes(1))) static func run() async {
        await reopensFromDiskWithoutTheNetwork()
        await fetchesOnlyWhatIsMissing()
        await opensACopyOffline()
        await neverDownloadsFromTheOrigin()
        await readsAgainOnlyWhatMayPass()
        keepsTheCopiesBounded()
        dropsOnlyTheAccountsLooseCopies()
        print("Transfer file cache passed")
    }

    private static func dropsOnlyTheAccountsLooseCopies() {
        let folder = root()
        let files = FileManager.default
        try? files.createDirectory(at: folder.appending(path: "remote-media"), withIntermediateDirectories: true)
        for name in ["\(UUID().uuidString).pdf", "remote-media/clip.mp4", "dictation-take.m4a", "place-start.json"] {
            try? Data("x".utf8).write(to: folder.appending(path: name))
        }
        TransferFiles.clearLoose(in: folder)
        #expect((try? files.contentsOfDirectory(atPath: folder.path)) == ["place-start.json"])
        try? files.removeItem(at: folder)
    }

    /// Counts every request and answers it with the file's id.
    final class Store: URLProtocol {
        nonisolated(unsafe) static var requests: [String] = []
        override class func canInit(with request: URLRequest) -> Bool { true }
        override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
        override func startLoading() {
            Store.requests.append(request.url!.path)
            let response = HTTPURLResponse(url: request.url!, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: nil)!
            client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
            client?.urlProtocol(self, didLoad: Data(request.url!.path.utf8))
            client?.urlProtocolDidFinishLoading(self)
        }
        override func stopLoading() {}
    }

    private final class Links: @unchecked Sendable {
        var reads = 0
        var failing = false
        let files: [TransferDownloadGroup.File]
        init(_ files: [TransferDownloadGroup.File]) { self.files = files }
        /// Signs every file anew, as the store does on each read.
        func read() throws -> [TransferDownloadGroup.File] {
            reads += 1
            if failing { throw URLError(.notConnectedToInternet) }
            return files.map { .init(id: $0.id, fileName: $0.fileName, contentType: nil, status: "ready",
                                     downloadUrl: "https://store.invalid/\($0.id)?signature=\(reads)") }
        }
    }

    private static let session: URLSession = {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [Store.self]
        return URLSession(configuration: configuration)
    }()

    private static func file(_ id: String, _ name: String) -> TransferDownloadGroup.File {
        .init(id: id, fileName: name, contentType: nil, status: "ready", downloadUrl: nil)
    }

    private static func root() -> URL {
        FileManager.default.temporaryDirectory.appending(path: "transfer-files-\(UUID().uuidString)")
    }

    private static func open(_ wanted: [TransferDownloadGroup.File], _ tapped: TransferDownloadGroup.File,
                             _ links: Links, _ root: URL) async -> [String: URL] {
        do {
            return try await TransferFiles.localCopies(of: wanted, tapped: tapped, links: { try links.read() }, root: root, session: session)
        } catch {
            Issue.record("open failed: \(error)")
            return [:]
        }
    }

    private static func reopensFromDiskWithoutTheNetwork() async {
        let root = root()
        let a = file("img-a", "a.png"), b = file("img-b", "b.png"), pdf = file("doc", "report.pdf")
        let links = Links([a, b, pdf])
        Store.requests = []

        let first = await open([a, b], a, links, root)
        #expect(links.reads == 1 && Store.requests.count == 2, "the first open fetches the group's images")
        let again = await open([a, b], a, links, root)
        #expect(links.reads == 1 && Store.requests.count == 2, "a second image open makes no request")
        #expect(again == first && (try? String(contentsOf: again["img-a"]!, encoding: .utf8)) == "/img-a")

        _ = await open([pdf], pdf, links, root)
        #expect(links.reads == 2 && Store.requests.count == 3, "the first PDF open fetches it")
        _ = await open([pdf], pdf, links, root)
        #expect(links.reads == 2 && Store.requests.count == 3, "a second PDF open makes no request")

        TransferFiles.clear(root)
        _ = await open([pdf], pdf, links, root)
        #expect(links.reads == 3 && Store.requests.count == 4, "after sign-out clears the copies, a file is fetched again")
    }

    private static func fetchesOnlyWhatIsMissing() async {
        let root = root()
        let a = file("img-a", "a.png"), b = file("img-b", "b.png")
        let links = Links([a, b])
        _ = await open([a], a, links, root)
        Store.requests = []
        let locals = await open([a, b], a, links, root)
        #expect(Store.requests == ["/img-b"] && locals.count == 2, "only the missing image is fetched")
    }

    private static func opensACopyOffline() async {
        let root = root()
        let a = file("img-a", "a.png"), b = file("img-b", "b.png")
        let links = Links([a, b])
        _ = await open([a], a, links, root)
        links.failing = true
        let locals = await open([a, b], a, links, root)
        #expect(locals.keys.sorted() == ["img-a"], "a copy on disk opens without fresh links")
        do {
            _ = try await TransferFiles.localCopies(of: [b], tapped: b, links: { try links.read() }, root: root, session: session)
            Issue.record("an uncached file cannot open offline")
        } catch let error as URLError {
            #expect(error.code == .notConnectedToInternet, "an uncached file offline reports the network error, got \(error.code)")
        } catch { Issue.record("unexpected \(error)") }
    }

    /// A lost connection is read again, a bounded number of times; the server's own no is not,
    /// and a card that left the screen reports no failure.
    private static func readsAgainOnlyWhatMayPass() async {
        func no(_ status: Int) -> Error { AgentChatAPI.Conflict.other(code: nil, message: "", status: status) }
        let offline = URLError(.networkConnectionLost)
        func read(_ answers: [Error?]) async -> (value: String?, reads: Int, failures: Int) {
            var reads = 0, failures = 0
            let value = await TransferFiles.retrying(after: [.zero, .zero], failed: { _ in failures += 1 }) { () async throws -> String in
                reads += 1
                if let error = answers[min(reads, answers.count) - 1] { throw error }
                return "files"
            }
            return (value, reads, failures)
        }
        #expect(await read([offline, nil]) == ("files", 2, 1), "a read after a lost connection shows the files")
        #expect(await read([offline]) == (nil, 3, 3), "a read that keeps failing stops")
        #expect(await read([no(502), nil]) == ("files", 2, 1), "a server that is restarting may answer next time")
        for status in [403, 404, 410] {
            #expect(TransferFiles.isGone(no(status)))
            #expect(await read([no(status)]) == (nil, 1, 1), "\(status) was asked again")
        }
        #expect(!TransferFiles.isGone(offline) && !TransferFiles.isGone(no(500)))

        var failures = 0
        let left = Task {
            await TransferFiles.retrying(failed: { _ in failures += 1 }) { try await Task.sleep(for: .seconds(30)) }
        }
        left.cancel()
        #expect(await left.value == nil && failures == 0, "leaving the screen showed as a failure")

        var reads = 0
        let waiting = Task {
            await TransferFiles.retrying(failed: { _ in withUnsafeCurrentTask { $0?.cancel() } }) { () async throws -> String in
                reads += 1
                throw offline
            }
        }
        #expect(await waiting.value == nil && reads == 1, "a card that left before its next try read again")
    }

    /// A link that names the origin's host is refused before any request.
    private static func neverDownloadsFromTheOrigin() async {
        let root = root()
        let file = file("o1", "o.png")
        let before = Store.requests.count
        let result = try? await TransferFiles.localCopies(of: [file], tapped: file, links: {
            [.init(id: "o1", fileName: "o.png", contentType: nil, status: "ready", downloadUrl: "https://cdn.nuphos.ai/o1")]
        }, root: root, session: session)
        #expect(result == nil, "a link to the origin does not download")
        #expect(Store.requests.count == before, "no request reaches the network for the origin")
    }

    private static func keepsTheCopiesBounded() {
        let root = root()
        for (i, id) in ["old", "mid", "new"].enumerated() {
            let dir = root.appending(path: id)
            try! FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            let url = dir.appending(path: "f")
            try! Data(count: 8192).write(to: url)
            try! FileManager.default.setAttributes([.modificationDate: Date(timeIntervalSince1970: Double(i))], ofItemAtPath: url.path)
        }
        TransferFiles.trim(root, keeping: ["old"], limit: 10_000)
        let left = (try? FileManager.default.contentsOfDirectory(atPath: root.path).sorted()) ?? []
        #expect(left == ["new", "old"], "the oldest copies go, except ones being shown: \(left)")
    }
}
