import XCTest

/// "Start conversations" in a Bot's details (MEP-1769): unreadable, off, on with its quiet hours, and absent on an
/// older server. Offline, in Brazilian Portuguese, with a fictional Bot.
final class BotInitiativeUITests: XCTestCase {
    private let route = "/mexerica-initiative/bots/bot-plain"
    private var app: XCUIApplication!
    private var live: URL!
    private var responses: [String: Any] = [:]

    override func setUpWithError() throws {
        continueAfterFailure = false
        live = FileManager.default.temporaryDirectory.appending(path: "bot-initiative-\(UUID().uuidString).json")
        responses = try details()
    }

    override func tearDown() { try? FileManager.default.removeItem(at: live) }

    func testCardLight() throws { try card("Light") }
    func testCardDark() throws { try card("Dark") }

    func testAnOlderServerShowsNoCard() throws {
        responses["GET \(route)"] = ["status": 404, "body": ["error": ["code": "not_found", "message": "raw"]]]
        try openDetails("Light")
        XCTAssertFalse(app.staticTexts["Puxar conversa"].waitForExistence(timeout: 5))
        XCTAssertFalse(toggle.exists)
    }

    private var toggle: XCUIElement { app.switches["bot-initiative-switch"].firstMatch }
    /// The name and the hours are one element.
    private var quiet: XCUIElement { app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@", "Horário de silêncio")).firstMatch }

    private func card(_ style: String) throws {
        responses["GET \(route)"] = ["status": 500, "body": ["error": ["code": "internal", "message": "raw"]]]
        try openDetails(style)
        let retry = app.buttons["Tentar de novo"].firstMatch
        reach(retry, "A choice that cannot be read is not said")
        XCTAssertTrue(app.staticTexts["Não foi possível carregar este ajuste."].exists)
        XCTAssertFalse(toggle.exists, "A choice that cannot be read shows as a switch")
        shot("unread", style)

        responses["GET \(route)"] = answer(enabled: false)
        try write()
        retry.tap()
        reach(toggle, "Trying again does not bring the switch")
        XCTAssertEqual(toggle.value as? String, "0")
        XCTAssertFalse(quiet.exists)
        shot("off", style)

        responses["PUT \(route)"] = answer(enabled: true)
        responses["GET \(route)"] = answer(enabled: true)
        try write()
        toggle.coordinate(withNormalizedOffset: CGVector(dx: 0.93, dy: 0.5)).tap()
        reach(quiet, "Turned on, the card does not say its quiet hours")
        XCTAssertTrue(quiet.label.contains("22:00 – 08:00"), quiet.label)
        XCTAssertEqual(toggle.value as? String, "1")
        shot("on", style)
        try toggle.assertSwitchIsGreen(dark: style == "Dark")
    }

    private func answer(enabled: Bool) -> [String: Any] {
        ["status": 200, "body": ["version": 1, "available": true, "enabled": enabled, "quietStart": 1320, "quietEnd": 480,
                                 "timeZone": "America/Sao_Paulo", "turnedOffAt": NSNull(), "decisions": [Any](),
                                 "limits": ["perBot": 4, "perPerson": 6, "asksPerBot": 4, "ignored": 3]] as [String: Any]]
    }

    /// The owner's Bot, as `BotDetailsRuntimeUITests` builds it.
    private func details() throws -> [String: Any] {
        let fixture = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures/bot-desktop-responses.json")
        var responses = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: fixture)) as? [String: Any])
        var chat = try XCTUnwrap(responses["GET /agent/conversations/chat-bot-plain"] as? [String: Any])
        var body = try XCTUnwrap(chat["body"] as? [String: Any])
        body["botId"] = "bot-plain"
        chat["body"] = body
        responses["GET /agent/conversations/chat-bot-plain"] = chat
        let listing = try XCTUnwrap((responses["GET /agent/conversations"] as? [String: Any])?["body"] as? [String: Any])
        var bot = try XCTUnwrap(listing["conversations"] as? [[String: Any]])[1]
        bot["messages"] = body["messages"]
        bot["messagesFirstIndex"] = 0
        responses["GET /agent/conversations/bot-plain"] = ["status": 200, "body": bot]
        responses["GET /agent/conversations/chat-bot-plain/agents"] = ["status": 200, "body": ["agents": [
            ["sessionId": "bot-plain", "title": "Release notes", "ownerId": "507f1f77bcf86cd799439011"],
        ]]]
        return responses
    }

    private func openDetails(_ style: String) throws {
        try write()
        app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(pt-BR)", "-AppleLocale", "pt_BR", "-preview-home", "-preview-no-push",
                               "-AppleInterfaceStyle", style, "-page", "chats"]
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": live.path]
        app.launch()
        let row = app.staticTexts["Release notes"].firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 20))
        row.tap()
        let entry = app.buttons["bot-details-entry"]
        XCTAssertTrue(entry.waitForExistence(timeout: 15))
        entry.tap()
        XCTAssertTrue(app.descendants(matching: .any)["bot-details-runtime"].waitForExistence(timeout: 15))
    }

    private func reach(_ element: XCUIElement, _ message: String) {
        _ = element.waitForExistence(timeout: 10)
        // Clear of the home indicator, which takes the taps at the bottom edge.
        for _ in 0..<8 where !(element.exists && element.isHittable && element.frame.maxY < 700) { app.swipeUp(velocity: .slow) }
        XCTAssertTrue(element.exists && element.isHittable, "\(message): \(app.debugDescription)")
    }

    private func write() throws { try JSONSerialization.data(withJSONObject: responses).write(to: live, options: .atomic) }

    private func shot(_ name: String, _ style: String) {
        sleep(1)
        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.name = "bot-initiative-\(name)-pt-BR-\(style.lowercased())"
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
