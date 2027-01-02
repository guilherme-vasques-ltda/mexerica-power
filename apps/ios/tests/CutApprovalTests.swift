import Foundation

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

private let message = "This request is too long to show in full here, so it cannot be approved here."

/// Takes no yes to a request it sent cut, as the server does.
private final class CutBackend: URLProtocol, @unchecked Sendable {
    nonisolated(unsafe) static var open: String?
    nonisolated(unsafe) static var input = "{}"
    nonisolated(unsafe) static var posts: [String] = []
    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func startLoading() {
        guard let url = request.url else { return }
        var status = 200
        var body = #"{"ok":true}"#
        if request.httpMethod == "POST" {
            let allow = (request.httpBodyStream.map(Self.read) ?? String(decoding: request.httpBody ?? Data(), as: UTF8.self)).contains(#""allow""#)
            let client = (request.value(forHTTPHeaderField: "x-atlas-client") ?? "").split(separator: "/").first ?? ""
            Self.posts.append("\(allow ? "allow" : "reject") \(client)")
            if allow, Self.input.hasPrefix("\"") {
                status = 422
                body = #"{"error":{"code":"request_not_whole","message":"\#(message)"}}"#
            } else { Self.open = nil }
        } else if url.path.contains("/tool-approvals/") {
            body = #"{"call":{"title":"write","input":\#(Self.input)}}"#
        } else {
            let card = Self.open.map {
                #"{"waitId":"\#($0)","toolCallId":"call-\#($0)","toolName":"write","askedAt":"2027-01-02T00:00:00.000Z","status":"waiting","canAnswer":true}"#
            }
            body = #"{"isOwner":true,"approvalCards":[\#(card ?? "")]}"#
        }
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

/// An Agent's request the app shows cut: a yes is refused with the reason, and a no still counts.
@main
enum CutApprovalTests {
    @MainActor
    static func main() async {
        URLProtocol.registerClass(CutBackend.self)
        let model = ChatApprovals(server: ChatApprovalAPI(token: "fixture", teamId: "team"))
        func ask(_ id: String, _ input: String) async -> ChatApproval {
            CutBackend.input = input
            CutBackend.open = id
            await model.refresh("bot")
            check(model.list.map(\.id) == [id], "\(id) shows")
            return model.list[0]
        }
        for n in 0..<10 {
            let asked = await ask("cut\(n)", "\"" + String(repeating: "x", count: 8_000) + "…\"")
            await model.decide(asked, .once, agent: "bot")
            check(model.failures[asked.id] == message, "the reason is told: \(model.failures[asked.id] ?? "none")")
            check(model.list.map(\.id) == [asked.id] && CutBackend.open == asked.id, "the request still waits")
            await model.decide(asked, .deny, agent: "bot")
            check(model.list.isEmpty && CutBackend.open == nil, "a no still counts")
        }
        check(CutBackend.posts == (0..<10).flatMap { _ in ["allow nuphos-ios", "reject nuphos-ios"] }, "what was sent: \(CutBackend.posts)")
        CutBackend.posts = []
        for n in 0..<10 {
            let asked = await ask("whole\(n)", #"{"command":"ls"}"#)
            await model.decide(asked, .once, agent: "bot")
            check(model.list.isEmpty && model.failures.isEmpty, "a whole request is allowed as before")
        }
        check(CutBackend.posts == Array(repeating: "allow nuphos-ios", count: 10), "each yes was sent once")
        print("cut approval passed")
    }
}
