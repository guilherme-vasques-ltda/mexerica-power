import XCTest

/// Without internet, a chat opens on its words and one of a reserved Bot says it needs a connection.
/// Offline fixtures, no backend.
final class KeptChatsUITests: XCTestCase {
    private let fixtures = URL(filePath: #filePath)
        .deletingLastPathComponent().deletingLastPathComponent()
        .appending(path: "tests/fixtures")
    private lazy var live = fixtures.appending(path: "kept-chats-live-\(UUID().uuidString).json")
    private let run = UUID().uuidString
    private let app = XCUIApplication()
    private let phrase = "This conversation needs a connection to open."

    override func setUp() { continueAfterFailure = false }
    override func tearDown() { try? FileManager.default.removeItem(at: live) }

    func testAReservedBotNeedsAConnectionAndTheOthersOpen() throws {
        var online = try XCTUnwrap(JSONSerialization.jsonObject(
            with: Data(contentsOf: fixtures.appending(path: "channel-responses.json"))) as? [String: Any])
        let list = "GET /agent/conversations?kind=channel"
        var entry = try XCTUnwrap(online[list] as? [String: Any])
        var body = try XCTUnwrap(entry["body"] as? [String: Any])
        body["conversations"] = try XCTUnwrap(body["conversations"] as? [[String: Any]]).map { row in
            guard row["sessionId"] as? String == "chat-design" else { return row }
            return row.merging(["reservedFromBots": true, "lastMessage": ["text": "Reserved words"]]) { $1 }
        }
        entry["body"] = body
        online[list] = entry

        try launch(online)
        open("release-planning")
        XCTAssertTrue(app.collectionViews["chat.transcript"].cells.firstMatch.waitForExistence(timeout: 10), "The chat did not load")
        XCTAssertFalse(app.staticTexts["chat.kept.note"].exists)
        app.terminate()

        let offline = online.mapValues { value -> Any in (value as? [String: Any])?.merging(["offline": true]) { $1 } ?? value }
        try launch(offline)
        open("release-planning")
        XCTAssertTrue(app.collectionViews["chat.transcript"].cells.firstMatch.waitForExistence(timeout: 5), "The kept chat did not open")
        XCTAssertTrue(app.staticTexts["chat.kept.note"].waitForExistence(timeout: 10), "Nothing says that files are missing")
        shot("kept-chat-offline")
        app.terminate()

        try launch(offline)
        XCTAssertTrue(app.staticTexts["design-review"].firstMatch.waitForExistence(timeout: 15))
        XCTAssertFalse(app.staticTexts["Reserved words"].exists, "The words of a reserved Bot were kept")
        shot("list-offline")
        open("design-review")
        XCTAssertTrue(app.staticTexts[phrase].waitForExistence(timeout: 10), "Nothing says that it needs a connection")
        shot("reserved-offline")
        try JSONSerialization.data(withJSONObject: online).write(to: live)
        let gone = XCTNSPredicateExpectation(predicate: NSPredicate(format: "exists == false"), object: app.staticTexts[phrase])
        XCTAssertEqual(XCTWaiter().wait(for: [gone], timeout: 20), .completed, "It did not open when the connection came back")
        shot("reserved-back-online")
    }

    private func launch(_ responses: [String: Any]) throws {
        try JSONSerialization.data(withJSONObject: responses).write(to: live)
        app.launchArguments = ["-preview-home", "-preview-no-push"]
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": live.path, "NUPHOS_PREVIEW_LAUNCH_CACHE": run]
        app.launch()
    }

    private func open(_ title: String) {
        let row = app.staticTexts[title].firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 15), "\(title) is not in the list")
        row.tap()
    }

    private func shot(_ name: String) {
        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
