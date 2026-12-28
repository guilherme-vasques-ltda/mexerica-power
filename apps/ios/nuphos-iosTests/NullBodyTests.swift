// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import Foundation
import XCTest
@testable import nuphos_ios

/// The server tells a null field from a missing one, so a cleared value is sent as null.
final class NullBodyTests: XCTestCase {
    @MainActor
    func testTurningABotIntoATaskSendsANullAvatar() async throws {
        let body = try await sent { token in
            try await AgentChatAPI.setBot(false, token: token, teamId: "t1", sessionId: "s1")
        }
        XCTAssertEqual(body, ["avatar": .null])
    }

    @MainActor
    func testAVoteIsSentAndTakenBackWithNull() async throws {
        let up = try await sent { token in
            try await AgentChatAPI.feedback(token: token, teamId: "t1", sessionId: "s1", messageId: "m1", rating: "up")
        }
        XCTAssertEqual(up, ["rating": .string("up"), "teamId": .string("t1")])
        let cleared = try await sent { token in
            try await AgentChatAPI.feedback(token: token, teamId: "t1", sessionId: "s1", messageId: "m1", rating: nil)
        }
        XCTAssertEqual(cleared, ["rating": .null, "teamId": .string("t1")])
    }

    /// The JSON body of the one request `call` makes.
    @MainActor
    private func sent(_ call: (String) async throws -> Void) async throws -> [String: JSONValue] {
        let token = UUID().uuidString
        XCTAssertTrue(NuphosAPI.rememberOrigin("https://\(Backend.host)", token: token))
        URLProtocol.registerClass(Backend.self)
        defer { URLProtocol.unregisterClass(Backend.self) }
        Backend.body = Data()
        try await call(token)
        return try JSONDecoder().decode([String: JSONValue].self, from: Backend.body)
    }

    private final class Backend: URLProtocol, @unchecked Sendable {
        nonisolated static let host = "null-body.fixture.invalid"
        nonisolated(unsafe) static var body = Data()

        override class func canInit(with request: URLRequest) -> Bool { request.url?.host == host }
        override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

        override func startLoading() {
            guard let url = request.url else { return }
            if let stream = request.httpBodyStream {
                stream.open()
                var buffer = [UInt8](repeating: 0, count: 4096)
                while stream.hasBytesAvailable {
                    let count = stream.read(&buffer, maxLength: buffer.count)
                    if count <= 0 { break }
                    Self.body.append(buffer, count: count)
                }
            }
            client?.urlProtocol(self, didReceive: HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: nil)!,
                                cacheStoragePolicy: .notAllowed)
            client?.urlProtocol(self, didLoad: Data("{}".utf8))
            client?.urlProtocolDidFinishLoading(self)
        }

        override func stopLoading() {}
    }
}
