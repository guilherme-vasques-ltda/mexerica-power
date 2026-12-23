import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

// Folders of a Bot's files, and renaming and moving what is in them (MEP-1805). A server that does not announce
// `driveFolders` offers none of it.

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

private func data(_ json: String) -> Data { Data(json.utf8) }

/// Answers each request from a table by "METHOD path ending" and records method, path, query and body; 404 for the rest.
nonisolated final class FoldersServer: URLProtocol, @unchecked Sendable {
    nonisolated(unsafe) static var answers: [String: (Int, String)] = [:]
    nonisolated(unsafe) static var seen: [String] = []

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func stopLoading() {}

    override func startLoading() {
        let method = request.httpMethod ?? ""
        let path = request.url?.path ?? ""
        let body = request.httpBody ?? request.httpBodyStream.map(Self.read) ?? Data()
        let query = request.url?.query.map { "?\($0)" } ?? ""
        Self.seen.append("\(method) \(path)\(query)" + (body.isEmpty ? "" : " " + String(decoding: body, as: UTF8.self)))
        let (status, text) = Self.answers.first { "\(method) \(path)".hasSuffix($0.key) }?.value ?? (404, "")
        let response = HTTPURLResponse(url: request.url!, statusCode: status, httpVersion: "HTTP/1.1", headerFields: [:])!
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: Data(text.utf8))
        client?.urlProtocolDidFinishLoading(self)
    }

    private static func read(_ stream: InputStream) -> Data {
        stream.open()
        defer { stream.close() }
        var out = Data()
        var buffer = [UInt8](repeating: 0, count: 4096)
        while stream.hasBytesAvailable {
            let n = stream.read(&buffer, maxLength: buffer.count)
            if n <= 0 { break }
            out.append(buffer, count: n)
        }
        return out
    }
}

private let note = StoredFile(id: "f1", folder: "gerados/a", name: "nota.pdf", size: 5, ready: true, createdAt: "2026-12-01", purgeAfter: nil)

@main
enum BotFoldersTests {
    static func main() async {
        let old = StorageCapabilities.parse(data(#"{"botStorage":true,"driveFolders":"true"}"#))
        let new = StorageCapabilities.parse(data(#"{"botStorage":true,"driveFolders":true}"#))
        check(!botCanHoldFolders("gerados", canWrite: true, capabilities: old), "an older server offers no folders")
        check(botCanHoldFolders("gerados", canWrite: true, capabilities: new) && botCanHoldFolders("gerados/a/b", canWrite: true, capabilities: new),
              "folders are made under the generated side")
        check(!botCanHoldFolders("gerados", canWrite: false, capabilities: new), "someone who only reads makes no folder")
        for place in [nil, "recebidos", "backups", "geradosx", "gerados/2/3/4/5/6/7/8"] as [String?] {
            check(!botCanHoldFolders(place, canWrite: true, capabilities: new), "no folders in \(place ?? "the trash")")
        }

        check(botValidName("  Clientes 2027 ") == "Clientes 2027", "spaces around a name go")
        for bad in ["", "  ", "a/b", "a?", "..", "fim.", "a\nb", String(repeating: "x", count: 256)] {
            check(botValidName(bad) == nil, "a name the server refuses is refused: \(bad.debugDescription)")
        }

        let moveFile = BotFolderAsk.moveFile(note)
        check(moveFile.canMove(to: "recebidos") && moveFile.canMove(to: "gerados"), "a file moves to another folder")
        for to in [nil, "gerados/a", "recebidos/sub"] as [String?] { check(!moveFile.canMove(to: to), "a file does not move to \(to ?? "nowhere")") }
        let moveFolder = BotFolderAsk.moveFolder("gerados/a/b")
        check(moveFolder.canMove(to: "gerados") && moveFolder.canMove(to: "gerados/a/bc"), "a folder moves to another one")
        for to in [nil, "gerados/a", "gerados/a/b", "gerados/a/b/c", "recebidos"] as [String?] {
            check(!moveFolder.canMove(to: to), "a folder does not move to \(to ?? "nowhere")")
        }

        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [FoldersServer.self]
        let session = URLSession(configuration: configuration, delegate: MexericaNoRedirect.Refuser(), delegateQueue: nil)
        let api = BotStorageAPI(token: "tok", teamId: "t1", bot: "b1", base: URL(string: "https://files.example.test")!, session: session)
        let base = "/agent/bots/b1/mexerica-storage"
        let asks: [(BotFolderAsk, String, String, String)] = [
            (.create(inside: "gerados"), "Novos", "", #"POST \#(base)/folders?teamId=t1 {"folder":"gerados/Novos"}"#),
            (.deleteFolder("gerados/B"), "", "", "DELETE \(base)/folders?folder=gerados/B&teamId=t1"),
            (.renameFile(note), "b.pdf", "", #"PATCH \#(base)/files/f1?teamId=t1 {"name":"b.pdf"}"#),
            (.moveFile(note), "", "recebidos", #"PATCH \#(base)/files/f1?teamId=t1 {"folder":"recebidos"}"#),
        ]
        FoldersServer.answers = ["/folders": (200, "{}"), "/files/f1": (200, "{}")]
        for (ask, name, folder, line) in asks {
            FoldersServer.seen = []
            do { try await api.perform(ask, name: name, folder: folder) } catch { check(false, "\(ask.id) failed: \(error)") }
            check(FoldersServer.seen.map { $0.replacingOccurrences(of: "\\/", with: "/") } == [line], "\(ask.id) goes to its route: \(FoldersServer.seen)")
        }
        for (ask, name, folder, to) in [(BotFolderAsk.renameFolder("gerados/a/b"), "c", "", "gerados/a/c"), (moveFolder, "", "gerados", "gerados/b")] {
            FoldersServer.seen = []
            try? await api.perform(ask, name: name, folder: folder)
            let sent = FoldersServer.seen.first?.split(separator: " ", maxSplits: 2).last.map { Data($0.utf8) }
            let body = BotStorageJSON.object(sent) as? [String: String]
            check(body == ["folder": "gerados/a/b", "to": to], "\(ask.id) names both paths: \(FoldersServer.seen)")
        }

        FoldersServer.answers = ["POST \(base)/folders": (409, #"{"error":{"code":"storage_folder_exists","message":"x"}}"#)]
        do {
            try await api.createFolder("gerados/a")
            check(false, "a taken name is refused")
        } catch {
            check((error as? BotStorageAPI.Failed)?.code == "storage_folder_exists", "a refusal keeps the server's code")
        }
        print("BotFoldersTests passed")
    }
}
