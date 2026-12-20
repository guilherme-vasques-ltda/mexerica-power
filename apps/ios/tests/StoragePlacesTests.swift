import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

// Where a person's files go, moving them, a Bot's own copies and a computer that is off (MEP-180 S6, S10, S11):
// what the app reads of the server, both ways. A server without a capability shows nothing; a field it adds is ignored.

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

private func data(_ json: String) -> Data { Data(json.utf8) }

/// Answers each request from a table by path ending and records method, path and body; 404 for the rest.
nonisolated final class PlaceServer: URLProtocol, @unchecked Sendable {
    nonisolated(unsafe) static var answers: [String: (Int, String)] = [:]
    nonisolated(unsafe) static var seen: [String] = []

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func stopLoading() {}

    override func startLoading() {
        let path = request.url?.path ?? ""
        let body = request.httpBody ?? request.httpBodyStream.map(Self.read) ?? Data()
        let query = request.url?.query.map { "?\($0)" } ?? ""
        Self.seen.append("\(request.httpMethod ?? "") \(path)\(query)" + (body.isEmpty ? "" : " " + String(decoding: body, as: UTF8.self)))
        let (status, text) = Self.answers.first { path.hasSuffix($0.key) }?.value ?? (404, "")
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

private let file = #"{"id":"b1","folder":"backups","name":"backup.json","size":20,"state":"ready","createdAt":"2026-12-06T10:00:00.000Z","updatedAt":"2026-12-06T10:00:00.000Z","later":true}"#
private let move = #"{"id":"m1","state":"copied","to":{"provider":"s3","connectionId":"c1","bucket":"meu-balde"},"files":{"moved":{"files":3,"bytes":30},"failed":{"files":1,"bytes":5}},"oldCopies":3,"failures":[{"fileId":"f9","name":"grande.zip","reason":"copy_failed","retrying":true}],"createdAt":"2026-12-06T10:00:00.000Z","updatedAt":"2026-12-06T10:00:00.000Z","later":{"a":1}}"#

@main
struct StoragePlacesTests {
    static func main() async {
        // Capabilities: an old server, or one without s3, backup or device, announces none of the new screens.
        for old in ["", "{}", #"{"botStorage":true}"#, #"{"botStorage":true,"botStorageMove":"yes","botStorageBackup":1}"#,
                    #"{"botStorageMove":true,"botStorageBackup":true,"botStorageDevice":true}"#] {
            let read = StorageCapabilities.parse(data(old))
            check(!read.move && !read.backup && !read.device, "\(old) shows no new screen")
        }
        let all = StorageCapabilities.parse(data(#"{"botStorage":true,"botStorageS3":true,"botStorageMove":true,"botStorageBackup":true,"botStorageDevice":true,"botStorageLater":true}"#))
        check(all == StorageCapabilities(botStorage: true, shared: false, quota: false, move: true, backup: true, device: true, s3: true),
              "a newer server shows each screen it announces and ignores the rest")
        check(StorageCapabilities.parse(data(#"{"botStorage":true,"botStorageBackup":true}"#)).move == false, "backup alone shows no move")

        // The connection, only read: the service's name, the bucket and its state; anything else is ignored.
        let connection = StorageConnection.parse(data(#"{"connection":{"id":"c1","service":"r2","bucket":"meu-balde","region":"auto","accessKeyIdTail":"abcd","state":"reconnect","later":1},"services":[{"id":"r2","label":"Cloudflare R2","endpoint":"required"}],"later":true}"#))
        check(connection == StorageConnection(label: "Cloudflare R2", bucket: "meu-balde", state: .reconnect), "the connection is read with its service name")
        check(StorageConnection.parse(data(#"{"connection":{"service":"new","bucket":"b","state":"ok"}}"#))?.label == "new", "an unknown service shows its id")
        for none in [#"{"connection":null}"#, #"{"connection":{"service":"r2","bucket":"b","state":"paused"}}"#, "[]", "nonsense"] {
            check(StorageConnection.parse(data(none)) == nil, "\(none) reads as the server's own place")
        }

        // Moves: counts, the old copies kept, failures; a state this app does not know is left out.
        let moves = StorageMove.parseList(data(#"{"moves":["# + move + "," + move.replacingOccurrences(of: #""state":"copied""#, with: #""state":"paused""#) + ",7]}"))
        check(moves == [StorageMove(id: "m1", state: .copied, stoppedByChange: false, toBucket: "meu-balde", total: 4, copied: 3, oldCopies: 3,
                                    failures: [.init(fileId: "f9", name: "grande.zip", retrying: true)])], "a move is read; an unknown one is skipped")
        check(moves.first?.kept == 3 && moves.first?.running == false, "copied files keep their old copies until the yes")
        check(!StorageMove.canStart(moves.first) && StorageMove.canStart(nil), "a new move starts only when none waits")
        let stopped = StorageMove.parseAnswer(data(#"{"move":{"id":"m2","state":"cancelled","reason":"destination_changed","to":{"provider":"r2"},"files":{},"failures":[],"createdAt":"x"}}"#))
        check(stopped?.stoppedByChange == true && stopped?.toBucket == nil && stopped?.kept == 0, "a move stopped by a new destination says so")
        check(StorageMove.canStart(stopped), "a stopped move with nothing kept lets a new one start")

        // Copies: the file and what was left out, as a count or by kind; a copy without a readable file is dropped.
        check(SavedCopy.parse(data(#"{"file":"# + file + #","left":{"memories":2,"routines":1,"notes":"x"},"later":1}"#))?.left == 3, "a backup adds up what was left out")
        check(SavedCopy.parse(data(#"{"file":"# + file + #","conversations":4,"left":1}"#))?.file.name == "backup.json", "an export reads its file")
        check(SavedCopy.parse(data(#"{"left":0}"#)) == nil, "an answer without a file is dropped")

        // The routes, on a stub server.
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [PlaceServer.self]
        let session = URLSession(configuration: configuration, delegate: MexericaNoRedirect.Refuser(), delegateQueue: nil)
        let base = URL(string: "https://example.test/api")!
        let api = BotStorageAPI(token: "tok", teamId: "team", bot: "bot", base: base, session: session)
        PlaceServer.answers = [
            "/mexerica-storage/connection": (200, #"{"connection":null,"services":[]}"#),
            "/mexerica-storage/moves": (201, #"{"move":"# + move + "}"),
            "/moves/m1/confirm": (200, #"{"move":"# + move + "}"),
            "/moves/m1/cancel": (200, #"{"move":"# + move + "}"),
            "/mexerica-storage/backup": (200, #"{"file":"# + file + #","left":0}"#),
            "/conversations/export": (503, #"{"error":{"code":"storage_unavailable","message":"This file is not available right now"}}"#),
        ]
        PlaceServer.seen = []
        _ = try? await api.connection()
        _ = try? await api.startMove()
        _ = try? await api.confirmMove("m1")
        _ = try? await api.cancelMove("m1")
        _ = try? await api.backup()
        _ = try? await api.exportConversations("c7")
        check(PlaceServer.seen == [
            "GET /api/agent/teams/team/mexerica-storage/connection",
            "POST /api/agent/teams/team/mexerica-storage/moves {}",
            "POST /api/agent/teams/team/mexerica-storage/moves/m1/confirm {}",
            "POST /api/agent/teams/team/mexerica-storage/moves/m1/cancel {}",
            "POST /api/agent/bots/bot/mexerica-storage/backup?teamId=team {}",
            #"POST /api/agent/bots/bot/mexerica-storage/conversations/export?teamId=team {"conversationId":"c7"}"#,
        ], "each request goes to its own route: \(PlaceServer.seen)")
        PlaceServer.seen = []
        do { _ = try await BotStorageAPI(token: "tok", teamId: "../x", bot: "bot", base: base, session: session).moves(); check(false, "an unsafe team id is refused") } catch {}
        do { _ = try await BotStorageAPI(token: "tok", teamId: nil, bot: "bot", base: base, session: session).moves(); check(false, "no team, no moves") } catch {}
        check(PlaceServer.seen.isEmpty, "a refused id never reaches the server")

        // S11: the computer that is off is its own case, never a generic failure.
        do {
            _ = try await api.exportConversations()
            check(false, "a 503 fails")
        } catch let failed as BotStorageAPI.Failed {
            check(failed.deviceOff && failed.code == "storage_unavailable", "a computer that is off is told apart")
        } catch {
            check(false, "a 503 is a Failed")
        }
        check(!BotStorageAPI.Failed.from(503, data(#"{"error":{"code":"storage_provider_unavailable"}}"#)).deviceOff, "another provider's outage is not the computer")
        check(!BotStorageAPI.Failed.from(500, data(#"{"error":{"code":"storage_unavailable"}}"#)).deviceOff, "only the 503 is the computer")
        check(BotStorageAPI.Failed.from(404, nil) == BotStorageAPI.Failed(status: 404), "an old server's 404 has no code")
        print("StoragePlacesTests passed")
    }
}
