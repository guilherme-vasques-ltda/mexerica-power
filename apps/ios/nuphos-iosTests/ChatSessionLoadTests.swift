import Foundation
import XCTest
@testable import nuphos_ios

final class ChatSessionLoadTests: XCTestCase {
    @MainActor
    func testCancelledFirstReadDoesNotPoisonTheBotSession() async {
        let chat = makeBot()
        URLProtocol.registerClass(BotDetail.self)
        defer { URLProtocol.unregisterClass(BotDetail.self) }

        BotDetail.set(.cancelled)
        await chat.load()
        XCTAssertFalse(chat.loaded)
        XCTAssertNil(chat.loadError)
        XCTAssertFalse(chat.ownsChat)

        BotDetail.set(.success)
        await chat.load()
        XCTAssertTrue(chat.loaded)
        XCTAssertTrue(chat.isBot)
        XCTAssertTrue(chat.ownsChat)
        XCTAssertNil(chat.loadError)
    }

    @MainActor
    func testARealFirstReadFailureClearsAfterSuccessfulRevalidation() async {
        let chat = makeBot()
        URLProtocol.registerClass(BotDetail.self)
        defer { URLProtocol.unregisterClass(BotDetail.self) }

        BotDetail.set(.failed)
        await chat.load()
        XCTAssertTrue(chat.loaded)
        XCTAssertNotNil(chat.loadError)

        BotDetail.set(.success)
        await chat.revalidate()
        XCTAssertTrue(chat.ownsChat)
        XCTAssertNil(chat.loadError)
    }

    @MainActor
    private func makeBot() -> ChatSession {
        let token = UUID().uuidString
        XCTAssertTrue(NuphosAPI.rememberOrigin("https://\(BotDetail.host)", token: token))
        return ChatSession(token: token, teamId: "fixture-team", sessionId: "fixture-bot", title: "Fixture Bot", isBot: true)
    }

    private final class BotDetail: URLProtocol, @unchecked Sendable {
        enum Reply { case cancelled, failed, success }

        static let host = "bot-load.fixture.invalid"
        private static let lock = NSLock()
        nonisolated(unsafe) private static var reply = Reply.failed

        static func set(_ value: Reply) { lock.withLock { reply = value } }

        override class func canInit(with request: URLRequest) -> Bool { request.url?.host == host }
        override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

        override func startLoading() {
            guard let url = request.url else { return }
            if url.path == "/agent/conversations/fixture-bot" {
                switch Self.lock.withLock({ Self.reply }) {
                case .cancelled: client?.urlProtocol(self, didFailWithError: URLError(.cancelled))
                case .failed: send(500, #"{"error":{"message":"Synthetic failure"}}"#, url)
                case .success: send(200, #"{"avatar":"02-leonardo","isOwner":true,"readOnly":false,"messages":[]}"#, url)
                }
            } else {
                send(404, "{}", url)
            }
        }

        override func stopLoading() {}

        private func send(_ status: Int, _ body: String, _ url: URL) {
            let response = HTTPURLResponse(url: url, statusCode: status, httpVersion: nil, headerFields: nil)!
            client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
            client?.urlProtocol(self, didLoad: Data(body.utf8))
            client?.urlProtocolDidFinishLoading(self)
        }
    }
}
