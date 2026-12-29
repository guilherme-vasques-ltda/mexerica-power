import XCTest

/// The card of a turn that stopped by itself (MEP-1787), in the three places it shows: a Bot's 1:1
/// chat, a group and a Task's own conversation. Offline fixtures; every screen is kept in light and dark.
final class MexericaTurnPauseUITests: XCTestCase {
    private var app: XCUIApplication!
    private var responses: URL!
    private var sent: URL!
    private var previous: XCUIDevice.Appearance = .unspecified

    override func setUpWithError() throws {
        continueAfterFailure = false
        previous = XCUIDevice.shared.appearance
        let fixtures = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appending(path: "tests/fixtures")
        func read(_ name: String) throws -> [String: Any] {
            try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: fixtures.appending(path: name))) as? [String: Any])
        }
        let merged = try read("tool-card-responses.json").merging(read("turn-pause-responses.json")) { $1 }
        let temporary = FileManager.default.temporaryDirectory
        responses = temporary.appending(path: "turn-pause-\(UUID().uuidString).json")
        sent = temporary.appending(path: "turn-pause-sent-\(UUID().uuidString).jsonl")
        try write(merged)
    }

    override func tearDownWithError() throws {
        XCUIDevice.shared.appearance = previous
        try? FileManager.default.removeItem(at: responses)
        try? FileManager.default.removeItem(at: sent)
    }

    func testDirectChatLight() throws { try directChat(.light, "light") }
    func testDirectChatDark() throws { try directChat(.dark, "dark") }
    func testGroupLight() throws { try group(.light, "light") }
    func testGroupDark() throws { try group(.dark, "dark") }
    func testTaskLight() throws { try task(.light, "light") }
    func testTaskDark() throws { try task(.dark, "dark") }

    func testAServerWithoutChatsShowsNoCardInAChat() throws {
        try change { $0["GET /agent/mexerica-turn-pause/capabilities"] = ["status": 200, "body": ["turnPause": [
            "version": 1, "continue": true, "cancel": true, "reassign": true,
        ]]] }
        open("chat-bot-trip", .light)
        XCTAssertTrue(app.collectionViews["chat.transcript"].cells.firstMatch.waitForExistence(timeout: 15), "The chat did not load")
        XCTAssertFalse(element("turnPause.card").waitForExistence(timeout: 4), "An earlier server's chat shows a card")
    }

    func testPortuguese() throws {
        open("chat-hike", .light, ["-AppleLanguages", "(pt-BR)", "-AppleLocale", "pt_BR"])
        XCTAssertTrue(app.staticTexts["O Agente repetiu a mesma ação 12 vezes e parou."].waitForExistence(timeout: 15), app.debugDescription)
        XCTAssertTrue(app.staticTexts["Quem cuida deste Agente decide. Uma nova mensagem sua também faz ele continuar."].exists)
        keep("group-pt-BR")
    }

    func testAwayBotLight() throws { try awayBot(.light, "light") }
    func testAwayBotDark() throws { try awayBot(.dark, "dark") }

    /// A Bot that waits on a pause of another chat: one line, with no card and no buttons.
    private func awayBot(_ appearance: XCUIDevice.Appearance, _ name: String) throws {
        try change { $0["GET /agent/conversations/chat-hike/mexerica-turn-pauses"] = ["status": 200, "body": [
            "pauses": [Any](), "away": [["sessionId": "bot-nina", "botName": "Nina"]],
        ] as [String: Any]] }
        open("chat-hike", appearance, ["-AppleLanguages", "(pt-BR)", "-AppleLocale", "pt_BR"])
        let line = element("turnPause.away")
        XCTAssertTrue(line.waitForExistence(timeout: 15), app.debugDescription)
        XCTAssertEqual(line.label, "Nina · Este Agente está em pausa. Ele responde quando voltar.")
        XCTAssertFalse(element("turnPause.card").exists, "A Bot paused in another chat shows a card")
        XCTAssertFalse(element("turnPause.continue").exists, "A Bot paused in another chat has buttons")
        let composer = try XCTUnwrap([app.textViews.firstMatch, app.textFields.firstMatch].first { $0.exists }, "No composer")
        XCTAssertLessThanOrEqual(line.frame.maxY, composer.frame.minY, "The line is not above the composer")
        keep("away-pt-BR-\(name)")
    }

    private func directChat(_ appearance: XCUIDevice.Appearance, _ name: String) throws {
        open("chat-bot-trip", appearance)
        XCTAssertTrue(app.staticTexts["The Agent repeated the same action 12 times and stopped."].waitForExistence(timeout: 15), app.debugDescription)
        XCTAssertFalse(element("turnPause.bot").exists, "A Bot's own chat names it on the card")
        XCTAssertFalse(element("turnPause.reassign").exists, "Reassign shows with nobody to take the task")
        try aboveTheComposer()
        keep("direct-\(name)")

        // The answer is refused as too late, after a moment on its way: the card goes and a line says why.
        element("turnPause.continue").tap()
        try change { $0["GET /agent/conversations/chat-bot-trip/mexerica-turn-pauses"] = ["status": 200, "body": ["pauses": [Any]()]] }
        let button = element("turnPause.continue")
        wait(for: NSPredicate(format: "label == %@ AND isEnabled == false", "Continuing…"), on: button)
        XCTAssertFalse(element("turnPause.cancel").isEnabled, "Cancel can be tapped while Continue is on its way")
        keep("direct-working-\(name)")
        XCTAssertTrue(app.staticTexts["This waited too long and was let go. Send a new message to continue."].waitForExistence(timeout: 10))
        XCTAssertFalse(element("turnPause.card").exists, "The card outlived its pause")
        keep("direct-expired-\(name)")
        XCTAssertEqual(try requests(ending: "/continue"), ["POST /agent/conversations/bot-trip/mexerica-turn-pause/pause-direct/continue"])
    }

    private func group(_ appearance: XCUIDevice.Appearance, _ name: String) throws {
        open("chat-hike", appearance)
        XCTAssertTrue(app.staticTexts["The Agent went back and forth between the same steps 4 times and stopped."].waitForExistence(timeout: 15), app.debugDescription)
        let bots = app.staticTexts.matching(identifier: "turnPause.bot").allElementsBoundByIndex.map(\.label)
        XCTAssertEqual(bots, ["Trip planner", "Nina"], "The cards do not say which Bot stopped")
        XCTAssertTrue(app.staticTexts["Whoever takes care of this Agent decides. A new message from you also gets it going."].exists)
        XCTAssertEqual(app.buttons.matching(identifier: "turnPause.continue").count, 1, "A Bot of someone else has buttons")
        try aboveTheComposer()
        keep("group-\(name)")
    }

    private func task(_ appearance: XCUIDevice.Appearance, _ name: String) throws {
        open("task-cards", appearance)
        XCTAssertTrue(app.staticTexts["The Agent ran into the same problem 5 times and stopped."].waitForExistence(timeout: 15), app.debugDescription)
        XCTAssertFalse(app.debugDescription.contains("mcp__secret_tool"), "The tool's name is on screen")
        try aboveTheComposer()
        keep("task-\(name)")

        element("turnPause.reassign").tap()
        XCTAssertTrue(app.staticTexts["Pick the Agent that takes this job"].waitForExistence(timeout: 5))
        keep("task-reassign-\(name)")
        element("turnPause.back").tap()
        XCTAssertTrue(element("turnPause.continue").waitForExistence(timeout: 5), "Back does not bring the answers back")

        element("turnPause.reassign").tap()
        app.buttons["Ada"].tap()
        try change { $0["GET /agent/conversations/task-cards/mexerica-turn-pause"] = ["status": 200, "body": ["pause": NSNull()]] }
        XCTAssertTrue(app.staticTexts["The job went to Ada."].waitForExistence(timeout: 10), app.debugDescription)
        XCTAssertFalse(element("turnPause.card").exists, "The card outlived its pause")
        keep("task-reassigned-\(name)")
        XCTAssertEqual(try requests(ending: "/reassign"), ["POST /agent/conversations/task-cards/mexerica-turn-pause/pause-task/reassign"])
    }

    private func open(_ session: String, _ appearance: XCUIDevice.Appearance, _ language: [String] = ["-AppleLanguages", "(en)", "-AppleLocale", "en_US"]) {
        XCUIDevice.shared.appearance = appearance
        app = XCUIApplication()
        app.launchArguments = ["-preview-home", "-preview-no-push", "-open-links",
                               "https://web.mexerica.app/teams/64b5f1c2e4b0a1d2c3e4f5a6/agent/\(session)"] + language
            + ["-AppleInterfaceStyle", appearance == .dark ? "Dark" : "Light"]
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": responses.path, "NUPHOS_PREVIEW_REQUESTS": sent.path]
        app.launch()
    }

    private func element(_ id: String) -> XCUIElement {
        app.descendants(matching: .any).matching(identifier: id).firstMatch
    }

    private func aboveTheComposer() throws {
        let composer = try XCTUnwrap([app.textViews.firstMatch, app.textFields.firstMatch].first { $0.exists }, "No composer")
        XCTAssertLessThanOrEqual(element("turnPause.headline").frame.maxY, composer.frame.minY, "The card is not above the composer")
    }

    private func wait(for predicate: NSPredicate, on element: XCUIElement) {
        XCTAssertEqual(XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: predicate, object: element)], timeout: 5), .completed,
                       "\(predicate.predicateFormat): \(element.debugDescription)")
    }

    private func change(_ edit: (inout [String: Any]) -> Void) throws {
        var current = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: responses)) as? [String: Any])
        edit(&current)
        try write(current)
    }

    private func write(_ fixture: [String: Any]) throws {
        try JSONSerialization.data(withJSONObject: fixture).write(to: responses, options: .atomic)
    }

    private func requests(ending suffix: String) throws -> [String] {
        try String(contentsOf: sent, encoding: .utf8).split(separator: "\n").compactMap { line in
            let entry = try? JSONSerialization.jsonObject(with: Data(line.utf8)) as? [String: Any]
            return (entry?["request"] as? String).flatMap { $0.hasSuffix(suffix) ? $0 : nil }
        }
    }

    private func keep(_ name: String) {
        sleep(1)
        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.name = "turn-pause-\(name)"
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
