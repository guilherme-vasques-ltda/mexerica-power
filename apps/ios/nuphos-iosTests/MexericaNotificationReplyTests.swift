import Foundation
import Testing
@testable import nuphos_ios

/// A reply typed in a notification ends, sent or not, while the app can still say so. Invented data.
@Suite(.serialized) enum MexericaNotificationReplyTests {
    /// Answers this suite's replies with `status`, or never when it is nil.
    nonisolated private final class Backend: URLProtocol, @unchecked Sendable {
        nonisolated(unsafe) static var status: Int?
        override class func canInit(with request: URLRequest) -> Bool {
            request.url?.path.hasSuffix("/agent/chat") == true
                && request.value(forHTTPHeaderField: "authorization") == "Bearer notification-reply-test"
        }
        override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
        override func startLoading() {
            guard let status = Self.status, let url = request.url,
                  let response = HTTPURLResponse(url: url, statusCode: status, httpVersion: nil, headerFields: nil) else { return }
            client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
            client?.urlProtocol(self, didLoad: Data("data: {}\n\n".utf8))
            client?.urlProtocolDidFinishLoading(self)
        }
        override func stopLoading() {}
    }

    @MainActor private static func reply(answered status: Int?, within limit: Duration) async throws {
        Backend.status = status
        URLProtocol.registerClass(Backend.self)
        defer { URLProtocol.unregisterClass(Backend.self) }
        try await AgentChatAPI.reply(
            token: "notification-reply-test", teamId: "team", sessionId: "chat", text: "On my way", within: limit)
    }

    @Test(.timeLimit(.minutes(1))) @MainActor static func aReplyThatGetsNoAnswerGivesUpInTime() async {
        let start = ContinuousClock.now
        await #expect { try await reply(answered: nil, within: .milliseconds(200)) } throws: {
            ($0 as? URLError)?.code == .timedOut
        }
        #expect(ContinuousClock.now - start < .seconds(20))
    }

    @Test(.timeLimit(.minutes(1))) @MainActor static func anAcceptedReplyIsSent() async throws {
        try await reply(answered: 200, within: .seconds(25))
    }

    @Test(.timeLimit(.minutes(1))) @MainActor static func aRefusedReplyIsNotSent() async {
        await #expect(throws: NuphosAPI.Failure.self) { try await reply(answered: 403, within: .seconds(25)) }
    }
}
