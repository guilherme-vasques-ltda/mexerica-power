import XCTest

/// Versions in Edit Bot (MEP-1792): reading an earlier text and restoring it, edits that hold it back, and an older
/// server. Offline, in Brazilian Portuguese, with a fictional Bot.
final class InstructionVersionsUITests: XCTestCase {
    private let root = "/agent/conversations/bot-plain/instructions/versions"
    private let newest = "Você cuida dos pedidos da Padaria Sol.\nResponda com carinho e frases curtas."
    private let earlier = "Você cuida dos pedidos da Padaria Sol.\nConfirme o endereço antes de fechar."
    private var app: XCUIApplication!
    private var live: URL!
    private var responses: [String: Any] = [:]

    override func setUpWithError() throws {
        continueAfterFailure = false
        live = FileManager.default.temporaryDirectory.appending(path: "instruction-versions-\(UUID().uuidString).json")
        responses = try details()
        announce(1)
        responses["GET \(root)"] = answer(["items": [
            ["revision": 3, "source": "person", "createdAt": "2026-12-20T15:00:00.000Z"],
            ["revision": 2, "source": "card", "createdAt": "2026-12-18T15:30:00.000Z"],
            ["revision": 1, "source": "earlier"],
        ]])
        responses["GET \(root)/2"] = answer(["item": ["revision": 2, "source": "card", "instructions": earlier]])
        responses["GET \(root)/3"] = answer(["item": ["revision": 3, "source": "person", "instructions": newest]])
        responses["DELETE \(root)/2"] = answer(["deleted": true])
        responses["POST \(root)/2/restore"] = answer(["instructions": earlier, "revision": 4])
    }

    override func tearDown() { try? FileManager.default.removeItem(at: live) }

    func testRestoreLight() throws { try restore("Light") }
    func testRestoreDark() throws { try restore("Dark") }

    func testUnsavedTextHoldsTheRestoreBack() throws {
        try openEditor("Light")
        let text = app.textViews["edit-bot-instructions"]
        text.tap()
        text.typeText("Oi. ")
        openEarlier("Light")
        XCTAssertFalse(app.buttons["instruction-version-restore"].isEnabled)
        XCTAssertTrue(app.staticTexts["Salve ou desfaça suas edições antes de restaurar uma versão."].exists)
        shot("unsaved", "Light")
    }

    func testDeleteLight() throws { try delete("Light") }
    func testDeleteDark() throws { try delete("Dark") }

    func testAnOlderServerShowsNoVersions() throws {
        announce(nil)
        try openEditor("Light")
        XCTAssertFalse(app.buttons["instruction-versions-open"].waitForExistence(timeout: 5))
    }

    private func restore(_ style: String) throws {
        try openEditor(style)
        let name = app.textFields["edit-bot-name"]
        name.tap()
        name.typeText(" v2")
        let named = name.value as? String
        openEarlier(style)
        let restore = app.buttons["instruction-version-restore"]
        XCTAssertTrue(restore.isEnabled)
        shot("text", style)
        restore.tap()
        let confirm = app.alerts.buttons["Restaurar"]
        XCTAssertTrue(confirm.waitForExistence(timeout: 5), app.debugDescription)
        shot("confirm", style)
        confirm.tap()
        let text = app.textViews["edit-bot-instructions"]
        let restored = expectation(for: NSPredicate(format: "value == %@", earlier), evaluatedWith: text)
        wait(for: [restored], timeout: 10)
        XCTAssertEqual(name.value as? String, named, "Restoring dropped the name being edited")
        shot("restored", style)
    }

    private func delete(_ style: String) throws {
        try openEditor(style)
        openEarlier(style)
        let delete = app.buttons["instruction-version-delete"]
        XCTAssertTrue(delete.isHittable)
        delete.tap()
        let confirm = app.alerts.buttons["Excluir versão"]
        XCTAssertTrue(confirm.waitForExistence(timeout: 5), app.debugDescription)
        shot("delete-confirm", style)
        responses["GET \(root)"] = answer(["items": [
            ["revision": 3, "source": "person", "createdAt": "2026-12-20T15:00:00.000Z"],
            ["revision": 1, "source": "earlier"],
        ]])
        try write()
        confirm.tap()
        XCTAssertTrue(app.buttons["instruction-version-1"].waitForExistence(timeout: 10), app.debugDescription)
        XCTAssertFalse(app.buttons["instruction-version-2"].exists)
        shot("deleted", style)
    }

    private func openEarlier(_ style: String) {
        let open = app.buttons["instruction-versions-open"]
        XCTAssertTrue(open.waitForExistence(timeout: 10), app.debugDescription)
        for _ in 0..<5 where !open.isHittable { app.swipeUp(velocity: .slow) }
        shot("editor", style)
        open.tap()
        let second = app.buttons["instruction-version-2"]
        XCTAssertTrue(second.waitForExistence(timeout: 10), app.debugDescription)
        shot("list", style)
        second.tap()
        XCTAssertTrue(app.staticTexts["instruction-version-text"].waitForExistence(timeout: 10), app.debugDescription)
    }

    private func openEditor(_ style: String) throws {
        try openDetails(style)
        let edit = app.buttons["bot-edit-entry"]
        XCTAssertTrue(edit.waitForExistence(timeout: 10))
        edit.tap()
        XCTAssertTrue(app.textFields["edit-bot-name"].waitForExistence(timeout: 10))
    }

    private func answer(_ body: [String: Any]) -> [String: Any] { ["status": 200, "body": body] }

    private func announce(_ version: Int?) {
        let key = "GET /agent/bots/capabilities"
        var body = (responses[key] as? [String: Any])?["body"] as? [String: Any] ?? [:]
        body["instructionVersions"] = version
        body["instructionVersionDelete"] = version
        responses[key] = answer(body)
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
        var listing = try XCTUnwrap((responses["GET /agent/conversations"] as? [String: Any])?["body"] as? [String: Any])
        var rows = try XCTUnwrap(listing["conversations"] as? [[String: Any]])
        rows[1]["instructions"] = newest
        listing["conversations"] = rows
        responses["GET /agent/conversations"] = answer(listing)
        var bot = rows[1]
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

    private func write() throws { try JSONSerialization.data(withJSONObject: responses).write(to: live, options: .atomic) }

    private func shot(_ name: String, _ style: String) {
        sleep(1)
        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.name = "instruction-versions-\(name)-pt-BR-\(style.lowercased())"
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
