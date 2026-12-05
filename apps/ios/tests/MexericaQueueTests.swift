import Foundation

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

/// Answers as the test sets it: per-route answers first, then the queue, then the capabilities' status and body.
private final class QueueBackend: URLProtocol, @unchecked Sendable {
    nonisolated(unsafe) static var status = 404
    nonisolated(unsafe) static var body = ""
    nonisolated(unsafe) static var offline = false
    nonisolated(unsafe) static var requests: [String] = []
    nonisolated(unsafe) static var queueBody = #"{"messages":[]}"#
    /// Answers for routes ending in a given suffix, ahead of the defaults.
    nonisolated(unsafe) static var routes: [String: (Int, String)] = [:]
    nonisolated(unsafe) static var bodies: [String] = []
    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func startLoading() {
        guard let url = request.url else { return }
        Self.requests.append("\(request.httpMethod ?? "GET") \(url.path)")
        Self.bodies.append(request.httpBodyStream.map(Self.read) ?? request.httpBody.map { String(decoding: $0, as: UTF8.self) } ?? "")
        if Self.offline {
            client?.urlProtocol(self, didFailWithError: URLError(.notConnectedToInternet))
            return
        }
        let route = Self.routes.first { url.path.hasSuffix($0.key) }?.value
        let (status, body) = route ?? (url.path.hasSuffix("/queue") ? (200, Self.queueBody) : (Self.status, Self.body))
        client?.urlProtocol(self, didReceive: HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: nil)!,
                            cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: Data(body.utf8))
        client?.urlProtocolDidFinishLoading(self)
    }
    override func stopLoading() {}

    private static func read(_ stream: InputStream) -> String {
        stream.open()
        defer { stream.close() }
        var data = Data()
        var buffer = [UInt8](repeating: 0, count: 4096)
        while stream.hasBytesAvailable {
            let count = stream.read(&buffer, maxLength: buffer.count)
            guard count > 0 else { break }
            data.append(buffer, count: count)
        }
        return String(decoding: data, as: UTF8.self)
    }
}

private func capabilities(_ json: String) -> MexericaQueueCapabilities {
    MexericaQueueCapabilities.decode(Data(json.utf8))
}

/// The app asks the server before using the Mexerica queue (MEP-162): an older
/// server, or one it cannot read, leaves the queue as it always was.
@main
enum MexericaQueueTests {
    @MainActor
    static func main() async {
        URLProtocol.registerClass(QueueBackend.self)
        readsOnlyWhatTheServerAnnounces()
        await anOldServerTurnsEverythingOff()
        await anUnreachableServerTurnsEverythingOff()
        await anAnnouncementIsKeptForFiveMinutes()
        await anOldServerQueueReadsAsToday()
        readsWhetherReorderIsOn()
        await aReorderShowsTheServersOrder()
        await sendNowOnlyWhenTheWholeMessageIsHeld()
        await reorderAloneTakesTheStrip()
        await editOnlyWhenTheWholeMessageComesBack()
        print("Mexerica queue passed")
    }

    private static func readsOnlyWhatTheServerAnnounces() {
        check(capabilities("{}") == .off, "an empty answer is everything off")
        check(capabilities("not json") == .off, "an unreadable answer is everything off")
        check(capabilities("[true]") == .off, "an answer that is not an object is everything off")
        check(capabilities(#"{"queueFirst":"yes"}"#) == .off, "only true turns a feature on")
        check(capabilities(#"{"queueFirst":true}"#).queueFirst, "queue first is read")
        check(capabilities(#"{"queueFirst":true,"somethingNew":true}"#) == capabilities(#"{"queueFirst":true}"#), "unknown keys are ignored")
    }

    @MainActor
    private static func anOldServerTurnsEverythingOff() async {
        AgentChatAPI.forgetMexericaQueueCapabilities()
        QueueBackend.offline = false
        QueueBackend.status = 404
        QueueBackend.body = #"{"error":{"code":"not_found","message":"Not found"}}"#
        check(await AgentChatAPI.mexericaQueueCapabilities(token: "token", teamId: "team") == .off, "a 404 is everything off")
        QueueBackend.status = 500
        QueueBackend.body = "oops"
        AgentChatAPI.forgetMexericaQueueCapabilities()
        check(await AgentChatAPI.mexericaQueueCapabilities(token: "token", teamId: "team") == .off, "a server error is everything off")
        QueueBackend.status = 200
        QueueBackend.body = "<html>"
        AgentChatAPI.forgetMexericaQueueCapabilities()
        check(await AgentChatAPI.mexericaQueueCapabilities(token: "token", teamId: "team") == .off, "an unreadable body is everything off")
    }

    @MainActor
    private static func anUnreachableServerTurnsEverythingOff() async {
        AgentChatAPI.forgetMexericaQueueCapabilities()
        QueueBackend.offline = true
        check(await AgentChatAPI.mexericaQueueCapabilities(token: "token", teamId: "team") == .off, "a network error is everything off")
        QueueBackend.offline = false
        QueueBackend.status = 200
        QueueBackend.body = #"{"queueFirst":true}"#
        check(await AgentChatAPI.mexericaQueueCapabilities(token: "token", teamId: "team").queueFirst,
              "a network error is not kept: the next read asks again")
    }

    @MainActor
    private static func anAnnouncementIsKeptForFiveMinutes() async {
        AgentChatAPI.forgetMexericaQueueCapabilities()
        QueueBackend.status = 200
        QueueBackend.body = #"{"queueFirst":true}"#
        let start = Date(timeIntervalSince1970: 1_800_000_000)
        _ = await AgentChatAPI.mexericaQueueCapabilities(token: "token", teamId: "team", now: start)
        QueueBackend.requests = []
        QueueBackend.status = 404
        let soon = await AgentChatAPI.mexericaQueueCapabilities(token: "token", teamId: "team", now: start.addingTimeInterval(299))
        check(soon.queueFirst && QueueBackend.requests.isEmpty, "the announcement is kept for five minutes")
        let later = await AgentChatAPI.mexericaQueueCapabilities(token: "token", teamId: "team", now: start.addingTimeInterval(301))
        check(later == .off && QueueBackend.requests.count == 1 && QueueBackend.requests[0].hasSuffix("/agent/mexerica-queue/capabilities"),
              "after five minutes the server is asked again")
    }

    private static func readsWhetherReorderIsOn() {
        check(capabilities(#"{"queueReorder":true}"#).queueReorder, "reorder is read on its own")
        check(!capabilities("{}").queueReorder && !capabilities(#"{"queueFirst":true}"#).queueReorder, "reorder is off unless announced")
    }

    @MainActor
    private static func aReorderShowsTheServersOrder() async {
        AgentChatAPI.forgetMexericaQueueCapabilities()
        QueueBackend.offline = false
        QueueBackend.status = 404
        QueueBackend.body = ""
        QueueBackend.queueBody = #"{"messages":[{"id":"a","mine":true,"text":"A"},{"id":"b","mine":true,"text":"B"},{"id":"c","mine":true,"text":"C"}]}"#
        let queue = MexericaQueue(token: "token", teamId: "team", sessionId: "chat")
        let read = (try? await queue.read())?.messages ?? []
        QueueBackend.requests = []
        await queue.reorder(["c", "a", "b"])
        check(queue.order == nil && !QueueBackend.requests.contains { $0.contains("mexerica-queue/order") }, "an older server is never asked to reorder")

        AgentChatAPI.forgetMexericaQueueCapabilities()
        QueueBackend.status = 200
        QueueBackend.body = #"{"queueReorder":true}"#
        _ = try? await queue.read()
        check(queue.arranged(read).map(\.id) == ["a", "b", "c"], "without a reorder the queue shows as read")

        // The message being delivered keeps its place: the answer, not the request, is drawn.
        QueueBackend.routes = ["/mexerica-queue/order": (200, #"{"ok":true,"ids":["a","c","b"]}"#)]
        QueueBackend.bodies = []
        await queue.reorder(["c", "a", "b"])
        check(QueueBackend.requests.last?.hasPrefix("POST ") == true && QueueBackend.bodies.last == #"{"ids":["c","a","b"]}"#,
              "the new order is sent: \(QueueBackend.bodies)")
        check(queue.order == ["a", "c", "b"] && queue.arranged(read).map(\.id) == ["a", "c", "b"], "the server's answer is shown")
        _ = try? await queue.read()
        check(queue.order == nil, "the next read of the queue takes over")

        QueueBackend.routes = ["/mexerica-queue/order": (503, #"{"error":{"code":"message_queue_unavailable"}}"#)]
        await queue.reorder(["c", "b", "a"])
        check(queue.order == nil && queue.arranged(read).map(\.id) == ["a", "b", "c"], "a failed reorder goes back to the queue as read")
        check(queue.notice == "Couldn't reorder the queue.", "a failed reorder says so")
        QueueBackend.routes = [:]
    }

    /// Steering hands the runtime text alone, so "Send now" is offered only for a message the
    /// app queued with text alone and the queue did not cut short; any other stays in the queue.
    @MainActor
    private static func sendNowOnlyWhenTheWholeMessageIsHeld() async {
        AgentChatAPI.forgetMexericaQueueCapabilities()
        QueueBackend.offline = false
        QueueBackend.status = 200
        QueueBackend.body = #"{"queueFirst":true}"#
        let long = String(repeating: "x", count: 5000)
        let cut = String(long.prefix(4000))
        QueueBackend.queueBody = """
            {"messages":[{"id":"short","mine":true,"text":"Next"},{"id":"photo","mine":true,"text":"With a photo"},\
            {"id":"long","mine":true,"text":"\(cut)"},{"id":"elsewhere","mine":true,"text":"From another device"},\
            {"id":"fileOnly","mine":true,"text":""}]}
            """
        let queue = MexericaQueue(token: "token", teamId: "team", sessionId: "chat")
        queue.noteQueued("short", attachments: false)
        queue.noteQueued("photo", attachments: true)
        queue.noteQueued("long", attachments: false)
        queue.noteQueued("fileOnly", attachments: true)
        let read = (try? await queue.read())?.messages ?? []
        let offered = read.filter(queue.canSendNow).map(\.id)
        check(read.count == 5, "the queue reads every message")
        check(offered == ["short"], "only the short text-only message offers Send now, got \(offered)")
        check(!queue.canSendNow(.init(id: "long", mine: true, text: long)), "a text the queue cuts never offers Send now")
        queue.noteQueued("short", attachments: true)
        check(!queue.canSendNow(read[0]), "a message noted with attachments stops offering Send now")
        QueueBackend.queueBody = #"{"messages":[]}"#
    }

    /// A server that announces reorder alone still gets this app's strip, with reorder on
    /// and "Send now" steering as the inherited strip does, without the queue-first warning.
    @MainActor
    private static func reorderAloneTakesTheStrip() async {
        AgentChatAPI.forgetMexericaQueueCapabilities()
        QueueBackend.offline = false
        QueueBackend.status = 200
        QueueBackend.body = #"{"queueReorder":true}"#
        QueueBackend.queueBody = #"{"messages":[{"id":"a","mine":true,"text":"A"},{"id":"b","mine":true,"text":"B"}]}"#
        let queue = MexericaQueue(token: "token", teamId: "team", sessionId: "chat")
        check(!queue.ownsStrip, "nothing is announced before the queue is read")
        _ = try? await queue.read()
        check(queue.ownsStrip, "reorder alone takes the strip")
        check(queue.capabilities.queueReorder && !queue.queueFirst, "reorder is on and the queue-first warning is off")

        AgentChatAPI.forgetMexericaQueueCapabilities()
        QueueBackend.body = #"{"queueFirst":true}"#
        _ = try? await queue.read()
        check(queue.ownsStrip && !queue.capabilities.queueReorder, "queue first alone takes the strip without reorder")

        AgentChatAPI.forgetMexericaQueueCapabilities()
        QueueBackend.body = "{}"
        _ = try? await queue.read()
        check(!queue.ownsStrip, "with nothing announced the inherited strip stays")
        QueueBackend.queueBody = #"{"messages":[]}"#
    }

    /// Editing deletes the queued message and gives back only its text, so a message with
    /// attachments, cut short by the queue or queued elsewhere is never offered for editing.
    @MainActor
    private static func editOnlyWhenTheWholeMessageComesBack() async {
        AgentChatAPI.forgetMexericaQueueCapabilities()
        QueueBackend.offline = false
        QueueBackend.status = 200
        QueueBackend.body = #"{"queueFirst":true}"#
        let cut = String(repeating: "y", count: 4000)
        QueueBackend.queueBody = """
            {"messages":[{"id":"short","mine":true,"text":"Next"},{"id":"photo","mine":true,"text":"Caption"},\
            {"id":"long","mine":true,"text":"\(cut)"},{"id":"elsewhere","mine":true,"text":"From another device"}]}
            """
        let queue = MexericaQueue(token: "token", teamId: "team", sessionId: "chat")
        queue.noteQueued("short", attachments: false)
        queue.noteQueued("photo", attachments: true)
        queue.noteQueued("long", attachments: false)
        let read = (try? await queue.read())?.messages ?? []
        let editable = read.filter(queue.canEdit).map(\.id)
        check(read.count == 4, "the queue reads every message")
        check(editable == ["short"], "only the short text-only message queued here offers Edit, got \(editable)")
        QueueBackend.queueBody = #"{"messages":[]}"#
    }

    /// A chat on an older server reads its queue as before, with nothing queued first.
    @MainActor
    private static func anOldServerQueueReadsAsToday() async {
        AgentChatAPI.forgetMexericaQueueCapabilities()
        QueueBackend.offline = false
        QueueBackend.status = 404
        QueueBackend.body = ""
        QueueBackend.queueBody = #"{"messages":[{"id":"q1","mine":true,"text":"Next"}]}"#
        let queue = MexericaQueue(token: "token", teamId: "team", sessionId: "chat")
        let read = try? await queue.read()
        check(read?.messages.map(\.id) == ["q1"], "the queue reads as before")
        check(!queue.queueFirst, "without the announcement nothing is queued first")

        AgentChatAPI.forgetMexericaQueueCapabilities()
        QueueBackend.status = 200
        QueueBackend.body = #"{"queueFirst":true}"#
        _ = try? await queue.read()
        check(queue.queueFirst, "an announcing server's queue runs first")
        QueueBackend.queueBody = #"{"messages":[]}"#
    }
}
