// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import Foundation
import Observation

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

/// Stand-ins for what the sources under test only name.
final class Analytics {
    static let shared = Analytics()
    func track(_ event: String, teamID: String? = nil, properties: [String: Any] = [:]) {}
}

@Observable final class AuthSession { var user: NuphosUser? }

/// A server that may take kept messages, and a connection that may drop before it answers.
private nonisolated final class Backend: URLProtocol, @unchecked Sendable {
    nonisolated(unsafe) static var offered = true
    /// The connection fails this many sends, then lets them through.
    nonisolated(unsafe) static var drops = 0
    nonisolated(unsafe) static var sent: [Data] = []
    nonisolated(unsafe) static var stored: [String] = []
    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func startLoading() {
        guard let url = request.url else { return }
        if url.path.hasSuffix("/mexerica-queue/capabilities") {
            answer(url, 200, Self.offered ? #"{"offlineSend":{"version":1,"resumeUploads":true}}"# : "{}")
        } else if request.httpMethod == "POST", url.path.hasSuffix("/agent/chat") {
            let data = Self.body(of: request)
            let body = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
            let messages = body?["messages"] as? [[String: Any]]
            Self.sent.append(data)
            if Self.drops > 0 {
                Self.drops -= 1
                client?.urlProtocol(self, didFailWithError: URLError(.networkConnectionLost))
            } else if body?["sendOnce"] as? Bool == true, let id = messages?.first?["id"] as? String {
                Self.stored.append(id)
                answer(url, 202, #"{"status":"accepted","messageId":"\#(id)"}"#)
            } else {
                answer(url, 400, #"{"error":{"code":"invalid_request","message":"Refused"}}"#)
            }
        } else if request.httpMethod == "GET", url.pathComponents.dropLast().last == "conversations" {
            let sent = Self.stored.map { #",{"id":"\#($0)","role":"user","parts":[{"type":"text","text":"Sent"}]}"# }.joined()
            answer(url, 200, """
            {"sessionId":"\(url.lastPathComponent)","teamId":"team","title":"Chat","isOwner":true,"readOnly":false,"messagesFirstIndex":0,
             "agentRuntime":"nuphos",
             "messages":[{"id":"u1","role":"user","parts":[{"type":"text","text":"Question"}]},
                         {"id":"a1","role":"assistant","parts":[{"type":"text","text":"Answer"}]}\(sent)]}
            """)
        } else {
            answer(url, 404, "{}")
        }
    }
    private static func body(of request: URLRequest) -> Data {
        if let body = request.httpBody { return body }
        guard let stream = request.httpBodyStream else { return Data() }
        var data = Data()
        var buffer = [UInt8](repeating: 0, count: 65_536)
        stream.open()
        defer { stream.close() }
        while case let count = stream.read(&buffer, maxLength: buffer.count), count > 0 { data.append(contentsOf: buffer[..<count]) }
        return data
    }
    private func answer(_ url: URL, _ status: Int, _ body: String) {
        client?.urlProtocol(self, didReceive: HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1",
                                                               headerFields: ["Content-Type": "application/json"])!,
                            cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: Data(body.utf8))
        client?.urlProtocolDidFinishLoading(self)
    }
    override func stopLoading() {}
}

/// `SSEClient` builds its session from `URLSessionConfiguration.default`, which
/// `URLProtocol.registerClass` does not reach: put the stub in it.
private extension URLSessionConfiguration {
    @objc class func stubbedDefault() -> URLSessionConfiguration {
        let configuration = stubbedDefault()
        configuration.protocolClasses = [Backend.self]
        return configuration
    }
}

/// A message whose connection drops before the server takes it stays on the device and goes by
/// itself under the same id; a server that does not offer that is asked as it always was.
@main
enum OfflineSendChatTests {
    static let account = "https://hub.invalid|ana"

    static var posts: [JSONValue] { Backend.sent.compactMap { try? JSONDecoder().decode(JSONValue.self, from: $0) } }

    static func until(_ what: String, _ met: () -> Bool) async {
        for _ in 0..<200 {
            if met() { return }
            try? await Task.sleep(for: .milliseconds(50))
        }
        check(false, "timed out: \(what)")
    }

    static func main() async {
        URLProtocol.registerClass(Backend.self)
        method_exchangeImplementations(
            class_getClassMethod(URLSessionConfiguration.self, NSSelectorFromString("defaultSessionConfiguration"))!,
            class_getClassMethod(URLSessionConfiguration.self, #selector(URLSessionConfiguration.stubbedDefault))!
        )
        check(NuphosAPI.rememberOrigin("https://hub.invalid", token: "test-token"), "the test's own server")
        MexericaOfflineSend.signedOut(account)
        LaunchCache.clear()
        defer { MexericaOfflineSend.signedOut(account); LaunchCache.clear() }
        let offline = MexericaOfflineSend.shared

        offline.activate(token: "test-token", userId: "ana", teamId: "team")
        await until("the server's offer") { offline.capable }
        let chat = ChatSession(token: "test-token", teamId: "team", sessionId: "chat")
        await chat.load()
        check(chat.messages.count == 2 && chat.canSubmit, "the chat did not load")

        Backend.drops = 1
        chat.send("Sent")
        await until("the message on this device") { !offline.sender.shown(team: "team", session: "chat").isEmpty || !Backend.stored.isEmpty }
        check(chat.failedSubmission == nil && chat.error == nil, "a dropped send reads as failed: \(chat.error ?? "")")
        await until("the kept message to go") { !Backend.stored.isEmpty }
        let original = chat.turnLatency
        check(original?.action == .send && original?.end == .offline, "offline handover left the timer open")
        let ids = posts.compactMap { $0["messages"]?.arrayValue?.last?["id"]?.stringValue }
        check(posts.count == 2 && Set(ids).count == 1, "sent again as \(ids)")
        check(posts[0]["sendOnce"] == nil && posts[0]["streamId"]?.stringValue == KeptSend.turnId(ids[0]), "the chat's own send starts its turn")
        check(posts[1]["sendOnce"] == .bool(true) && posts[1]["messages"]?.arrayValue?.count == 1, "the kept one goes alone, once")
        check(posts[1]["streamId"] == posts[0]["streamId"], "both tries are the same turn")
        await until("the queue to empty") { offline.sender.outbox.items.isEmpty }
        check(offline.deliveries["chat"] == 1, "the open chat hears of it")
        await chat.showDelivered()
        check(chat.messages.map(\.id) == ["u1", "a1", ids[0]], "shown as \(chat.messages.map(\.id))")

        // The first message of a conversation, whose chat has nothing else to read itself again for.
        Backend.drops = 1
        let new = ChatSession.fresh(token: "test-token", teamId: "team")
        new.send("First")
        await until("the first message to go") { offline.deliveries[new.sessionId] == 1 }
        check(posts.last?["permissionMode"] == .string("auto") && posts.last?["id"]?.stringValue == new.sessionId, "it starts the conversation")
        check(new.isNew, "it waits on the device, not in the transcript")
        await new.showDelivered()
        check(!new.isNew, "the new conversation shows once the server has it")

        // A refusal is the chat's to show, and leaves nothing behind.
        Backend.sent = []
        chat.send("Refused")
        await until("the refusal") { chat.failedSubmission != nil }
        check(posts.count == 1 && offline.sender.outbox.items.isEmpty, "a refused send stayed on the device")
        check(chat.turnLatency !== original && chat.turnLatency?.end == .failed, "refusal reused the previous turn")
        check(chat.turnLatency?.first[.visible] == nil, "refusal was counted as displayed text")
        chat.failedSubmission = nil

        // Closed in the middle of a send: the copy goes on the next launch.
        try? offline.sender.keep(KeptSend(id: "closed", teamId: "team", sessionId: "chat", keptAt: .now, text: "Closed",
                                          request: .object(["messages": .array([.object(["id": .string("closed")])])]), native: false), files: [])
        offline.deactivate()
        check(offline.sender.shown(team: "team", session: "chat").isEmpty, "signed out shows nothing")
        offline.activate(token: "test-token", userId: "ana", teamId: "team")
        await until("the copy to go") { Backend.stored.contains("closed") }

        // The same server without it: no copy, no sendOnce.
        MexericaOfflineSend.signedOut(account)
        offline.deactivate()
        Backend.offered = false
        Backend.sent = []
        offline.activate(token: "test-token", userId: "ana", teamId: "team")
        Backend.drops = 1
        chat.send("Older server")
        await until("the retry") { posts.count > 1 }
        check(!offline.capable && offline.sender.outbox.items.isEmpty, "an older server gets no copy")
        check(posts.allSatisfy { $0["sendOnce"] == nil }, "an older server never sees sendOnce")
        print("OfflineSendChatTests passed")
    }
}
