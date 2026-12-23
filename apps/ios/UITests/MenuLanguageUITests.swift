import XCTest

/// A message's menu follows the app's language. Offline, with fictional messages.
final class MenuLanguageUITests: XCTestCase {
    func testMessageMenuIsInPortuguese() throws {
        continueAfterFailure = false
        let file = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures/channel-responses.json")
        var responses = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: file)) as? [String: Any])
        let key = "GET /agent/conversations/chat-release"
        var detail = try XCTUnwrap(responses[key] as? [String: Any])
        var body = try XCTUnwrap(detail["body"] as? [String: Any])
        let text = "Separei as opções de data."
        body["messages"] = [[
            "id": "m1", "role": "user", "parts": [["type": "text", "text": text]],
            "metadata": ["version": 1, "sender": ["type": "agent", "id": "agent-ops", "displayName": "Preview Bot"],
                         "sentAt": "2026-11-03T09:23:00.000Z", "sourceSessionId": "agent-ops"] as [String: Any],
            "createdAt": "2026-11-03T09:23:00.000Z",
        ] as [String: Any]]
        body["messageCount"] = 1
        body["timelineEvents"] = [Any]()
        detail["body"] = body
        responses[key] = detail
        let live = FileManager.default.temporaryDirectory.appending(path: "menu-language-\(UUID().uuidString).json")
        defer { try? FileManager.default.removeItem(at: live) }
        try JSONSerialization.data(withJSONObject: responses).write(to: live)

        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(pt-BR)", "-AppleLocale", "pt_BR", "-preview-home", "-preview-no-push", "-page", "agent",
                               "-open-links", "https://web.mexerica.app/teams/64b5f1c2e4b0a1d2c3e4f5a6/agent/chat-release"]
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": live.path]
        app.launch()

        let message = app.descendants(matching: .any)
            .matching(NSPredicate(format: "label CONTAINS %@ OR value CONTAINS %@", text, text))
        XCTAssertTrue(message.firstMatch.waitForExistence(timeout: 25), app.debugDescription)
        let target = try XCTUnwrap(message.allElementsBoundByIndex.last { $0.isHittable }, "The message is not on screen")
        target.press(forDuration: 1.2)
        XCTAssertTrue(app.buttons["Responder"].waitForExistence(timeout: 5), "Reply is not translated: \(app.debugDescription)")
        XCTAssertTrue(app.buttons["Selecionar texto"].exists, "Select Text is not translated")
        XCTAssertTrue(app.buttons["Copiar"].exists, "Copy is not translated")
        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.name = "menu-pt-BR"
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
