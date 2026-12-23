import XCTest

/// Proof only, never merged: the plan-progress card and its list with Revoke, in Brazilian Portuguese.
/// Every name and id is fictional.
final class ProvaPlanoPtUITests: XCTestCase {
    private let team = "64b5f1c2e4b0a1d2c3e4f5a6"
    private var app: XCUIApplication!
    private var live: URL!
    private var sent: URL!

    override func setUpWithError() throws {
        continueAfterFailure = false
        live = FileManager.default.temporaryDirectory.appending(path: "prova-\(UUID().uuidString).json")
        sent = FileManager.default.temporaryDirectory.appending(path: "prova-sent-\(UUID().uuidString).jsonl")
    }

    override func tearDown() {
        try? FileManager.default.removeItem(at: live)
        try? FileManager.default.removeItem(at: sent)
    }

    func testCardLight() throws { try card("Light") }
    func testCardDark() throws { try card("Dark") }
    func testListLight() throws { try list("Light") }
    func testListDark() throws { try list("Dark") }

    private func card(_ style: String) throws {
        var responses = try fixture("dock-responses.json")
        let key = "GET /agent/conversations/dock-a"
        var entry = try XCTUnwrap(responses[key] as? [String: Any])
        var body = try XCTUnwrap(entry["body"] as? [String: Any])
        let now = Date().timeIntervalSince1970 * 1000
        func messages(_ state: String) -> [[String: Any]] {
            [["id": "u1", "role": "user", "parts": [["type": "text", "text": "Como está o plano de lançamento?"]]],
             ["id": "a1", "role": "assistant", "parts": [
                ["type": "text", "text": "Vou ver o andamento do plano."],
                ["type": "dynamic-tool", "toolName": "plugin_status", "toolCallId": "call-plan", "state": state,
                 "input": ["label": "Ver o andamento do plano"], "approval": ["id": "approval-plan"]]]]]
        }
        body["messages"] = messages("approval-requested")
        body["messagesFirstIndex"] = 0
        body["messageCount"] = 2
        body["isOwner"] = true
        body["readOnly"] = false
        body["agentRuntime"] = "claude-code"
        body["runtimeState"] = [
            "schemaVersion": 2, "epoch": "prova", "revision": 1, "state": "active", "phase": "running",
            "actions": ["send": true, "cancel": true, "reply": true, "steer": false],
            "requests": [["waitId": "w1", "kind": "agent-permission", "ref": "call-plan", "toolCall": [
                "title": "plugin_status",
                "planStatus": ["capability": "plan-status-approval-v1", "planRef": "ab12cd34", "botName": "Bot de exemplo",
                               "waitUntil": now + 600_000, "sevenDaysUntil": now + 604_800_000]]]]]
        entry["body"] = body
        responses[key] = entry
        // The chat list is polled too: it must report this same turn, or the card stops being answerable.
        var list = try XCTUnwrap(responses["GET /agent/conversations"] as? [String: Any])
        var listing = try XCTUnwrap(list["body"] as? [String: Any])
        var chats = try XCTUnwrap(listing["conversations"] as? [[String: Any]])
        for at in chats.indices where chats[at]["sessionId"] as? String == "dock-a" { chats[at]["runtimeState"] = body["runtimeState"] }
        listing["conversations"] = chats
        list["body"] = listing
        responses["GET /agent/conversations"] = list
        responses["POST /agent/conversations/dock-a/tool-approvals/call-plan"] = ["status": 200, "body": ["ok": true]]
        try write(responses)
        launch(style, ["-open-links", "https://web.mexerica.app/teams/\(team)/agent/dock-a"])

        let seven = app.buttons["plan-status-seven-days"]
        XCTAssertTrue(seven.waitForExistence(timeout: 25), app.debugDescription)
        XCTAssertTrue(app.buttons["plan-status-once"].isSelected, "Only this time is not the first choice")
        shot("plano-cartao-uma-vez", style)
        seven.tap()
        XCTAssertTrue(seven.isSelected)
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@", "Prazo previsto")).firstMatch.waitForExistence(timeout: 5))
        shot("plano-cartao-7-dias", style)
        app.buttons["plan-status-confirm"].tap()
        XCTAssertTrue(seven.waitForNonExistence(timeout: 10), "The card outlived its answer")
        let log = try String(contentsOf: sent, encoding: .utf8)
        XCTAssertTrue(log.contains("sevenDays") && log.contains("tool-approvals"), "The answer does not name the seven days")
    }

    private func list(_ style: String) throws {
        let route = "/mexerica-plugins/\(team)/plan-status/bot-plain"
        var responses = try details()
        let until = Date().timeIntervalSince1970 * 1000 + 604_800_000
        responses["GET \(route)"] = ["status": 200, "body": ["rules": [
            ["id": "r1", "planRef": "ab12cd34", "expiresAt": until], ["id": "r2", "planRef": "ef56ab78", "expiresAt": until - 172_800_000]]]]
        responses["DELETE \(route)/r1"] = ["status": 200, "body": ["revoked": true]]
        try write(responses)
        openDetails(style)
        let revoke = app.buttons["plan-status-revoke-r1"]
        reach(revoke)
        shot("plano-lista", style)
        revoke.tap()
        let ask = app.alerts.firstMatch
        XCTAssertTrue(ask.waitForExistence(timeout: 5), "Revoke does not ask first")
        shot("plano-revogar-confirma", style)
        responses["GET \(route)"] = ["status": 200, "body": ["rules": [["id": "r2", "planRef": "ef56ab78", "expiresAt": until - 172_800_000]]]]
        try write(responses)
        ask.buttons["Revogar"].tap()
        XCTAssertTrue(revoke.waitForNonExistence(timeout: 10), "The revoked plan stays in the list")
        XCTAssertTrue(app.buttons["plan-status-revoke-r2"].exists, "The other plan left too")
        shot("plano-revogado", style)
    }

    /// The owner's Bot, as `BotDetailsRuntimeUITests` builds it.
    private func details() throws -> [String: Any] {
        var responses = try fixture("bot-desktop-responses.json")
        var chat = try XCTUnwrap(responses["GET /agent/conversations/chat-bot-plain"] as? [String: Any])
        var body = try XCTUnwrap(chat["body"] as? [String: Any])
        body["botId"] = "bot-plain"
        chat["body"] = body
        responses["GET /agent/conversations/chat-bot-plain"] = chat
        let listing = try XCTUnwrap((responses["GET /agent/conversations"] as? [String: Any])?["body"] as? [String: Any])
        var bot = try XCTUnwrap(listing["conversations"] as? [[String: Any]])[1]
        bot["messages"] = body["messages"]
        bot["messagesFirstIndex"] = 0
        bot["isOwner"] = true
        bot["canManage"] = true
        bot["readOnly"] = false
        responses["GET /agent/conversations/bot-plain"] = ["status": 200, "body": bot]
        responses["GET /agent/conversations/chat-bot-plain/agents"] = ["status": 200, "body": ["agents": [
            ["sessionId": "bot-plain", "title": "Release notes", "ownerId": "507f1f77bcf86cd799439011"]]]]
        responses["GET /agent/triggers"] = ["status": 200, "body": [Any]()]
        return responses
    }

    private func openDetails(_ style: String) {
        launch(style, ["-page", "chats"])
        let row = app.staticTexts["Release notes"].firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 20))
        row.tap()
        let entry = app.buttons["bot-details-entry"]
        XCTAssertTrue(entry.waitForExistence(timeout: 15))
        entry.tap()
        XCTAssertTrue(app.descendants(matching: .any)["bot-details-runtime"].waitForExistence(timeout: 15))
    }

    private func reach(_ element: XCUIElement) {
        _ = element.waitForExistence(timeout: 5)
        for _ in 0..<12 where !(element.exists && element.isHittable) { app.swipeUp(velocity: .slow) }
        XCTAssertTrue(element.exists && element.isHittable, app.debugDescription)
    }

    private func launch(_ style: String, _ arguments: [String]) {
        app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(pt-BR)", "-AppleLocale", "pt_BR", "-preview-home", "-preview-no-push",
                               "-AppleInterfaceStyle", style] + arguments
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": live.path, "NUPHOS_PREVIEW_REQUESTS": sent.path]
        app.launch()
    }

    private func fixture(_ name: String) throws -> [String: Any] {
        let file = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appending(path: "tests/fixtures/\(name)")
        return try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: file)) as? [String: Any])
    }

    private func write(_ responses: [String: Any]) throws {
        try JSONSerialization.data(withJSONObject: responses).write(to: live, options: .atomic)
    }

    private func shot(_ name: String, _ style: String) {
        sleep(1)
        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.name = "\(name)-pt-BR-\(style == "Dark" ? "escuro" : "claro")"
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
