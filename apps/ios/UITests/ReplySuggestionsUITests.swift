import XCTest

/// Suggested replies (MEP-1770): in the person's chat with a Bot, choosing one only fills the message box.
/// Offline, with fictional answers.
final class ReplySuggestionsUITests: XCTestCase {
    private let route = "/mexerica-reply-suggestions"
    private let reply = "Which changes matter most?"
    private var app: XCUIApplication!

    override func setUpWithError() throws { continueAfterFailure = false }

    func testChoosingAReplyOnlyFillsTheBox() throws { try choose(dark: false) }
    func testChoosingAReplyOnlyFillsTheBoxDark() throws { try choose(dark: true) }

    func testSpaceInAnEmptyEditorInsertsTheInlineReply() throws {
        try openChat(ai: "ready")
        let first = app.buttons["replies.option.0"]
        XCTAssertTrue(first.waitForExistence(timeout: 15))
        let editor = app.textViews.firstMatch
        editor.tap()
        XCTAssertNotEqual(editor.value as? String, reply)
        editor.typeText(" ")
        let filled = app.textViews.matching(NSPredicate(format: "value == %@", reply)).firstMatch
        XCTAssertTrue(filled.waitForExistence(timeout: 5))
        XCTAssertFalse(first.exists)
        editor.typeText(" Also")
        XCTAssertEqual(editor.value as? String, reply + " Also")
    }

    func testTypingKeepsSpacesAndNeverAcceptsTheReply() throws {
        try openChat(ai: "ready")
        let first = app.buttons["replies.option.0"]
        XCTAssertTrue(first.waitForExistence(timeout: 15))
        let editor = app.textViews.firstMatch
        editor.tap()
        editor.typeText("My answer")
        XCTAssertEqual(editor.value as? String, "My answer")
        XCTAssertFalse(first.exists)
    }

    func testAnOlderServerShowsNone() throws {
        try openChat(ai: nil)
        XCTAssertFalse(app.buttons["replies.option.0"].waitForExistence(timeout: 5))
    }

    /// A dictation that ended, here refused by the server, gives the replies back without leaving the chat.
    func testRepliesComeBackAfterADictation() throws {
        XCUIApplication().resetAuthorizationStatus(for: .microphone)
        addUIInterruptionMonitor(withDescription: "Microphone") { alert in
            let allow = alert.buttons["Allow"].firstMatch
            guard allow.exists else { return false }
            allow.tap()
            return true
        }
        try openChat(ai: "ready", refusesDictation: true)
        let first = app.buttons["replies.option.0"]
        XCTAssertTrue(first.waitForExistence(timeout: 15), "The server suggests replies, yet none is shown")
        app.buttons["Voice input"].tap()
        let stop = app.buttons["Finish voice input"]
        // Touching the app answers the microphone prompt.
        for _ in 0..<5 where !(stop.waitForExistence(timeout: 3) && stop.isEnabled) { app.swipeUp() }
        XCTAssertTrue(stop.isEnabled, "Voice input never started recording")
        XCTAssertFalse(first.exists, "The replies stay during a dictation")
        stop.tap()
        let ok = app.alerts["Voice input failed"].buttons["OK"]
        XCTAssertTrue(ok.waitForExistence(timeout: 10), "The refused dictation shows no notice")
        ok.tap()
        XCTAssertTrue(first.waitForExistence(timeout: 5), "The replies stay hidden after the dictation ended")
    }

    func testSettingsExplainAPlanIsNotUsed() throws { try settings(dark: false) }
    func testSettingsExplainAPlanIsNotUsedDark() throws { try settings(dark: true) }

    private func choose(dark: Bool) throws {
        try openChat(ai: "ready", dark: dark)
        let first = app.buttons["replies.option.0"]
        XCTAssertTrue(first.waitForExistence(timeout: 15), "The server suggests replies, yet none is shown")
        XCTAssertTrue(app.buttons["replies.option.1"].exists)
        shot("replies", dark)
        first.tap()
        let box = app.textViews.matching(NSPredicate(format: "value == %@", reply)).firstMatch
        XCTAssertTrue(box.waitForExistence(timeout: 5), "The reply is not in the message box")
        XCTAssertFalse(first.exists, "The replies stay after one is chosen")
        shot("replies-chosen", dark)
    }

    private func settings(dark: Bool) throws {
        var responses = try fixture("channel-responses.json")
        responses["GET \(route)"] = ["status": 200, "body": ["version": 1, "enabled": true, "ai": "unsupported"]]
        try launch(responses, page: "agent", dark: dark)
        app.openSettings("conversation")
        let setting = app.switches["replies.setting"]
        _ = setting.waitForExistence(timeout: 5)
        for _ in 0..<12 where !(setting.exists && setting.frame.maxY < 600) { app.swipeUp(velocity: .slow) }
        XCTAssertTrue(setting.exists, "The server offers suggested replies, yet their switch is missing")
        let plan = app.staticTexts["Suggestions do not use subscription plans yet. In Mexerica on your computer, connect an AI with a key."]
        XCTAssertTrue(plan.waitForExistence(timeout: 5))
        XCTAssertFalse(app.switches["replies.personalize"].exists, "An old server has no style settings")
        shot("replies-settings", dark)
    }

    private func openChat(ai: String?, dark: Bool = false, refusesDictation: Bool = false) throws {
        var responses = try fixture("bot-desktop-responses.json")
        if refusesDictation {
            responses["POST /teams/64b5f1c2e4b0a1d2c3e4f5a6/voice-transcriptions"] =
                ["status": 402, "body": ["error": ["code": "subscription_required", "message": "Refused"]]]
        }
        let chatKey = "GET /agent/conversations/chat-bot-plain"
        var chat = try XCTUnwrap(responses[chatKey] as? [String: Any])
        var body = try XCTUnwrap(chat["body"] as? [String: Any])
        var messages = try XCTUnwrap(body["messages"] as? [[String: Any]])
        // Only a recent message is answered.
        let now = ISO8601DateFormatter().string(from: .now)
        var last = try XCTUnwrap(messages.popLast())
        var metadata = try XCTUnwrap(last["metadata"] as? [String: Any])
        metadata["sentAt"] = now
        last["metadata"] = metadata
        last["createdAt"] = now
        body["messages"] = messages + [last]
        body["botId"] = "bot-plain"
        chat["body"] = body
        responses[chatKey] = chat
        responses["\(chatKey)/agents"] = ["status": 200, "body": ["agents": [
            ["sessionId": "bot-plain", "title": "Release notes", "ownerId": "507f1f77bcf86cd799439011"],
        ]]]
        if let ai {
            responses["GET \(route)"] = ["status": 200, "body": ["version": 1, "enabled": true, "ai": ai]]
            responses["POST \(route)"] = ["status": 200, "body": [
                "version": 1, "messageId": "a1", "suggestions": [reply, "Make it shorter, please.", "Looks good. Add the bug fixes too."],
            ]]
        }
        try launch(responses, page: "chats", dark: dark)
        let row = app.staticTexts["Release notes"].firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 20))
        row.tap()
        XCTAssertTrue(app.collectionViews["chat.transcript"].cells.firstMatch.waitForExistence(timeout: 15))
    }

    private func fixture(_ name: String) throws -> [String: Any] {
        let file = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appending(path: "tests/fixtures/\(name)")
        return try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: file)) as? [String: Any])
    }

    private func launch(_ responses: [String: Any], page: String, dark: Bool) throws {
        let live = FileManager.default.temporaryDirectory.appending(path: "replies-\(UUID().uuidString).json")
        try JSONSerialization.data(withJSONObject: responses).write(to: live)
        addTeardownBlock { try? FileManager.default.removeItem(at: live) }
        app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(en)", "-AppleLocale", "en_US", "-preview-home", "-preview-no-push", "-page", page]
            + (dark ? ["-AppleInterfaceStyle", "Dark"] : [])
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": live.path]
        app.launch()
    }

    private func shot(_ name: String, _ dark: Bool) {
        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.name = dark ? "\(name)-dark" : name
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
