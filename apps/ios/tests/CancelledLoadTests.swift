import Foundation

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

/// Holds the cancelled chat's read and answers other requests with a 500.
private nonisolated final class StubTransport: URLProtocol, @unchecked Sendable {
    private static let lock = NSLock()
    nonisolated(unsafe) private static var started = false
    static var hasStartedRead: Bool { lock.withLock { started } }

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func startLoading() {
        guard let url = request.url else { return }
        if url.path.hasSuffix("/conversations/cancelled-read") {
            Self.lock.withLock { Self.started = true }
            return
        }
        client?.urlProtocol(self, didReceive: HTTPURLResponse(url: url, statusCode: 500, httpVersion: "HTTP/1.1", headerFields: nil)!,
                            cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: Data(#"{"error":{"message":"Synthetic failure"}}"#.utf8))
        client?.urlProtocolDidFinishLoading(self)
    }
    override func stopLoading() {}
}

/// A chat's read that is cancelled (the chat closed, the app left the
/// foreground) is not a failure: it records nothing, so the next read loads (#3620).
@main
enum CancelledLoadTests {
    @MainActor
    static func main() async {
        check(URLProtocol.registerClass(StubTransport.self), "The synthetic transport did not register")
        await aCancelledReadRecordsNoFailure()
        await aFailedReadIsStillShown()
        print("Cancelled loads passed")
    }

    private static func uncachedChat(_ id: String) -> ChannelSession {
        let token = "cancelled-load-\(UUID().uuidString)"
        check(NuphosAPI.rememberOrigin("http://127.0.0.1:1", token: token), "The synthetic chat did not get a local origin")
        let chat = ChannelSession(token: token, teamId: "team", channelId: id, title: "Chat")
        check(!chat.loaded, "The synthetic chat opened from a previous read")
        return chat
    }

    @MainActor
    private static func aCancelledReadRecordsNoFailure() async {
        let chat = uncachedChat("cancelled-read")
        let read = Task { await chat.refresh() }
        let deadline = ContinuousClock.now + .seconds(5)
        while !StubTransport.hasStartedRead && ContinuousClock.now < deadline {
            try? await Task.sleep(for: .milliseconds(10))
        }
        check(StubTransport.hasStartedRead, "The synthetic chat read did not start")
        read.cancel()
        await read.value
        check(chat.loadError == nil, "A cancelled read showed \"\(chat.loadError ?? "")\"")
        check(!chat.loaded, "A cancelled read counted as loaded, so the chat would not read again")
    }

    /// The control: the same read failing for real is still reported.
    @MainActor
    private static func aFailedReadIsStillShown() async {
        let chat = uncachedChat("failed-read")
        await chat.refresh()
        check(chat.loadError == "Synthetic failure", "A failed read was not shown, got \(chat.loadError ?? "nil")")
        check(chat.loaded, "A failed read left the chat loading")
    }
}
