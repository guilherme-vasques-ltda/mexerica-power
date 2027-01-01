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

    func testSightsLight() throws { try checkSights(dark: false) }
    func testSightsDark() throws { try checkSights(dark: true) }

    /// The longer words of Portuguese fit whole in the narrowest block, the one in a person's bubble.
    func testSightsPortuguese() throws {
        let app = try launch(extra: ["-AppleLanguages", "(pt-BR)", "-AppleLocale", "pt_BR"], request: Self.order, reply: Self.sheet)
        let visualize = app.buttons.matching(NSPredicate(format: "label == %@", "Visualizar"))
        XCTAssertTrue(visualize.firstMatch.waitForExistence(timeout: 10), "No block has the switch")
        app.swipeDown()
        shot("ver-pt-codigo")
        let before = visualize.element(boundBy: 0).frame.width
        visualize.element(boundBy: 0).tap()
        XCTAssertTrue(app.staticTexts["Recife"].waitForExistence(timeout: 5), "The data is not drawn")
        shot("ver-pt-dados")
        XCTAssertGreaterThanOrEqual(visualize.element(boundBy: 0).frame.width, before - 1, "The word is cut")
    }

    /// Data, a table and formatted text, found in the message or written in a fence, with Copy taking the code.
    private func checkSights(dark: Bool) throws {
        let app = try launch(extra: dark ? ["-AppleInterfaceStyle", "Dark"] : [], request: Self.order, reply: Self.sheet)
        let visualize = app.buttons.matching(NSPredicate(format: "label == %@", "Visualize"))
        XCTAssertTrue(visualize.firstMatch.waitForExistence(timeout: 10), "No block has the switch")
        XCTAssertEqual(visualize.count, 3, "The data, the table and the text")
        XCTAssertEqual(app.otherElements.matching(identifier: "chat.codeSight").count, 0, "It opens in the code")
        shot(dark ? "ver-codigo-escuro" : "ver-codigo-claro")
        for i in 1..<3 { visualize.element(boundBy: i).tap() }
        XCTAssertTrue(app.staticTexts["Juice"].waitForExistence(timeout: 5), "The table is not drawn")
        shot(dark ? "ver-tabela-escuro" : "ver-tabela-claro")
        app.swipeDown()
        visualize.element(boundBy: 0).tap()
        XCTAssertTrue(app.staticTexts["Recife"].waitForExistence(timeout: 5), "The data is not drawn")
        app.buttons["Copy"].firstMatch.tap()
        shot(dark ? "ver-dados-escuro" : "ver-dados-claro")
        app.buttons.matching(NSPredicate(format: "label CONTAINS %@", "customer")).firstMatch.tap()
        XCTAssertTrue(app.staticTexts["Recife"].waitForNonExistence(timeout: 5), "The group did not close")
    }

    private static let order = #"{"order":7,"customer":{"name":"Ana","city":"Recife"},"items":[{"id":12345678901234567890,"name":"Coffee","total":12.50},{"id":2,"name":"Orange juice","total":7.00}],"note":""}"#
    private static let sheet = "Here it is:\n\nproduct,price,stock\nCoffee,12.90,40\nBread,8.50,12\nJuice,6.00,31\n\nAnd the list:\n\n~~~markdown\n# Shopping\n\nFor the **party**:\n\n- Coffee\n- Bread\n~~~\n\nDone."

    private func launch(extra: [String], request: String = request, reply: String = #"The server answered {"id":12345678901234567890,"ok":true}, and now?"#) throws -> XCUIApplication {
        let fixtures = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appending(path: "tests/fixtures")
        let live = fixtures.appending(path: "detected-code-live.json")
        var responses = try XCTUnwrap(JSONSerialization.jsonObject(
            with: Data(contentsOf: fixtures.appending(path: "dock-responses.json"))) as? [String: Any])
        var chat = try XCTUnwrap(responses["GET /agent/conversations/dock-a"] as? [String: Any])
        var body = try XCTUnwrap(chat["body"] as? [String: Any])
        var messages = try Array(XCTUnwrap(body["messages"] as? [[String: Any]]).prefix(2))
        messages[0]["parts"] = [["type": "text", "text": request]]
        messages[1]["parts"] = [["type": "text", "text": reply]]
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
