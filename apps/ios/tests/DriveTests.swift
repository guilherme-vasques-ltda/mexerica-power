import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

// The personal and team Drive (MEP-1833): what the app reads of the server, and where each action goes.

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

private func data(_ json: String) -> Data { Data(json.utf8) }

/// Answers each request from a table by "METHOD path ending" and records method, path, query and body; 404 for the rest.
nonisolated final class DriveServer: URLProtocol, @unchecked Sendable {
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

private func entry(_ id: String, _ folder: String, scope: String = "personal", owner: String = "me", archived: Bool = false) -> String {
    #"{"id":"\#(id)","title":"T \#(id)","folder":"\#(folder)","scope":"\#(scope)","ownerId":"\#(owner)","version":3,"updatedAt":"2026-12-20T10:00:00.000Z","# +
        #""template":false,"archived":\#(archived),"canEdit":true,"canManage":true,"sequence":7,"content":"Texto"}"#
}

@main
enum DriveTests {
    static func main() async {
        for old in ["{}", #"{"botStorage":true,"botStorageShared":true}"#, #"{"botStorageShared":true,"botStorageDocuments":true}"#] {
            check(!StorageCapabilities.parse(data(old)).drive, "an older server has no Drive: \(old)")
        }
        let new = StorageCapabilities.parse(data(#"{"botStorage":true,"botStorageShared":true,"botStorageDocuments":true,"driveFolders":true}"#))
        check(new.drive, "a server with documents shows the Drive")
        check(botCanHoldFolders("", canWrite: true, capabilities: new, drive: true) && botCanHoldFolders("Clientes", canWrite: true, capabilities: new, drive: true),
              "folders are made at the top and inside")
        check(!botCanHoldFolders("", canWrite: false, capabilities: new, drive: true), "someone who only reads makes no folder")
        check(!botCanHoldFolders("1/2/3/4/5/6/7/8", canWrite: true, capabilities: new, drive: true), "no folder too deep")

        check(driveFolders(in: ["", "a/b/c", "ab/d", "a"], at: "a") == ["b"] && driveFolders(in: ["", "a/b", "c"], at: "") == ["a", "c"], "folders of documents")
        let list = "[" + [entry("1", "Clientes/2027"), entry("2", "", archived: true), entry("3", "", scope: "team"), entry("4", "", owner: "bia"), "{}"]
            .joined(separator: ",") + "]"
        guard let documents = try? DriveEntry.parseList(data(list)) else { return check(false, "the list is read") }
        check(documents.count == 4 && (try? DriveEntry.parseList(data("{}"))) == nil, "a row it cannot read is left out, and an answer it cannot read is an error")
        let listing = FileListing(files: [], folders: ["Imagens", "Clientes"], canWrite: true)
        let personal = DriveRows(documents: documents, listing: listing, scope: .personal, folder: "", archived: false)
        check(personal.folders == ["Clientes", "Imagens"] && personal.documents.map(\.id) == ["4"], "the personal Drive")
        check(DriveRows(documents: documents, listing: nil, scope: .personal, folder: "", archived: true).documents.map(\.id) == ["2"], "archived documents")
        check(DriveRows(documents: documents, listing: nil, scope: .team, folder: "", archived: false).documents.map(\.id) == ["3"], "the team Drive")
        check(documents[3].shared(with: "me") && !documents[0].shared(with: "me") && !documents[2].shared(with: "x"), "what someone shared")
        check(driveValidTitle(" a/b: c? ") == "a/b: c?" && driveValidTitle(String(repeating: "x", count: 161)) == nil && driveValidTitle("  ") == nil, "titles")
        check(driveValidContent("x") && !driveValidContent(String(repeating: "x", count: 250_001)), "content")

        let file = StoredFile(id: "f1", folder: "", name: "nota.pdf", size: 5, ready: true, createdAt: "2026-12-01", purgeAfter: nil)
        check(BotFolderAsk.moveFile(file).canMove(to: "Qualquer", drive: true) && !BotFolderAsk.moveFile(file).canMove(to: "", drive: true), "a file moves anywhere else")
        check(BotFolderAsk.moveFolder("a/b").canMove(to: "", drive: true) && !BotFolderAsk.moveFolder("a").canMove(to: "a/b", drive: true)
              && !BotFolderAsk.moveFolder("a").canMove(to: "", drive: true), "a folder moves to the top, never into itself")
        check(BotFolderAsk.moveDocument(documents[0]).canMove(to: "") && !BotFolderAsk.moveDocument(documents[0]).canMove(to: "Clientes/2027"), "a document moves")

        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [DriveServer.self]
        let session = URLSession(configuration: configuration, delegate: MexericaNoRedirect.Refuser(), delegateQueue: nil)
        func api(_ scope: DriveScope) -> BotStorageAPI {
            BotStorageAPI(token: "tok", teamId: "t1", bot: "", base: URL(string: "https://files.example.test")!, session: session, drive: scope)
        }
        DriveServer.answers = ["/folders": (200, "{}"), "/files/f1/trash": (200, "{}"), "/files": (200, #"{"files":[],"folders":[],"canWrite":true}"#),
                               "/documents/1": (200, entry("1", "Clientes/2027")), "/documents": (201, entry("9", "a"))]
        func lines(_ action: () async throws -> Void) async -> [String] {
            DriveServer.seen = []
            do { try await action() } catch { check(false, "refused: \(error) \(DriveServer.seen)") }
            return DriveServer.seen.map { $0.replacingOccurrences(of: "\\/", with: "/") }
        }
        func sent(_ line: String?) -> [String: Any] { BotStorageJSON.object((line?.split(separator: " ", maxSplits: 2).last).map { Data($0.utf8) }) ?? [:] }
        let team = "/agent/teams/t1"
        check(await lines { _ = try await api(.personal).list("") } == ["GET \(team)/personal/mexerica-storage/files?folder="], "the personal files")
        check(await lines { _ = try await api(.team).list("a") } == ["GET \(team)/mexerica-storage/files?folder=a"], "the team files")
        check(await lines { try await api(.team).perform(.create(inside: ""), name: "Novos") } == [#"POST \#(team)/mexerica-storage/folders {"folder":"Novos"}"#],
              "a folder at the top")
        check(await lines { try await api(.personal).perform(.trashFile(file)) }.first?.hasPrefix("POST \(team)/personal/mexerica-storage/files/f1/trash") == true, "the trash")

        let moved = await lines { try await api(.personal).perform(.moveDocument(documents[0]), folder: "Clientes") }
        let change = sent(moved.last)["change"] as? [String: Any] ?? [:]
        check(moved.count == 2 && moved[1].hasPrefix("PATCH \(team)/drive/documents/1 ") && BotStorageJSON.count(sent(moved[1])["version"]) == 3, "a document is read, then moved")
        check(change["folder"] as? String == "Clientes" && change["content"] as? String == "Texto" && change["title"] as? String == "T 1"
              && change["action"] as? String == "edit", "moving keeps what is written")
        let archived = await lines { try await api(.personal).perform(.archiveDocument(documents[0])) }
        let archive = sent(archived.last)["change"] as? [String: Any] ?? [:]
        check(archive["action"] as? String == "archive" && BotStorageJSON.count(archive["expectedSequence"]) == 7 && archive.count == 2, "archiving names what it read")
        let made = await lines { check(try await api(.team).createDocument(in: "a", title: "Pauta").entry.id == "9", "the new document is read") }
        let body = sent(made.first)
        check(made.first?.hasPrefix("POST \(team)/drive/documents ") == true && body["scope"] as? String == "team" && body["folder"] as? String == "a"
              && body["host"] == nil && body.count == 5, "a new document names its place")

        DriveServer.answers = ["/documents/1": (409, #"{"error":{"code":"drive_version_conflict","message":"x"}}"#)]
        if let open = try? DriveDocument.parse(data(entry("1", ""))) {
            do {
                try await api(.personal).edit(open, content: "Outro")
                check(false, "a newer version is never covered")
            } catch {
                check((error as? BotStorageAPI.Failed)?.code == "drive_version_conflict", "a conflict keeps the server's code")
            }
        } else { check(false, "a document is read") }
        print("DriveTests passed")
    }
}
