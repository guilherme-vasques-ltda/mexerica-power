import XCTest

/// A Bot's chat says that the latest message waits for memory on the Bot's computer.
/// An offline copy of the shared fixture only; never sends a push.
final class ChannelMemoryWaitUITests: XCTestCase {
    private var live: URL?

    override func tearDown() {
        if let live { try? FileManager.default.removeItem(at: live) }
    }

    func testAMessageThatWaitsForMemorySaysSo() throws {
        let app = try launch(reason: "machine_memory_full")
        let notice = app.staticTexts["The Agent's computer has no free memory right now. These start by themselves when there is room."].firstMatch
        XCTAssertTrue(notice.waitForExistence(timeout: 10))
        shot("memory-wait")
    }

    func testAnotherFailureIsNotAWait() throws {
        let app = try launch(reason: "usage_limit")
        XCTAssertFalse(app.staticTexts.containing(NSPredicate(format: "label CONTAINS 'no free memory'")).firstMatch.waitForExistence(timeout: 5))
    }

    /// Opens the Release notes chat, whose Bot has just failed to start on its latest message.
    private func launch(reason: String) throws -> XCUIApplication {
        let fixture = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures/bot-desktop-responses.json")
        let file = fixture.deletingLastPathComponent().appending(path: "memory-wait-\(UUID().uuidString).json")
        live = file
        var responses = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: fixture)) as? [String: Any])
        let sessionsKey = "GET /agent/conversations"
        var entry = try XCTUnwrap(responses[sessionsKey] as? [String: Any])
        var list = try XCTUnwrap(entry["body"] as? [String: Any])
        var sessions = try XCTUnwrap(list["conversations"] as? [[String: Any]])
        for i in sessions.indices where sessions[i]["sessionId"] as? String == "bot-plain" {
            sessions[i]["runtimeState"] = ["schemaVersion": 2, "epoch": "memory-wait-fixture", "revision": 1, "state": "idle", "phase": "failed",
                                           "lastOutcome": ["error": ["message": "No free memory", "data": ["reason": reason]]]]
        }
        list["conversations"] = sessions
        entry["body"] = list
        responses[sessionsKey] = entry
        let chatKey = "GET /agent/conversations/chat-bot-plain"
        var chatEntry = try XCTUnwrap(responses[chatKey] as? [String: Any])
        var chat = try XCTUnwrap(chatEntry["body"] as? [String: Any])
        var messages = try XCTUnwrap(chat["messages"] as? [[String: Any]])
        var ask = try XCTUnwrap(messages.first)
        ask["id"] = "u2"
        ask["parts"] = [["type": "text", "text": "Now check it against the changelog."]]
        var metadata = try XCTUnwrap(ask["metadata"] as? [String: Any])
        metadata["sentAt"] = "2026-11-08T09:41:00.000Z"
        ask["metadata"] = metadata
        ask["createdAt"] = "2026-11-08T09:41:00.000Z"
        messages.append(ask)
        chat["messages"] = messages
        chat["messageCount"] = messages.count
        chatEntry["body"] = chat
        responses[chatKey] = chatEntry
        try JSONSerialization.data(withJSONObject: responses).write(to: file, options: .atomic)
        let app = XCUIApplication()
        app.launchArguments = ["-preview-home", "-preview-no-push", "-page", "chats"]
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": file.path]
        app.launch()
        let row = app.staticTexts["Release notes"].firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 10))
        row.tap()
        XCTAssertTrue(app.staticTexts.containing(NSPredicate(format: "label CONTAINS 'against the changelog'")).firstMatch.waitForExistence(timeout: 10))
        return app
    }

    private func shot(_ name: String) {
        let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
