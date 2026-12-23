import XCTest

/// Proof only, never merged: Rewind to here, in Brazilian Portuguese, in a Job and in the owner's 1:1 with a Bot.
/// Offline, with fictional messages.
final class ProvaRebobinarUITests: XCTestCase {
    private let team = "64b5f1c2e4b0a1d2c3e4f5a6"
    private let me = "507f1f77bcf86cd799439011"
    private let reply = "Separei as três opções de data para o lançamento."
    private var app: XCUIApplication!
    private var live: URL!
    private var responses: [String: Any] = [:]
    private var paged = false

    override func setUpWithError() throws {
        continueAfterFailure = false
        live = FileManager.default.temporaryDirectory.appending(path: "prova-rebobinar-\(UUID().uuidString).json")
    }

    override func tearDown() { try? FileManager.default.removeItem(at: live) }

    func testJobLight() throws { try rewind(chat: false, "Light") }
    func testJobDark() throws { try rewind(chat: false, "Dark") }
    func testDirectChatLight() throws { try rewind(chat: true, "Light") }
    func testDirectChatDark() throws { try rewind(chat: true, "Dark") }

    func testJobReactLight() throws { try barWithReaction("Light") }
    func testJobReactDark() throws { try barWithReaction("Dark") }

    func testRefusalGerman() throws { try refusalInGerman() }

    /// German has the longest refusal.
    private func refusalInGerman() throws {
        let id = "chat-bot-plain"
        let file = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appending(path: "tests/fixtures/bot-desktop-responses.json")
        responses = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: file)) as? [String: Any])
        try conversation(id, chat: true, rewound: false)
        responses["POST /agent/conversations/\(id)/rewind"] = ["status": 409, "body": ["error": ["code": "rewind_mixed", "message": "raw"]]]
        try write()
        app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(de)", "-AppleLocale", "de_DE", "-preview-home", "-preview-no-push",
                               "-AppleInterfaceStyle", "Light", "-page", "agent", "-open-links", "https://web.mexerica.app/teams/\(team)/agent/\(id)"]
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": live.path]
        app.launch()
        let text = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@ OR value CONTAINS %@", reply, reply))
        XCTAssertTrue(text.firstMatch.waitForExistence(timeout: 25), app.debugDescription)
        let target = try XCTUnwrap(text.allElementsBoundByIndex.last { $0.isHittable }, "The reply is not on screen")
        target.coordinate(withNormalizedOffset: CGVector(dx: 0.2, dy: 0.5)).press(forDuration: 1.2)
        let item = app.descendants(matching: .any).matching(NSPredicate(format: "label == %@", "Bis hierhin zurückspulen")).firstMatch
        XCTAssertTrue(item.waitForExistence(timeout: 5), app.debugDescription)
        item.tap()
        let confirm = app.alerts.buttons["Zurückspulen"]
        XCTAssertTrue(confirm.waitForExistence(timeout: 5), app.debugDescription)
        confirm.tap()
        XCTAssertTrue(app.alerts.buttons["OK"].waitForExistence(timeout: 10), "The refusal says nothing")
        shot("rebobinar-recusa-alemao", "Light")
        let words = app.alerts.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "eine Automatisierung")).firstMatch
        XCTAssertTrue(words.exists, app.debugDescription)
    }

    /// Where the person may also react, the three names fit the bar's first page.
    private func barWithReaction(_ style: String) throws {
        let file = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appending(path: "tests/fixtures/dock-responses.json")
        responses = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: file)) as? [String: Any])
        try conversation("dock-a", chat: false, rewound: false)
        responses["GET /agent/mexerica-reactions/capabilities"] = ["status": 200, "body": ["reactions": true]]
        try write()
        app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(pt-BR)", "-AppleLocale", "pt_BR", "-preview-home", "-preview-no-push",
                               "-AppleInterfaceStyle", style, "-page", "agent", "-open-links", "https://web.mexerica.app/teams/\(team)/agent/dock-a"]
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": live.path]
        app.launch()
        let text = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@ OR value CONTAINS %@", reply, reply))
        XCTAssertTrue(text.firstMatch.waitForExistence(timeout: 25), app.debugDescription)
        sleep(3)
        let target = try XCTUnwrap(text.allElementsBoundByIndex.last { $0.isHittable }, "The reply is not on screen")
        target.coordinate(withNormalizedOffset: CGVector(dx: 0.2, dy: 0.5)).press(forDuration: 1.2)
        let copy = app.menuItems["Copiar"].firstMatch
        _ = copy.waitForExistence(timeout: 5)
        shot("rebobinar-trabalho-barra-com-reacao", style)
        let names = app.menuItems.allElementsBoundByIndex.filter { $0.exists && $0.isHittable }.map(\.label)
        XCTAssertEqual(Array(names.prefix(3)), ["Reagir", "Copiar", "Rebobinar"], "\(app.frame.size) \(app.debugDescription)")
        app.menuItems["Rebobinar"].firstMatch.tap()
        XCTAssertTrue(app.alerts.buttons["Rebobinar"].waitForExistence(timeout: 5), "Rewind does not ask first")
    }

    private func rewind(chat: Bool, _ style: String) throws {
        let id = chat ? "chat-bot-plain" : "dock-a"
        let place = chat ? "conversa" : "trabalho"
        let file = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures/\(chat ? "bot-desktop" : "dock")-responses.json")
        responses = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: file)) as? [String: Any])
        try conversation(id, chat: chat, rewound: false)
        responses["POST /agent/conversations/\(id)/rewind"] = ["status": 409, "body": ["error": ["code": "rewind_mixed", "message": "raw"]]]
        try write()
        app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(pt-BR)", "-AppleLocale", "pt_BR", "-preview-home", "-preview-no-push",
                               "-AppleInterfaceStyle", style, "-page", "agent", "-open-links", "https://web.mexerica.app/teams/\(team)/agent/\(id)"]
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": live.path]
        app.launch()

        // Refused: the Bot worked in another chat in the same turn.
        try askToRewind(place, style, shots: true)
        app.alerts.buttons["Rebobinar"].tap()
        let ok = app.alerts.buttons["OK"]
        XCTAssertTrue(ok.waitForExistence(timeout: 10), "The refusal says nothing")
        shot("rebobinar-\(place)-recusa", style)
        XCTAssertTrue(app.alerts.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "outra conversa, uma automação, outro Bot ou outra pessoa")).firstMatch.exists, app.debugDescription)
        ok.tap()
        XCTAssertTrue(app.alerts.firstMatch.waitForNonExistence(timeout: 5))

        // Accepted.
        try askToRewind(place, style, shots: false)
        // Only now: the app reads the conversation again on its own, and a cut one offers no Rewind here.
        responses["POST /agent/conversations/\(id)/rewind"] = ["status": 200, "body": ["rewinds": [Any]()]]
        try conversation(id, chat: chat, rewound: true)
        try write()
        app.alerts.buttons["Rebobinar"].tap()
        let undo = app.buttons["rewind.undo.r1"]
        XCTAssertTrue(undo.waitForExistence(timeout: 15), "The line with Undo is missing: \(app.debugDescription)")
        shot("rebobinar-\(place)-desfazer", style)

        // Undone.
        responses["POST /agent/conversations/\(id)/rewind/undo"] = ["status": 200, "body": ["rewinds": [Any]()]]
        try conversation(id, chat: chat, rewound: false)
        try write()
        undo.tap()
        XCTAssertTrue(undo.waitForNonExistence(timeout: 15), "The messages did not come back")
        XCTAssertFalse(paged, "Rewind is not on the first page of the menu")
    }

    private func askToRewind(_ place: String, _ style: String, shots: Bool) throws {
        // A Job's reply is a text view; in a chat it is inside the bubble's cell.
        let text = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@ OR value CONTAINS %@", reply, reply))
        XCTAssertTrue(text.firstMatch.waitForExistence(timeout: 25), app.debugDescription)
        let target = try XCTUnwrap(text.allElementsBoundByIndex.last { $0.isHittable }, "The reply is not on screen")
        target.coordinate(withNormalizedOffset: CGVector(dx: 0.2, dy: 0.5)).press(forDuration: 1.2)
        let item = app.descendants(matching: .any).matching(NSPredicate(format: "label == %@", "Rebobinar até aqui")).firstMatch
        if !item.waitForExistence(timeout: 5) || !item.isHittable {
            shot("rebobinar-\(place)-sem-item-na-primeira-pagina", style)
            // The text menu is a bar that pages.
            let next = app.buttons["Página Seguinte"]
            for _ in 0..<4 where !(item.exists && item.isHittable) && next.exists && next.isHittable { paged = true; next.tap(); _ = item.waitForExistence(timeout: 2) }
        }
        XCTAssertTrue(item.exists, "The menu has no Rewind: \(app.debugDescription)")
        if shots { shot("rebobinar-\(place)-menu", style) }
        item.tap()
        XCTAssertTrue(app.alerts.buttons["Rebobinar"].waitForExistence(timeout: 5), "Rewind does not ask first")
        if shots { shot("rebobinar-\(place)-confirma", style) }
    }

    private func conversation(_ id: String, chat: Bool, rewound: Bool) throws {
        let key = "GET /agent/conversations/\(id)"
        var entry = try XCTUnwrap(responses[key] as? [String: Any])
        var body = try XCTUnwrap(entry["body"] as? [String: Any])
        let texts = ["Quando podemos lançar?", reply, "E se for em janeiro?", "Janeiro também funciona. Quer que eu marque o dia 12?"]
        let all: [[String: Any]] = texts.enumerated().map { at, text in
            let mine = at % 2 == 0
            let when = "2026-12-20T09:0\(at):00.000Z"
            let bot: [String: Any] = ["type": "agent", "id": "bot-plain", "displayName": "Release notes"]
            let person: [String: Any] = ["type": "user", "id": me, "displayName": "Preview User"]
            return ["id": "m\(at + 1)", "role": mine || chat ? "user" : "assistant", "parts": [["type": "text", "text": text]],
                    "metadata": ["version": 1, "sender": mine ? person : bot, "sentAt": when], "createdAt": when]
        }
        body["messages"] = Array(all.prefix(rewound ? 2 : 4))
        body["messageCount"] = rewound ? 2 : 4
        body["messagesFirstIndex"] = 0
        body["timelineEvents"] = [Any]()
        body["isOwner"] = true
        body["canManage"] = true
        body["readOnly"] = false
        body["canRewind"] = true
        body["rewinds"] = rewound ? [["id": "r1", "messageId": "m2", "at": "2026-12-20T10:00:00.000Z", "hidden": 2] as [String: Any]] : [[String: Any]]()
        entry["body"] = body
        responses[key] = entry
    }

    private func write() throws { try JSONSerialization.data(withJSONObject: responses).write(to: live, options: .atomic) }

    private func shot(_ name: String, _ style: String) {
        sleep(1)
        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.name = "\(name)-pt-BR-\(style == "Dark" ? "escuro" : "claro")"
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
