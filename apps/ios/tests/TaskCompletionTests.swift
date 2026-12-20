import Foundation

nonisolated(unsafe) private var supportsCompletion = false
nonisolated(unsafe) private var methods: [String] = []
nonisolated(unsafe) private var queries: [[URLQueryItem]] = []

private final class TaskCompletionBackend: URLProtocol, @unchecked Sendable {
    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        guard let url = request.url else { return }
        methods.append(request.httpMethod ?? "GET")
        queries.append(URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? [])
        let json = if url.path.hasSuffix("/auth/me") {
            supportsCompletion ? #"{"automaticTaskCompletion":false}"# : #"{"name":"Member"}"#
        } else {
            #"{"lifecycle":{"automaticCompletion":{"completedAt":null,"never":true}}}"#
        }
        client?.urlProtocol(self, didReceive: HTTPURLResponse(url: url, statusCode: 200, httpVersion: nil, headerFields: nil)!, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: Data(json.utf8))
        client?.urlProtocolDidFinishLoading(self)
    }

    override func stopLoading() {}
}

@main
struct TaskCompletionTests {
    @MainActor
    static func main() async throws {
        URLProtocol.registerClass(TaskCompletionBackend.self)
        defer { URLProtocol.unregisterClass(TaskCompletionBackend.self) }
        let old = try await MexericaTaskCompletionAPI.setEnabled(true, token: "fixture")
        let unsupported = try await MexericaTaskCompletionAPI.change(
            .never, token: "fixture", teamId: "team", sessionId: "task")
        precondition(!old.supported && unsupported == nil && methods == ["GET", "GET"])

        supportsCompletion = true
        let changed = try await MexericaTaskCompletionAPI.change(
            .never, token: "fixture", teamId: "team", sessionId: "task")
        precondition(changed?.automaticCompletion?.never == true && methods == ["GET", "GET", "GET", "PUT"])
        precondition(queries.allSatisfy { $0.contains(URLQueryItem(name: "taskCompletion", value: "true")) })
        print("Task completion contract passed")
    }
}
