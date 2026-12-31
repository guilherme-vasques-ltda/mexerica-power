// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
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

    /// Mexerica: a chat rewound to its start elsewhere, while this device showed only the words it kept.
    @MainActor
    func testAChatEmptiedOnTheServerReplacesTheWordsThisDeviceKept() async {
        let token = UUID().uuidString
        LaunchCache.storeChat(Data(#"{"isOwner":true,"mexericaCut":true,"messages":[{"id":"u","role":"user","parts":[{"type":"text","text":"Kept"}]}]}"#.utf8),
                              as: "fixture-bot", token: token)
        defer { LaunchCache.forgetChat("fixture-bot", token: token) }
        let chat = makeBot(token)
        URLProtocol.registerClass(BotDetail.self)
        defer { URLProtocol.unregisterClass(BotDetail.self) }
        XCTAssertEqual(chat.messages.map(\.id), ["u"])

        BotDetail.set(.failed)
        await chat.load()
        XCTAssertTrue(chat.fromDevice)

        BotDetail.set(.success)
        let poll = Task { await chat.pollWhileIdle() }
        defer { poll.cancel() }
        for _ in 0..<100 where chat.fromDevice { try? await Task.sleep(for: .milliseconds(100)) }
        XCTAssertFalse(chat.fromDevice)
        XCTAssertTrue(chat.messages.isEmpty, "the kept words would be sent back as the whole conversation")
    }

    /// A first message waiting for a paused Box is only in the queue: the chat shows no messages, and
    /// still has to pick up the turn once the Box wakes.
    @MainActor
    func testAFirstMessageWaitingInTheQueueShowsItsAnswer() async {
        let chat = makeBot()
        URLProtocol.registerClass(BotDetail.self)
        defer { URLProtocol.unregisterClass(BotDetail.self) }

        BotDetail.set(.queued)
        await chat.load()
        for _ in 0..<50 where chat.serverQueued.isEmpty { try? await Task.sleep(for: .milliseconds(100)) }
        XCTAssertEqual(chat.serverQueued.map(\.id), ["u"])
        XCTAssertFalse(chat.isNew)

        BotDetail.set(.answered)
        let poll = Task { await chat.pollWhileIdle() }
        defer { poll.cancel() }
        for _ in 0..<100 where chat.messages.isEmpty || !chat.serverQueued.isEmpty { try? await Task.sleep(for: .milliseconds(100)) }
        XCTAssertEqual(chat.messages.map(\.id), ["u", "a"])
        XCTAssertTrue(chat.serverQueued.isEmpty)
    }

    @MainActor
    private func makeBot(_ token: String = UUID().uuidString) -> ChatSession {
        XCTAssertTrue(NuphosAPI.rememberOrigin("https://\(BotDetail.host)", token: token))
        return ChatSession(token: token, teamId: "fixture-team", sessionId: "fixture-bot", title: "Fixture Bot", isBot: true)
    }

    private final class BotDetail: URLProtocol, @unchecked Sendable {
        enum Reply { case cancelled, failed, success, queued, answered }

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
                case .queued: send(200, #"{"agentRuntime":"claude-code","isOwner":true,"readOnly":false,"messages":[]}"#, url)
                case .answered: send(200, #"{"agentRuntime":"claude-code","isOwner":true,"readOnly":false,"messageCount":2,"transcriptUpdatedAt":"2026-12-31T09:00:05.000Z","messages":[{"id":"u","role":"user","parts":[{"type":"text","text":"Wake up"}]},{"id":"a","role":"assistant","parts":[{"type":"text","text":"Awake"}]}]}"#, url)
                }
            } else if url.path == "/agent/conversations/fixture-bot/queue" {
                let waits = Self.lock.withLock { Self.reply } == .queued
                send(200, waits ? #"{"messages":[{"id":"u","mine":true,"text":"Wake up"}]}"# : #"{"messages":[]}"#, url)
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
