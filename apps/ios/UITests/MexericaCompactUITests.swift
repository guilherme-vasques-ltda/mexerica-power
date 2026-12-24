import XCTest

/// `/compact` typed in a Bot's 1:1 chat, a group, a Task and a new task is an action of the app and never a
/// message (MEP-1981). Offline fixtures; every screen is kept in light and dark.
final class MexericaCompactUITests: XCTestCase {
    private var app: XCUIApplication!
    private var responses: URL!
    private var sent: URL!
    private var previous: XCUIDevice.Appearance = .unspecified

    override func setUpWithError() throws {
        continueAfterFailure = false
        previous = XCUIDevice.shared.appearance
        let temporary = FileManager.default.temporaryDirectory
        responses = temporary.appending(path: "compact-\(UUID().uuidString).json")
        sent = temporary.appending(path: "compact-sent-\(UUID().uuidString).jsonl")
    }

    override func tearDownWithError() throws {
        XCUIDevice.shared.appearance = previous
        try? FileManager.default.removeItem(at: responses)
        try? FileManager.default.removeItem(at: sent)
    }

    func testDirectChatLight() throws { try directChat(.light, "light") }
    func testDirectChatDark() throws { try directChat(.dark, "dark") }

    func testAGroupNamesEachBot() throws {
        try answer("chat-hike", ["results": [["sessionId": "bot-trip", "title": "Trip planner", "result": "compacted"],
                                             ["sessionId": "bot-nina", "title": "Nina", "result": "busy"]]])
        open("chat-hike")
        try send("/compact")
        expect("Trip planner: Conversation compacted. Your messages are unchanged.\nNina: The AI is busy or waiting for you. Try again when it finishes.")
        keep("group")
        XCTAssertEqual(try requests(), ["POST /agent/conversations/chat-hike/compact"])
    }

    func testATaskAndAnOlderServer() throws {
        try answer("task-cards", ["error": ["code": "route_not_found", "message": "raw server text"]], status: 404)
        open("task-cards")
        try send("/compact")
        expect("Update the server to compact conversations.")
        keep("task-older-server")
        XCTAssertEqual(try requests(), ["POST /agent/conversations/task-cards/compact"])
    }

    func testPortuguese() throws {
        try answer("chat-bot-trip", ["results": [["sessionId": "bot-trip", "result": "renewed"]]])
        open("chat-bot-trip", .light, ["-AppleLanguages", "(pt-BR)", "-AppleLocale", "pt_BR"])
        try send("/compact", button: "Enviar")
        expect("A IA começou uma sessão nova com as mensagens recentes. Os detalhes mais antigos saíram da memória dela.")
        keep("renewed-pt-BR")
    }

    /// The fixture answers the same each time, so a yes shows as a second request and the question again.
    func testANewSessionIsAskedAboutFirst() throws {
        try answer("chat-bot-trip", ["results": [["sessionId": "bot-trip", "result": "confirm", "renewal": "signed"]]])
        open("chat-bot-trip", .light, ["-AppleLanguages", "(pt-BR)", "-AppleLocale", "pt_BR"])
        try send("/compact", button: "Enviar")
        let question = app.alerts["Começar uma sessão nova da IA?"]
        XCTAssertTrue(question.waitForExistence(timeout: 10), app.debugDescription)
        keep("question-pt-BR")
        XCTAssertEqual(try requests().count, 1)
        question.buttons["Começar sessão nova"].tap()
        let deadline = Date.now.addingTimeInterval(10)
        while try requests().count < 2, Date.now < deadline { usleep(200_000) }
        XCTAssertEqual(try requests().count, 2, "The yes was not sent")
        XCTAssertTrue(question.buttons["Cancelar"].waitForExistence(timeout: 10))
        question.buttons["Cancelar"].tap()
        expect("Nada mudou. A conversa não foi compactada.")
        keep("kept-pt-BR")
        XCTAssertEqual(try requests().count, 2, "A no was sent")
    }

    private func directChat(_ appearance: XCUIDevice.Appearance, _ name: String) throws {
        try answer("chat-bot-trip", ["results": [["sessionId": "bot-trip", "title": "Trip planner", "result": "compacted"]]], delay: 4000)
        open("chat-bot-trip", appearance)

        // With more text it stays in the composer and nothing goes out.
        try send("/compact keep the plan")
        expect("Send /compact alone, without text or files.")
        XCTAssertEqual(try composer().value as? String, "/compact keep the plan", "The text was lost")
        XCTAssertEqual(try requests(), [], "Something was sent")
        keep("mixed-\(name)")

        try composer().typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: " keep the plan".count))
        app.buttons["Send"].firstMatch.tap()
        expect("Compacting the conversation…")
        keep("running-\(name)")
        expect("Conversation compacted. Your messages are unchanged.")
        keep("done-\(name)")
        XCTAssertFalse(app.collectionViews["chat.transcript"].staticTexts["/compact"].exists, "The command became a message")
        XCTAssertEqual(try requests(), ["POST /agent/conversations/chat-bot-trip/compact"])
    }

    private func answer(_ session: String, _ body: [String: Any], status: Int = 200, delay: Int = 0) throws {
        let fixture = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures/tool-card-responses.json")
        var all = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: fixture)) as? [String: Any])
        all["POST /agent/conversations/\(session)/compact"] = ["status": status, "body": body, "delayMs": delay] as [String: Any]
        try JSONSerialization.data(withJSONObject: all).write(to: responses, options: .atomic)
    }

    private func open(_ session: String, _ appearance: XCUIDevice.Appearance = .light,
                      _ language: [String] = ["-AppleLanguages", "(en)", "-AppleLocale", "en_US"]) {
        XCUIDevice.shared.appearance = appearance
        app = XCUIApplication()
        app.launchArguments = ["-preview-home", "-preview-no-push", "-open-links",
                               "https://web.mexerica.app/teams/64b5f1c2e4b0a1d2c3e4f5a6/agent/\(session)"] + language
            + ["-AppleInterfaceStyle", appearance == .dark ? "Dark" : "Light"]
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": responses.path, "NUPHOS_PREVIEW_REQUESTS": sent.path]
        app.launch()
        // The first launch on a new Simulator can take most of a minute.
        XCTAssertTrue(app.collectionViews["chat.transcript"].cells.firstMatch.waitForExistence(timeout: 60), "The chat did not load")
    }

    private func composer() throws -> XCUIElement {
        try XCTUnwrap([app.textViews.firstMatch, app.textFields.firstMatch].first { $0.exists }, "No composer")
    }

    private func send(_ text: String, button: String = "Send") throws {
        let field = try composer()
        field.tap()
        // The keyboard's own introduction on a fresh Simulator.
        if app.buttons["Continue"].waitForExistence(timeout: 2) { app.buttons["Continue"].tap() }
        field.typeText(text)
        app.buttons[button].firstMatch.tap()
    }

    private func expect(_ text: String) {
        let notice = app.descendants(matching: .any).matching(identifier: "compact.notice")
            .matching(NSPredicate(format: "label == %@", text)).firstMatch
        XCTAssertTrue(notice.waitForExistence(timeout: 10), app.debugDescription)
    }

    /// What was posted to a conversation or to a turn, but for reads.
    private func requests() throws -> [String] {
        guard let log = try? String(contentsOf: sent, encoding: .utf8) else { return [] }
        return log.split(separator: "\n").compactMap { line in
            let entry = try? JSONSerialization.jsonObject(with: Data(line.utf8)) as? [String: Any]
            guard let request = entry?["request"] as? String, request.hasPrefix("POST /agent/"),
                  ["/compact", "/chat", "/channel-messages"].contains(where: request.hasSuffix) else { return nil }
            return request
        }
    }

    private func keep(_ name: String) {
        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.name = "compact-\(name)"
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
