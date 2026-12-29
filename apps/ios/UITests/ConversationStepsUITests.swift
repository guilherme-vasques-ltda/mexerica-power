import XCTest

final class ConversationStepsUITests: XCTestCase {
    func testChecklistAndDelegatedWorkLeaveTheDraftIntact() throws {
        continueAfterFailure = false
        let team = "64b5f1c2e4b0a1d2c3e4f5a6"
        let child = "00000000-0000-4000-8000-000000000002"
        let fixture = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures/agent-summary-responses.json")
        var responses = try JSONSerialization.jsonObject(with: Data(contentsOf: fixture)) as! [String: Any]
        let key = "GET /agent/conversations/dock-a"
        let detail = responses[key] as! [String: Any]
        var body = detail["body"] as! [String: Any]
        body["runtimeState"] = ["schemaVersion": 2, "state": "idle", "phase": "idle"]
        body["inputRequests"] = []
        let parts: [[String: Any]] = [
            ["type": "tool-create_thread", "toolCallId": "child", "state": "output-available",
             "input": ["title": "Research"], "output": ["threadId": child]],
            ["type": "text", "text": "I sent this to Research."],
        ]
        body["messages"] = [
            ["id": "ask", "role": "user", "parts": [["type": "text", "text": "Check the sources"]]],
            ["id": "answer", "role": "assistant", "parts": parts],
        ]
        body["messageCount"] = 2
        body["messagesFirstIndex"] = 0
        responses[key] = ["status": 200, "body": body]
        responses["GET /agent/conversations"] = ["status": 200, "body": ["conversations": [body], "hasMore": false]]
        responses["GET /agent/conversations?pendingDecision=true"] = ["status": 200, "body": ["conversations": [], "hasMore": false]]
        let plan: [String: Any] = [
            "running": false, "message": ["id": "answer", "index": 1],
            "steps": [
                ["content": "Collect sources", "status": "completed"],
                ["content": "Compare authors", "status": "pending"],
            ],
        ]
        responses[key + "/work-plan"] = ["status": 200, "body": ["plan": plan]]
        var target = body
        target["sessionId"] = child
        target["title"] = "Research"
        target["runtimeState"] = ["schemaVersion": 2, "state": "active", "phase": "plan", "label": "Evaluating references"]
        responses["GET /agent/conversations/\(child)"] = ["status": 200, "body": target]
        let file = FileManager.default.temporaryDirectory.appending(path: "steps-\(UUID().uuidString).json")
        try JSONSerialization.data(withJSONObject: responses).write(to: file)
        defer { try? FileManager.default.removeItem(at: file) }
        let app = XCUIApplication()
        app.launchArguments = ["-preview-home", "-preview-no-push", "-open-links", "https://web.mexerica.app/teams/\(team)/agent/dock-a"]
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": file.path]
        app.launch()

        let work = app.buttons["chat.thread.\(child)"]
        XCTAssertTrue(work.waitForExistence(timeout: 10))
        let working = NSPredicate(format: "label CONTAINS %@", "Evaluating references")
        XCTAssertTrue(app.buttons.matching(working).firstMatch.waitForExistence(timeout: 10))
        let editor = app.textViews["Ask Mexerica anything…"].firstMatch
        XCTAssertTrue(editor.waitForExistence(timeout: 5))
        editor.tap()
        editor.typeText("Still writing")
        let steps = app.buttons["chat.steps"]
        XCTAssertTrue(steps.waitForExistence(timeout: 5))
        steps.tap()
        let rows = app.descendants(matching: .any)
        XCTAssertTrue(rows["chat.steps.row.1"].waitForExistence(timeout: 5))
        XCTAssertTrue(rows["chat.steps.row.1"].label.contains("Collect sources"))
        XCTAssertTrue(rows["chat.steps.row.2"].label.contains("Compare authors"))
        app.buttons["chat.steps.close"].tap()
        XCTAssertTrue(editor.waitForExistence(timeout: 5))
        XCTAssertEqual(editor.value as? String, "Still writing")
    }
}
