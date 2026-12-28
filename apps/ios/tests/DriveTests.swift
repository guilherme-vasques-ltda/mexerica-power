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

        // MEP-2204: the folders the server keeps, the order, the symbols, moving several and internal links.
        let names = URL(filePath: #filePath).deletingLastPathComponent().appending(path: "../../../packages/personal-areas/src/drive-folders.json")
        let shipped = (try? Data(contentsOf: names)).flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: [String]] }
        check(shipped.map { Set($0.values.map { $0 }) } == Set(driveStartingFolders), "the starting folders are the server's")
        check(driveLocked("Documentos", lockedFolders: ["Documentos"]) && !driveLocked("Imagens", lockedFolders: ["Documentos"]), "the server says what is locked")
        check(driveLocked("Documents", lockedFolders: nil) && driveLocked("Documentos", lockedFolders: nil) && !driveLocked("Clientes", lockedFolders: nil),
              "an older server: the starting names")
        check(!driveLocked("a/Documentos", lockedFolders: nil) && driveEmblem("Imagens") == "photo" && driveEmblem("a/Imagens") == nil, "only at the top")
        let locked = FileListing.parse(data(#"{"files":[],"folders":["a"],"canWrite":true,"lockedFolders":["a"],"fileLinks":true}"#))
        check(locked.lockedFolders == ["a"] && locked.fileLinks && FileListing.parse(data(#"{"files":[]}"#)).lockedFolders == nil, "the listing")

        let photo = StoredFile(id: "f2", folder: "", name: "b10.png", size: 9, ready: true, createdAt: "2026-12-01", updatedAt: "2026-12-22")
        let small = StoredFile(id: "f3", folder: "", name: "B9.txt", size: 1, ready: true, createdAt: "2026-12-01", updatedAt: "2026-12-21")
        let shown = DriveRows(documents: [], listing: FileListing(files: [photo, small], folders: ["z"], canWrite: true), scope: .team, folder: "", archived: false)
        check(driveItems(shown, in: "", order: .name).map(\.name) == ["z", "B9.txt", "b10.png"], "folders first, numbers in order")
        check(driveItems(shown, in: "", order: .size).map(\.name) == ["z", "b10.png", "B9.txt"]
              && driveItems(shown, in: "", order: .modified).map(\.name) == ["z", "b10.png", "B9.txt"]
              && driveItems(shown, in: "", order: .reverse).map(\.name) == ["z", "b10.png", "B9.txt"], "the other orders")
        check(driveOrders([.folder("z")]) == [.name, .reverse], "no date or size to sort by")
        check(driveFileKind("a.PDF", contentType: nil) == .pdf && driveFileKind("x", contentType: "image/png") == .image
              && driveFileKind(".env", contentType: nil) == .other, "symbols")

        func move(_ item: DriveItem, canWrite: Bool = true) -> BotFolderAsk? {
            driveMove(item, userId: "me", canWrite: canWrite, holdsFolders: true, lockedFolders: ["Documentos"])
        }
        check(move(.folder("Documentos")) == nil && move(.folder("Clientes")) == .moveFolder("Clientes") && move(.file(photo), canWrite: false) == nil
              && move(.document(documents[3])) == nil && move(.document(documents[0])) == .moveDocument(documents[0]), "what may be picked")
        check(BotFolderAsk.moveMany([.moveFile(photo), .moveFolder("a")]).canMove(to: "b", drive: true)
              && !BotFolderAsk.moveMany([.moveFile(photo), .moveFolder("a")]).canMove(to: "a/b", drive: true), "every picked item must fit")
        DriveServer.answers = ["/files/f2": (200, "{}"), "/files/f3": (403, #"{"error":{"code":"drive_forbidden"}}"#)]
        let failed = await api(.team).moveEach([.moveFile(small), .moveFile(photo)], to: "b")
        check(failed.map(\.ask) == [.moveFile(small)], "one refusal does not stop the others")
        check(driveFailedNames(["a", "b"]) == "a, b" && driveFailedNames(["a", "b", "c", "d"]).hasPrefix("a, b, c "), "the names that failed")

        let fromComputer = #"browse:link:["personal","me","Clientes/2027",null]"#
        check(driveLinkFilter(.folder("Clientes/2027"), scope: .personal, userId: "me", fileLinks: true) == fromComputer, "the computer's format")
        check(DriveLinkTarget.parse(fromComputer, userId: "me") == .folder(.personal, "Clientes/2027")
              && DriveLinkTarget.parse(fromComputer, userId: "bia") == .unavailable, "a personal link is its owner's")
        check(driveLinkFilter(.file(photo), scope: .team, userId: "me", fileLinks: true) == #"browse:link:["team","",null,"f2"]"#
              && DriveLinkTarget.parse(#"browse:link:["team","",null,"f2"]"#, userId: "me") == .file(.team, folder: nil, id: "f2"), "a file by id")
        check(driveLinkFilter(.file(photo), scope: .team, userId: "me", fileLinks: false) == #"browse:link:["team","","","f2"]"#, "an older server")
        check(DriveLinkTarget.parse(#"browse:link:["bot","b1","x",null]"#, userId: "me") == .unavailable
              && DriveLinkTarget.parse(#"browse:link:["team","",null,"../x"]"#, userId: "me") == .unavailable
              && DriveLinkTarget.parse("browse:d1", userId: "me") == .document("d1"), "what opens")
        let page = DriveLinkPage(teamId: "64b5f1c2e4b0a1d2c3e4f5a6", filter: fromComputer)
        check(page.url.flatMap(DriveLinkPage.target) == page, "a link reads back")
        check(page.url?.absoluteString.contains("Clientes%2F2027") == true, "encoded as the computer encodes it")
        for other in ["https://evil.example/teams/64b5f1c2e4b0a1d2c3e4f5a6/drive/browse%3Ad1", "http://web.mexerica.app/teams/64b5f1c2e4b0a1d2c3e4f5a6/drive/browse%3Ad1",
                      "https://web.mexerica.app/teams/t/drive/browse%3Ad1", "https://web.mexerica.app/teams/64b5f1c2e4b0a1d2c3e4f5a6/drive/other"] {
            check(DriveLinkPage.target(in: URL(string: other)!) == nil, "not a Drive link: \(other)")
        }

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
