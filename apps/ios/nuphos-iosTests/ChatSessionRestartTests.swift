// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import Foundation
import ObjectiveC
import XCTest
@testable import nuphos_ios

/// The server restarts while an agent answers: what the chat says meanwhile, and what is left at the end.
final class ChatSessionRestartTests: XCTestCase {
    private let method = class_getClassMethod(URLSessionConfiguration.self, NSSelectorFromString("defaultSessionConfiguration"))!
    private let stub = class_getClassMethod(URLSessionConfiguration.self, #selector(URLSessionConfiguration.restartingDefault))!

    override func setUp() {
        super.setUp()
        URLProtocol.registerClass(RestartingServer.self)
        method_exchangeImplementations(method, stub)
    }

    override func tearDown() {
        method_exchangeImplementations(method, stub)
        URLProtocol.unregisterClass(RestartingServer.self)
        super.tearDown()
    }

    @MainActor
    func testApprovalContinuesTheMeasurementOnAnotherConnection() async {
        RestartingServer.reset()
        RestartingServer.run = "approval"
        let token = UUID().uuidString
        XCTAssertTrue(NuphosAPI.rememberOrigin("https://\(RestartingServer.host)", token: token))
        let chat = ChatSession(token: token, teamId: "team", sessionId: "task")
        await chat.load()
        await until("the approval") { chat.turnLatency?.awaitsAnswer("call") == true && chat.canReply }
        let before = chat.turnLatency
        RestartingServer.run = "approved"
        chat.decide(toolCallId: "call", .once)
        let after = chat.turnLatency
        XCTAssertEqual(after?.action, .decision)
        XCTAssertEqual(before?.chain, after?.chain)
        XCTAssertNotNil(after?.first[.resume])
        await until("the text after approval") { after?.first[.text] != nil }
        XCTAssertNil(after?.first[.visible])
        XCTAssertNil(after?.first[.decision])
        XCTAssertNil(before?.first[.text])
    }

    @MainActor
    func testTheNoticeStaysWhileTheAnswerIsMissingAndGoesWhenItArrives() async {
        let chat = await answering()
        RestartingServer.pause()
        await until("the restart is said") { chat.error != nil }
        RestartingServer.isDown = false
        await wait(4)
        XCTAssertNotNil(chat.error, "nothing says that the answer stopped")

        RestartingServer.store("a2", "second half.")
        await until("the rest arrives") { self.replies(chat).contains("second half.") }
        XCTAssertNil(chat.error, "asks for a message under a whole answer")
    }

    @MainActor
    func testABadGatewayAfterACutIsWaitedOut() async {
        let chat = await answering()
        RestartingServer.cut()
        for _ in 0..<60 where chat.error == nil { await wait(0.1) }
        XCTAssertNil(chat.error, "the gateway's own words")

        RestartingServer.store("a1", "First half, second half.")
        RestartingServer.run = nil
        RestartingServer.isDown = false
        await until("the whole answer") { self.replies(chat) == ["First half, second half."] }
        XCTAssertNil(chat.error)
    }

    @MainActor
    func testStopWorksWhileABadGatewayIsWaitedOut() async {
        let chat = await answering()
        RestartingServer.cut()
        await wait(2)
        XCTAssertTrue(chat.canCancel, "no Stop while it waits")
        chat.stop()
        await until("a Stop the server did not hear is said") { chat.stopRefusal != nil }
        XCTAssertTrue(chat.canCancel, "Stop cannot be pressed again")

        RestartingServer.isDown = false
        chat.stop()
        await until("the turn ends") { !chat.isStreaming && !chat.isStopping }
        await wait(4)
        XCTAssertNil(chat.stopRefusal)
        XCTAssertNil(chat.error)
        XCTAssertFalse(chat.isStreaming)
        XCTAssertEqual(replies(chat), ["First half,"])
    }

    /// A chat that shows the first half of an answer still being streamed.
    @MainActor
    private func answering() async -> ChatSession {
        RestartingServer.reset()
        let token = UUID().uuidString
        XCTAssertTrue(NuphosAPI.rememberOrigin("https://\(RestartingServer.host)", token: token))
        let chat = ChatSession(token: token, teamId: "team", sessionId: "task")
        await chat.load()
        let poll = Task { await chat.pollWhileIdle() }
        addTeardownBlock { poll.cancel() }
        await until("half the answer") { self.replies(chat) == ["First half,"] }
        return chat
    }

    @MainActor
    private func replies(_ chat: ChatSession) -> [String] {
        chat.messages.filter { $0.role == .assistant }.map { message in
            message.parts.compactMap { if case .text(let part) = $0 { part.text } else { nil } }.joined()
        }
    }

    @MainActor
    private func until(_ what: String, _ condition: () -> Bool) async {
        for _ in 0..<120 where !condition() { await wait(0.1) }
        XCTAssertTrue(condition(), "never: \(what)")
    }

    private func wait(_ seconds: Double) async { try? await Task.sleep(for: .seconds(seconds)) }
}

/// One conversation with a live run. Down, everything answers 502 in the gateway's own words.
nonisolated private final class RestartingServer: URLProtocol, @unchecked Sendable {
    static let host = "chat-restart.fixture.invalid"
    private static let lock = NSLock()
    nonisolated(unsafe) private static var _isDown = false
    nonisolated(unsafe) private static var _run: String?
    nonisolated(unsafe) private static var stored: [String] = []
    nonisolated(unsafe) private static var stream: RestartingServer?
    nonisolated(unsafe) private static var revision = 0

    static var isDown: Bool { get { lock.withLock { _isDown } } set { lock.withLock { _isDown = newValue } } }
    static var run: String? { get { lock.withLock { _run } } set { lock.withLock { _run = newValue } } }

    static func reset() {
        lock.withLock {
            (_isDown, _run, stream) = (false, "r1", nil)
            stored = [#"{"id":"u1","role":"user","parts":[{"type":"text","text":"Question"}]}"#]
        }
    }

    static func store(_ id: String, _ text: String) {
        lock.withLock { stored.append(#"{"id":"\#(id)","role":"assistant","parts":[{"type":"text","text":"\#(text)"}]}"#) }
    }

    /// The server leaves in order: it keeps the half, says so, and closes the stream.
    static func pause() {
        store("a1", "First half,")
        let live = lock.withLock { (_run, _isDown) = (nil, true); return stream }
        live?.frames(#"{"type":"atlas-turn-paused","reason":"shutdown"}"#, #"{"type":"atlas-stream-done"}"#)
        live?.close()
    }

    /// The connection drops with no word of how the answer ended.
    static func cut() {
        let live = lock.withLock { _isDown = true; return stream }
        guard let live else { return }
        live.client?.urlProtocol(live, didFailWithError: URLError(.networkConnectionLost))
    }

    override class func canInit(with request: URLRequest) -> Bool { request.url?.host == host }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func stopLoading() {}

    override func startLoading() {
        guard let url = request.url else { return }
        if Self.isDown { return answer(502, "error code: 502") }
        switch "\(request.httpMethod ?? "GET") \(url.path)" {
        case "GET /agent/conversations/task":
            let tail = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first { $0.name == "tail" }?.value.flatMap { Int($0) }
            answer(200, Self.detail(tail ?? 80))
        case "POST /agent/chat" where Self.run == nil:
            answer(409, #"{"error":{"code":"stream_not_resumable","message":"The agent stream is no longer resumable"}}"#)
        case "POST /agent/chat" where Self.run == "approval":
            open(200, "text/event-stream")
            frames(#"{"type":"tool-input-available","toolCallId":"call","toolName":"Read","input":{}}"#,
                   #"{"type":"authorization-decision","toolCallId":"call","decision":"require_auth"}"#,
                   #"{"type":"tool-approval-request","toolCallId":"call","approvalId":"approval"}"#)
        case "POST /agent/chat" where Self.run == "approved":
            open(200, "text/event-stream")
            frames(#"{"type":"tool-output-available","toolCallId":"call","output":{}}"#,
                   #"{"type":"text-start","id":"t"}"#, #"{"type":"text-delta","id":"t","delta":"Done"}"#,
                   #"{"type":"atlas-stream-done"}"#)
            close()
        case "POST /agent/chat":
            Self.lock.withLock { Self.stream = self }
            open(200, "text/event-stream")
            frames(#"{"type":"text-start","id":"t"}"#, #"{"type":"text-delta","id":"t","delta":"First half,"}"#)
        case "POST /agent/conversations/task/cancel-runtime":
            Self.store("a1", "First half,")
            Self.run = nil
            answer(200, #"{"ok":true,"status":"cancelled"}"#)
        default:
            answer(404, "{}")
        }
    }

    private static func detail(_ tail: Int) -> String {
        lock.withLock {
            revision += 1
            let shown = stored.suffix(tail), live = _run != nil
            return """
            {"sessionId":"task","teamId":"team","title":"task","isOwner":true,"readOnly":false,"agentRuntime":"claude-code",
             "messagesFirstIndex":\(stored.count - shown.count),"activeRun":\(_run.map { "{\"streamId\":\"\($0)\"}" } ?? "null"),
             "runtimeState":{"schemaVersion":2,"epoch":"e","revision":\(revision),"state":"\(live ? "active" : "idle")","actions":{"cancel":\(live),"reply":\(_run == "approval")}},
             "messages":[\(shown.joined(separator: ","))]}
            """
        }
    }

    private func answer(_ status: Int, _ body: String) {
        open(status, "application/json")
        client?.urlProtocol(self, didLoad: Data(body.utf8))
        close()
    }

    private func open(_ status: Int, _ type: String) {
        let response = HTTPURLResponse(url: request.url!, statusCode: status, httpVersion: "HTTP/1.1", headerFields: ["Content-Type": type])!
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
    }

    private func frames(_ payloads: String...) {
        client?.urlProtocol(self, didLoad: Data(payloads.map { "data: \($0)\n\n" }.joined().utf8))
    }

    private func close() { client?.urlProtocolDidFinishLoading(self) }
}

/// `SSEClient` builds its session from `URLSessionConfiguration.default`, which
/// `URLProtocol.registerClass` does not reach: put the stub in it.
private extension URLSessionConfiguration {
    @objc class func restartingDefault() -> URLSessionConfiguration {
        let configuration = restartingDefault()
        configuration.protocolClasses = [RestartingServer.self] + (configuration.protocolClasses ?? [])
        return configuration
    }
}
