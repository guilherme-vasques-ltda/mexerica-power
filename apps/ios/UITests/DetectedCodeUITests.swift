import XCTest

/// Code written in a message without a fence shows in the chat's code block, from a person and from an Agent,
/// and a long one opens and folds.
final class DetectedCodeUITests: XCTestCase {
    func testLight() throws { try check(dark: false) }
    func testDark() throws { try check(dark: true) }

    func testOff() throws {
        let app = try launch(extra: ["-mexerica.detectCode", "<false/>"])
        XCTAssertFalse(app.buttons["chat.codeToggle"].exists)
        shot("antes")
    }

    private func check(dark: Bool) throws {
        let app = try launch(extra: dark ? ["-AppleInterfaceStyle", "Dark"] : [])
        let toggle = app.buttons["chat.codeToggle"].firstMatch
        XCTAssertTrue(toggle.waitForExistence(timeout: 10), "The long block has no Show all")
        XCTAssertEqual(app.buttons.matching(identifier: "Copy").count, 2, "The person's block and the Agent's")
        shot(dark ? "escuro" : "claro")
        let folded = toggle.frame.minY
        toggle.tap()
        XCTAssertTrue(app.buttons["Show less"].waitForExistence(timeout: 5))
        shot(dark ? "aberto-escuro" : "aberto-claro")
        app.buttons["Copy"].firstMatch.tap()
        XCTAssertTrue(app.buttons["Show less"].exists)
        if app.buttons["Show less"].isHittable {
            app.buttons["Show less"].tap()
            XCTAssertTrue(app.buttons["Show all"].waitForExistence(timeout: 5))
        }
        XCTAssertGreaterThan(folded, 0)
    }

    private func launch(extra: [String]) throws -> XCUIApplication {
        let fixtures = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appending(path: "tests/fixtures")
        let live = fixtures.appending(path: "detected-code-live.json")
        var responses = try XCTUnwrap(JSONSerialization.jsonObject(
            with: Data(contentsOf: fixtures.appending(path: "dock-responses.json"))) as? [String: Any])
        var chat = try XCTUnwrap(responses["GET /agent/conversations/dock-a"] as? [String: Any])
        var body = try XCTUnwrap(chat["body"] as? [String: Any])
        var messages = try Array(XCTUnwrap(body["messages"] as? [[String: Any]]).prefix(2))
        messages[0]["parts"] = [["type": "text", "text": Self.request]]
        messages[1]["parts"] = [["type": "text", "text": #"The server answered {"id":12345678901234567890,"ok":true}, and now?"#]]
        body["messages"] = messages
        chat["body"] = body
        responses["GET /agent/conversations/dock-a"] = chat
        try JSONSerialization.data(withJSONObject: responses).write(to: live, options: .atomic)
        addTeardownBlock { try? FileManager.default.removeItem(at: live) }

        let app = XCUIApplication()
        app.launchArguments = ["-preview-home", "-preview-no-push", "-open-links", "https://web.mexerica.app/teams/64b5f1c2e4b0a1d2c3e4f5a6/agent/dock-a"] + extra
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": live.path]
        app.launch()
        let allow = XCUIApplication(bundleIdentifier: "com.apple.springboard").buttons["Allow"].firstMatch
        if allow.waitForExistence(timeout: 3) { allow.tap() }
        XCTAssertTrue(app.collectionViews["chat.transcript"].cells.firstMatch.waitForExistence(timeout: 30), "The chat did not load")
        return app
    }

    private static let request = ##"/editar {"mode":"preview-only","cena":"assinatura","projeto":{"objetivo":"Lançar o Limonada, suco fictício","formato":"9:16","marca":{"nome":"Limonada","papel":"#fff3df"},"segundos":13,"cenas":[{"ritmo":[0.1,0.1,0.8,0.8],"texto":"TEM SUCO","corte":0},{"ritmo":[0.2,0.4],"texto":"NA GELADEIRA","corte":1}]}}"##

    /// The simulator's screen only; also saved to `NUPHOS_SHOTS` when the run sets it.
    private func shot(_ name: String) {
        let screenshot = XCUIScreen.main.screenshot()
        let attachment = XCTAttachment(screenshot: screenshot)
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
        if let dir = ProcessInfo.processInfo.environment["NUPHOS_SHOTS"] {
            try? screenshot.pngRepresentation.write(to: URL(filePath: dir).appending(path: "\(name).png"))
        }
    }
}
