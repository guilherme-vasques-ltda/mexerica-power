import Foundation
import ObjectiveC
import Observation

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

private func eventually(_ message: String, _ condition: () -> Bool) async {
    for _ in 0..<80 {
        if condition() { return }
        try? await Task.sleep(for: .milliseconds(100))
    }
    check(condition(), message)
}

/// Stand-ins for what the sources under test only name.
final class Analytics {
    static let shared = Analytics()
    func track(_ event: String, teamID: String? = nil, properties: [String: Any] = [:]) {}
}

@Observable final class AuthSession { var user: NuphosUser? }

/// A server with pauses. The Task's opens during its run, whose stream says so; `status` answers a decision.
private final class Backend: URLProtocol, @unchecked Sendable {
    private static let lock = NSLock()
    nonisolated(unsafe) private static var _seen: [(request: String, query: String, body: [String: Any])] = []
    nonisolated(unsafe) static var capabilities = (200, #"{"turnPause":{"version":1,"continue":true,"cancel":true,"reassign":true,"chats":true}}"#)
    nonisolated(unsafe) static var status = 200
    static var seen: [(request: String, query: String, body: [String: Any])] { lock.withLock { _seen } }
    static func forget() { lock.withLock { _seen = [] } }
    static func count(_ request: String) -> Int { seen.filter { $0.request == request }.count }

    private static let pause = #""status":"paused","code":"repeat","count":12,"tool":null,"candidates":[]"#

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func startLoading() {
        guard let url = request.url else { return }
        let key = "\(request.httpMethod ?? "GET") \(url.path)"
        let sent = request.httpBody ?? request.httpBodyStream.map(Self.read) ?? Data()
        let body = (try? JSONSerialization.jsonObject(with: sent)) as? [String: Any] ?? [:]
        Self.lock.withLock { Self._seen.append((key, url.query ?? "", body)) }
        switch key {
        case "GET /agent/mexerica-turn-pause/capabilities":
            answer(url, Self.capabilities.0, Self.capabilities.1)
        case "POST /agent/chat":
            answer(url, 200, """
            data: {"type":"atlas-turn-guard","guard":"paused","pauseId":"p1"}

            data: {"type":"atlas-stream-done"}


            """, "text/event-stream")
        case "GET /agent/conversations/task/mexerica-turn-pause":
            answer(url, 200, Self.count("POST /agent/chat") > 0 ? "{\"pause\":{\"id\":\"p1\",\(Self.pause)}}" : #"{"pause":null}"#)
        case "GET /agent/conversations/chat/mexerica-turn-pauses":
            answer(url, 200, "{\"pauses\":[{\"id\":\"p2\",\(Self.pause),\"sessionId\":\"bot\",\"botName\":\"Nina\",\"canDecide\":true}]}")
        case "GET /agent/conversations/task":
            answer(url, 200, """
            {"sessionId":"task","teamId":"team","title":"task","isOwner":true,"readOnly":false,"messagesFirstIndex":0,
             "agentRuntime":"codex","activeRun":{"streamId":"run"},
             "messages":[{"id":"u1","role":"user","parts":[{"type":"text","text":"Question"}]}]}
            """)
        case let key where key.hasPrefix("POST ") && key.contains("/mexerica-turn-pause/"):
            answer(url, Self.status, Self.status == 200 ? #"{"ok":true,"status":"continued","already":false}"# : #"{"error":{"message":"raw"}}"#)
        case "GET /agent/conversations/chat", "GET /agent/conversations/chat/agents", "POST /agent/conversations/chat/channel-messages":
            answer(url, 200, "{}")
        default:
            answer(url, 404, "{}")
        }
    }
    private static func read(_ stream: InputStream) -> Data {
        var data = Data()
        var buffer = [UInt8](repeating: 0, count: 4096)
        stream.open()
        while stream.hasBytesAvailable {
            let n = stream.read(&buffer, maxLength: buffer.count)
            if n <= 0 { break }
            data.append(buffer, count: n)
        }
        stream.close()
        return data
    }
    private func answer(_ url: URL, _ status: Int, _ body: String, _ type: String = "application/json") {
        client?.urlProtocol(self, didReceive: HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1",
                                                               headerFields: ["Content-Type": type])!,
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

/// Both routes that start a turn announce the card, and each screen reads and answers its own
/// pauses on the routes the server has (MEP-1787). `TurnPauseTests` covers the rules themselves.
@main
enum TurnPauseLiveTests {
    @MainActor
    static func main() async {
        URLProtocol.registerClass(Backend.self)
        method_exchangeImplementations(
            class_getClassMethod(URLSessionConfiguration.self, NSSelectorFromString("defaultSessionConfiguration"))!,
            class_getClassMethod(URLSessionConfiguration.self, #selector(URLSessionConfiguration.stubbedDefault))!
        )
        LaunchCache.clear()

        // A Task: its run announces the card, and the frame brings the pause the server holds.
        let task = ChatSession(token: "token", teamId: "team", sessionId: "task")
        await task.load()
        await eventually("The paused turn has no card") { task.turnPause.items.map(\.id) == ["p1"] }
        check(announced(in: "POST /agent/chat"), "POST /agent/chat does not announce the card")
        check(Backend.seen.contains { $0.request == "GET /agent/conversations/task/mexerica-turn-pause" && $0.query == "teamId=team" },
              "The pause is read without its team")

        // A chat: opened, it reads its Bots' pauses; the answer goes to the Bot's session.
        let chat = ChannelSession(token: "token", teamId: "team", channelId: "chat", title: "Chat")
        let poll = Task { await chat.poll() }
        await eventually("The chat has no card") { chat.turnPauses.items.map(\.sessionId) == ["bot"] }
        poll.cancel()
        chat.send(ComposerSubmission(text: "Hello", attachments: []))
        await eventually("The post never went out") { Backend.count("POST /agent/conversations/chat/channel-messages") == 1 }
        check(announced(in: "POST /agent/conversations/chat/channel-messages"), "A chat's post does not announce the card")

        let words: [Int: String?] = [200: nil, 409: TurnPauseResult.settled.failure, 410: TurnPauseResult.expired.failure,
                                     404: TurnPauseResult.gone.failure, 403: TurnPauseResult.refused.failure, 500: TurnPauseResult.failed.failure]
        for (status, text) in words {
            Backend.status = status
            await chat.turnPauses.read()
            Backend.forget()
            await chat.turnPauses.answer(chat.turnPauses.items[0], .continue)
            let sent = Backend.seen.first { $0.request == "POST /agent/conversations/bot/mexerica-turn-pause/p2/continue" }
            check(sent?.query == "teamId=team" && sent?.body.isEmpty == true, "\(status): sent \(Backend.seen.map(\.request))")
            check(chat.turnPauses.outcome?.text == text, "\(status): says \(chat.turnPauses.outcome?.text ?? "nothing")")
            check(Backend.count("GET /agent/conversations/chat/mexerica-turn-pauses") == 1, "\(status): not read again")
        }
        Backend.status = 200
        await chat.turnPauses.answer(chat.turnPauses.items[0], .reassign, to: .init(sessionId: "leo", title: "Leo"))
        check(Backend.seen.last { $0.request.hasSuffix("/reassign") }?.body["targetSessionId"] as? String == "leo", "Reassign does not say to whom")

        // The announcement is kept for five minutes, a 404 as well.
        Backend.forget()
        _ = await AgentChatAPI.turnPauseCapabilities(token: "token", teamId: "team")
        check(Backend.seen.isEmpty, "The capabilities are read again at once")
        Backend.capabilities = (404, "{}")
        let later = await AgentChatAPI.turnPauseCapabilities(token: "token", teamId: "team", now: .now.addingTimeInterval(301))
        check(later == .off && Backend.seen.count == 1, "A server that went back keeps the card on")
        AgentChatAPI.forgetTurnPauseCapabilities()
        await chat.turnPauses.read()
        check(chat.turnPauses.items.isEmpty, "An old server's chat shows a card")
        Backend.forget()
        await chat.turnPauses.read()
        check(Backend.seen.isEmpty, "An old server is asked again: \(Backend.seen.map(\.request))")

        LaunchCache.clear()
        print("TurnPauseLiveTests passed")
    }

    private static func announced(in request: String) -> Bool {
        let body = Backend.seen.last { $0.request == request }?.body
        return (body?["clientCapabilities"] as? [String: Any])?["turnPause"] as? Bool == true
    }
}
