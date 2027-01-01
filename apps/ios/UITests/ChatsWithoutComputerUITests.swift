import XCTest

/// A team that shows the person no computer still lists their chats, under the card that says to
/// connect one, and a chat opens and takes a reply. There too, an Agent is picked by its bare name
/// and wears the role written for it. Offline chats fixture with no runtime listed.
final class ChatsWithoutComputerUITests: XCTestCase {
    private let live = FileManager.default.temporaryDirectory.appending(path: "no-computer-\(UUID().uuidString).json")

    override func setUp() { continueAfterFailure = false }
    override func tearDown() { try? FileManager.default.removeItem(at: live) }

    func testAChatOpensAndTakesAReplyWithNoComputer() throws {
        let fixture = URL(filePath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures/channel-responses.json")
        var responses = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: fixture)) as? [String: Any])
        responses["GET /teams/64b5f1c2e4b0a1d2c3e4f5a6/agent-runtimes"] = ["status": 200, "body": ["runtimes": []]]
        responses["GET /agent/conversations/chat-release/agents"] = ["status": 200, "body": ["agents": [[
            "sessionId": "agent-ops", "title": "Release ops", "ownerId": "507f1f77bcf86cd799439011",
            "ownerName": "Diana Prince", "mentionModes": true,
        ]]]]
        responses["GET /agent/conversations?bots=true"] = ["status": 200, "body": ["hasMore": false, "conversations": [[
            "sessionId": "agent-bills", "teamId": "64b5f1c2e4b0a1d2c3e4f5a6", "title": "Accounts", "avatar": "07-ada",
            "role": "Bills and deadlines", "isOwner": true,
            "createdAt": "2026-11-03T08:00:00.000Z", "lastActiveAt": "2026-11-03T08:00:00.000Z",
        ]]]]
        try JSONSerialization.data(withJSONObject: responses).write(to: live)
        let app = XCUIApplication()
        app.launchArguments = ["-preview-home", "-preview-no-push", "-page", "chats"]
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": live.path]
        app.launch()

        let row = app.staticTexts["release-planning"].firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 15), "The chat is hidden for want of a computer")
        XCTAssertTrue(app.staticTexts["Connect your first runtime"].waitForExistence(timeout: 10), "No card to connect a computer")
        XCTAssertTrue(app.buttons["Set up a computer"].exists, "The card has no action")
        XCTAssertTrue(app.staticTexts["Bills and deadlines"].exists, "The written role is not on the Agent's row")
        attach(app, "card-over-chats")
        row.tap()
        XCTAssertTrue(app.collectionViews["chat.transcript"].cells.firstMatch.waitForExistence(timeout: 10), "The chat did not load")

        // Home's search is a text field still on its way out; the message is written in a text view.
        let composer = app.textViews.firstMatch
        XCTAssertTrue(composer.waitForExistence(timeout: 10), "No message field")
        composer.tap()
        if app.buttons["Continue"].waitForExistence(timeout: 2) { app.buttons["Continue"].tap() }
        composer.typeText("Reply with no computer @")
        let call = app.buttons.matching(NSPredicate(format: "label CONTAINS %@", "Call · Release ops")).firstMatch
        XCTAssertTrue(call.waitForExistence(timeout: 10), "`@` does not offer the chat's Agent")
        call.tap()
        XCTAssertEqual(composer.value as? String, "Reply with no computer @Release ops ", "The picked Agent shows more than its name")
        attach(app, "plain-mention")
        let send = app.buttons["Send"].firstMatch
        XCTAssertTrue(send.isEnabled, "The reply cannot be sent")
        send.tap()
        let post = app.collectionViews["chat.transcript"].descendants(matching: .any)
            .matching(NSPredicate(format: "label CONTAINS %@", "Reply with no computer")).firstMatch
        XCTAssertTrue(post.waitForExistence(timeout: 10), "The reply never showed")
        attach(app, "reply-sent")
    }

    private func attach(_ app: XCUIApplication, _ name: String) {
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }
}
