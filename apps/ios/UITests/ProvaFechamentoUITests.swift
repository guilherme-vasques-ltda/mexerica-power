import XCTest

/// Proof only, never merged: the "Start conversations" card while the account is being deleted (#1928), and the
/// window that deletes a project (#1933). Offline, in Brazilian Portuguese, with fictional data.
final class ProvaFechamentoUITests: XCTestCase {
    private let route = "/mexerica-initiative/bots/bot-plain"
    private let team = "64b5f1c2e4b0a1d2c3e4f5a6"
    private var app: XCUIApplication!
    private var live: URL!
    private var responses: [String: Any] = [:]

    override func setUpWithError() throws {
        continueAfterFailure = false
        live = FileManager.default.temporaryDirectory.appending(path: "prova-fechamento-\(UUID().uuidString).json")
        responses = try details()
    }

    override func tearDown() { try? FileManager.default.removeItem(at: live) }

    func testDeletionLight() throws { try deletion("Light") }
    func testDeletionDark() throws { try deletion("Dark") }
    func testDeleteProjectLight() throws { try deleteProject("Light") }
    func testDeleteProjectDark() throws { try deleteProject("Dark") }

    private var toggle: XCUIElement { app.switches["bot-initiative-switch"].firstMatch }

    /// It may only be turned off.
    private func deletion(_ style: String) throws {
        responses["GET \(route)"] = answer(enabled: true)
        try openDetails(style)
        reach(toggle, "The card is missing")
        let says = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", "Sua conta está sendo excluída, então este Bot não escreve para você.")).firstMatch
        XCTAssertTrue(says.exists, app.debugDescription)
        XCTAssertEqual(toggle.value as? String, "1")
        XCTAssertTrue(toggle.isEnabled, "It cannot be turned off")
        shot("exclusao-ligado", style)

        responses["PUT \(route)"] = answer(enabled: false)
        responses["GET \(route)"] = answer(enabled: false)
        try write()
        toggle.coordinate(withNormalizedOffset: CGVector(dx: 0.93, dy: 0.5)).tap()
        let off = expectation(for: NSPredicate(format: "value == '0' AND isEnabled == false"), evaluatedWith: toggle)
        wait(for: [off], timeout: 10)
        XCTAssertTrue(says.exists, app.debugDescription)
        shot("exclusao-desligado", style)
    }

    private func answer(enabled: Bool) -> [String: Any] {
        ["status": 200, "body": ["version": 1, "available": false, "deletionPending": true, "enabled": enabled, "quietStart": 1320,
                                 "quietEnd": 480, "timeZone": "America/Sao_Paulo", "turnedOffAt": NSNull(), "decisions": [Any](),
                                 "limits": ["perBot": 4, "perPerson": 6, "asksPerBot": 4, "ignored": 3]] as [String: Any]]
    }

    private func deleteProject(_ style: String) throws {
        let root = "/teams/\(team)/mexerica-projects"
        let project: [String: Any] = [
            "id": "project-store", "name": "Loja de exemplo", "folder": "Mexerica/loja",
            "repos": [["fullName": "example/store", "branch": "main"]], "instructions": "Responda em português.",
            "visibility": "team", "memberIds": [String](), "createdBy": "507f1f77bcf86cd799439011", "canEdit": true, "revision": 1,
        ]
        responses["GET \(root)/capabilities"] = ["status": 200, "body": ["projects": 1, "botProjects": 1]]
        responses["GET \(root)"] = ["status": 200, "body": ["projects": [project]]]
        try write()
        launch(style, page: "agent")
        let entry = app.buttons["projects.entry"].firstMatch
        XCTAssertTrue(entry.waitForExistence(timeout: 25), app.debugDescription)
        entry.tap()
        let row = app.staticTexts["Loja de exemplo"].firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 10), app.debugDescription)
        row.tap()
        let edit = app.buttons["projects.edit"].firstMatch
        XCTAssertTrue(edit.waitForExistence(timeout: 10), app.debugDescription)
        edit.tap()
        XCTAssertTrue(app.textFields["projects.name"].waitForExistence(timeout: 10), app.debugDescription)
        let delete = app.buttons["projects.delete"].firstMatch
        reach(delete, "The project cannot be deleted")
        delete.tap()
        let words = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "As execuções de fluxos de trabalho ainda abertas são canceladas.")).firstMatch
        XCTAssertTrue(words.waitForExistence(timeout: 5), app.debugDescription)
        XCTAssertTrue(words.label.contains("Os trabalhos e os Bots dele continuam"), words.label)
        shot("apagar-projeto", style)

        responses["DELETE \(root)/project-store"] = ["status": 200, "body": ["ok": true]]
        responses["GET \(root)"] = ["status": 200, "body": ["projects": [Any]()]]
        try write()
        let confirm = app.buttons.matching(NSPredicate(format: "label == %@ AND identifier != %@", "Apagar projeto", "projects.delete")).firstMatch
        XCTAssertTrue(confirm.exists && confirm.isHittable, app.debugDescription)
        confirm.tap()
        XCTAssertTrue(app.textFields["projects.name"].waitForNonExistence(timeout: 10), app.debugDescription)
        shot("projeto-apagado", style)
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
        launch(style, page: "chats")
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

    private func launch(_ style: String, page: String) {
        app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(pt-BR)", "-AppleLocale", "pt_BR", "-preview-home", "-preview-no-push",
                               "-AppleInterfaceStyle", style, "-page", page]
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": live.path]
        app.launch()
    }

    private func shot(_ name: String, _ style: String) {
        sleep(1)
        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.name = "fechamento-\(name)-pt-BR"
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
