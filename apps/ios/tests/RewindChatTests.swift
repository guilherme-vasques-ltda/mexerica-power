import Foundation

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

/// A backend with one conversation of four messages, which a rewind to the second one cuts in half.
private final class RewindBackend: URLProtocol, @unchecked Sendable {
    private static let lock = NSLock()
    nonisolated(unsafe) private static var _rewound = false
    nonisolated(unsafe) private static var _refusal: String?
    nonisolated(unsafe) private static var _sent: [String] = []
    static var rewound: Bool { get { lock.withLock { _rewound } } set { lock.withLock { _rewound = newValue } } }
    static var refusal: String? { get { lock.withLock { _refusal } } set { lock.withLock { _refusal = newValue } } }
    static var sent: [String] { lock.withLock { _sent } }

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func startLoading() {
        guard let url = request.url else { return }
        var data = request.httpBody ?? Data()
        if let stream = request.httpBodyStream {
            stream.open()
            var buffer = [UInt8](repeating: 0, count: 4096)
            while stream.hasBytesAvailable {
                let count = stream.read(&buffer, maxLength: buffer.count)
                if count <= 0 { break }
                data.append(buffer, count: count)
            }
            stream.close()
        }
        let body = (try? JSONSerialization.jsonObject(with: data)) as? [String: String] ?? [:]
        var code = 200
        var reply = "{}"
        if request.httpMethod == "POST", url.path.contains("/rewind") {
            let undo = url.path.hasSuffix("/rewind/undo")
            Self.lock.withLock { Self._sent.append("\(undo ? "undo" : "rewind") \(body["messageId"] ?? body["rewindId"] ?? "") \(body["teamId"] ?? "")") }
            if let refusal = Self.refusal {
                code = 409
                reply = #"{"error":{"code":"\#(refusal)","message":"raw"}}"#
            } else {
                Self.rewound = !undo
                reply = #"{"rewinds":[]}"#
            }
        } else if url.path.hasSuffix("/agents") {
            reply = #"{"agents":[]}"#
        } else if url.path.hasSuffix("/conversations/chat") {
            let tail = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first { $0.name == "tail" }?.value.flatMap(Int.init) ?? 200
            reply = Self.conversation(tail: tail)
        }
        client?.urlProtocol(self, didReceive: HTTPURLResponse(
            url: url, statusCode: code, httpVersion: "HTTP/1.1", headerFields: ["Content-Type": "application/json"])!,
            cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: Data(reply.utf8))
        client?.urlProtocolDidFinishLoading(self)
    }
    override func stopLoading() {}

    private static func conversation(tail: Int) -> String {
        let all = (1...(rewound ? 2 : 4)).map { i in
            let sender = i % 2 == 1 ? #""type":"user","id":"me","displayName":"Me""# : #""type":"agent","id":"bot","displayName":"Bot""#
            return #"{"id":"m\#(i)","role":"user","metadata":{"version":1,"sender":{\#(sender)}},"parts":[{"type":"text","text":"Post \#(i)"}]}"#
        }
        let cuts = rewound ? #","rewinds":[{"id":"r1","messageId":"m2","at":"2026-12-23T10:00:00.000Z","hidden":2}]"# : ""
        return #"{"kind":"channel","canRewind":true\#(cuts),"messageCount":\#(all.count),"messages":[\#(all.suffix(tail).joined(separator: ","))]}"#
    }
}

/// MEP-1851: the owner's chat with a Bot rewinds, comes back, follows another device and keeps still when refused.
@main
enum RewindChatTests {
    @MainActor
    static func main() async {
        URLProtocol.registerClass(RewindBackend.self)
        let chat = ChannelSession(token: "token", teamId: "team", channelId: "chat", title: "Bot")
        chat.viewerId = "me"
        await chat.refresh(force: true)
        check(chat.posts.map(\.id) == ["m1", "m2", "m3", "m4"], "The chat did not load")
        check(chat.rewinder.chat && chat.rewinder.offers("m2") && !chat.rewinder.offers("m4"), "Not offered on the earlier post only")
        chat.botWorking = true
        chat.rewinder.ask("m2")
        check(chat.rewinder.asking == nil, "Asked while the Bot works")
        chat.botWorking = false

        RewindBackend.refusal = "rewind_mixed"
        await chat.rewinder.run(.to(messageId: "m2"))
        check(chat.rewinder.refusal?.reason == RewindRefused(code: "rewind_mixed").reason, "The refusal lost its reason")
        check(chat.posts.count == 4, "A refusal changed the chat")
        RewindBackend.refusal = nil

        await chat.rewinder.run(.to(messageId: "m2"))
        check(chat.posts.map(\.id) == ["m1", "m2"], "The posts after the cut stayed")
        check(chat.rewinder.after("m2").map(\.id) == ["r1"], "Nothing offers Undo")
        await chat.rewinder.run(.undo(rewindId: "r1"))
        check(chat.posts.count == 4 && chat.rewinder.after("m2").isEmpty, "Undo did not bring the posts back")
        check(RewindBackend.sent == ["rewind m2 team", "rewind m2 team", "undo r1 team"], "Unexpected requests: \(RewindBackend.sent)")

        // Rewound on another device: the probe, one post long, sees it.
        RewindBackend.rewound = true
        await chat.refresh()
        check(chat.posts.map(\.id) == ["m1", "m2"], "A rewind made elsewhere did not arrive")
        print("rewind chat passed")
    }
}
