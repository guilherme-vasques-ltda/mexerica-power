import XCTest

/// A project receives a job from Financeiro with two subtasks, only the root names the project.
final class ProjectWorkUITests: XCTestCase {
    private var app: XCUIApplication!

    override func setUpWithError() throws {
        continueAfterFailure = false
        let fixture = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures/mexerica-home-responses.json")
        var all = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: fixture)) as? [String: Any])
        var response = try XCTUnwrap(all["GET /agent/conversations"] as? [String: Any])
        var body = try XCTUnwrap(response["body"] as? [String: Any])
        var rows = try XCTUnwrap(body["conversations"] as? [[String: Any]])
        for i in rows.indices {
            switch rows[i]["sessionId"] as? String {
            case "t2":
                rows[i]["parentSessionId"] = "financeiro"
                rows[i]["mexericaProjectId"] = "loja"
                rows[i]["runtimeState"] = ["schemaVersion": 2, "epoch": "test", "revision": 1,
                                           "state": "active", "phase": "working"]
            case "t1", "t3":
                rows[i]["parentSessionId"] = "t2"
                rows[i]["agentRuntime"] = "nuphos"
            default: break
            }
        }
        body["conversations"] = rows
        response["body"] = body
        all["GET /agent/conversations"] = response
        let root = "GET /teams/64b5f1c2e4b0a1d2c3e4f5a6/mexerica-projects"
        let project: [String: Any] = [
            "id": "loja", "name": "Loja virtual", "folder": "Mexerica/loja", "repos": [String](), "instructions": "",
            "visibility": "team", "memberIds": [String](), "createdBy": "ana", "canEdit": true, "revision": 1
        ]
        all["\(root)/capabilities"] = ["status": 200, "body": ["projects": 1, "botProjects": 1]]
        all[root] = ["status": 200, "body": ["projects": [project]]]
        let live = URL.temporaryDirectory.appending(path: "project-work-\(UUID()).json")
        try JSONSerialization.data(withJSONObject: all).write(to: live, options: .atomic)
        addTeardownBlock { try? FileManager.default.removeItem(at: live) }
        app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(en)", "-AppleLocale", "en_US", "-preview-home",
                               "-preview-no-push", "-no-animations", "-page", "agent"]
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": live.path]
        app.launch()
        let entry = app.buttons["projects.entry"].firstMatch
        XCTAssertTrue(entry.waitForExistence(timeout: 20))
        entry.tap()
        let store = text("Loja virtual")
        XCTAssertTrue(store.waitForExistence(timeout: 10))
        store.tap()
    }

    func testProjectIncludesEveryJobAndOpensTheSelectedSubtask() {
        let root = app.buttons["projects.job.t2"]
        XCTAssertTrue(root.waitForExistence(timeout: 15))
        XCTAssertTrue(root.label.contains("Working now"), root.label)
        let waiting = app.buttons["projects.job.t1"]
        XCTAssertTrue(waiting.label.contains("Waiting for you"), waiting.label)
        let finished = app.buttons["projects.job.t3"]
        XCTAssertTrue(finished.label.contains("Financeiro"), finished.label)
        XCTAssertLessThan(root.frame.minY, finished.frame.minY)
        let counts = app.descendants(matching: .any)["projects.counts.loja"].firstMatch
        XCTAssertTrue(counts.label.contains("1 working"), counts.label)
        XCTAssertTrue(counts.label.contains("1 waiting"), counts.label)
        XCTAssertFalse(app.buttons["projects.job.t4"].exists)
        finished.tap()
        XCTAssertTrue(text("Novembro fechou com 412 pedidos").waitForExistence(timeout: 15))
    }

    func testProjectOpensTheBotInItsOwnChat() {
        let bot = app.buttons["projects.bot.financeiro"]
        XCTAssertTrue(bot.waitForExistence(timeout: 15))
        bot.tap()
        XCTAssertTrue(text("O saldo do dia").waitForExistence(timeout: 15))
    }

    private func text(_ part: String) -> XCUIElement {
        app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", part)).firstMatch
    }
}
