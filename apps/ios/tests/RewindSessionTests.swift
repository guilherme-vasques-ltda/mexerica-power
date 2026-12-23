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

/// A backend with one conversation of four messages, which a rewind to the second one cuts in half.
private final class RewindJobBackend: URLProtocol, @unchecked Sendable {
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
        } else if url.path.hasSuffix("/conversations/nuphos") || url.path.hasSuffix("/conversations/codex") {
            let tail = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first { $0.name == "tail" }?.value.flatMap(Int.init) ?? 200
            reply = Self.conversation(url.lastPathComponent, tail: tail)
        }
        client?.urlProtocol(self, didReceive: HTTPURLResponse(
            url: url, statusCode: code, httpVersion: "HTTP/1.1", headerFields: ["Content-Type": "application/json"])!,
            cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: Data(reply.utf8))
        client?.urlProtocolDidFinishLoading(self)
    }
    override func stopLoading() {}

    private static func conversation(_ id: String, tail: Int) -> String {
        let all = (1...(rewound ? 2 : 4)).map { i in
            #"{"id":"m\#(i)","role":"\#(i % 2 == 1 ? "user" : "assistant")","parts":[{"type":"text","text":"Message \#(i)"}]}"#
        }
        let shown = all.suffix(tail)
        let cuts = rewound ? #","rewinds":[{"id":"r1","messageId":"m2","at":"2026-12-23T10:00:00.000Z","hidden":2}]"# : ""
        return #"{"sessionId":"\#(id)","title":"Job","isOwner":true,"canManage":true,"readOnly":false,"agentRuntime":"\#(id)","canRewind":true\#(cuts),"messagesFirstIndex":\#(all.count - shown.count),"messages":[\#(shown.joined(separator: ","))]}"#
    }
}


/// MEP-1851: a Job rewinds, comes back and follows another device, both where this app
/// keeps the transcript (`nuphos`) and where the runtime does (`codex`).
@main
enum RewindSessionTests {
    @MainActor
    static func main() async {
        URLProtocol.registerClass(RewindJobBackend.self)
        LaunchCache.clear()
        for id in ["nuphos", "codex"] {
            RewindJobBackend.rewound = false
            let session = ChatSession(token: "token", teamId: "team", sessionId: id)
            await session.load()
            check(session.messages.count == 4, "\(id): the conversation did not load")
            check(!session.rewinder.chat && session.rewinder.offers("m2") && !session.rewinder.offers("m4"), "\(id): not offered on the earlier reply only")

            RewindJobBackend.refusal = "decision_pending"
            await session.rewinder.run(.to(messageId: "m2"))
            check(session.rewinder.refusal?.reason == RewindRefused(code: "decision_pending").reason, "\(id): the refusal lost its reason")
            check(session.messages.count == 4, "\(id): a refusal changed the conversation")
            RewindJobBackend.refusal = nil

            await session.rewinder.run(.to(messageId: "m2"))
            check(session.messages.map(\.id) == ["m1", "m2"], "\(id): the messages after the cut stayed")
            check(session.rewinder.after("m2").map(\.id) == ["r1"], "\(id): nothing offers Undo")
            await session.rewinder.run(.undo(rewindId: "r1"))
            check(session.messages.count == 4, "\(id): Undo did not bring the messages back")

            // Rewound on another device, with this one open.
            let poll = Task { await session.pollWhileIdle() }
            RewindJobBackend.rewound = true
            try? await Task.sleep(for: .seconds(5))
            poll.cancel()
            check(session.messages.map(\.id) == ["m1", "m2"], "\(id): a rewind made elsewhere did not arrive")
        }
        LaunchCache.clear()
        print("rewind session passed")
    }
}
