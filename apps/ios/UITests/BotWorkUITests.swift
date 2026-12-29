import XCTest

/// A child of an idle delegated task keeps moving while its Bot's chat stays open.
final class BotWorkUITests: XCTestCase {
    private let live = URL.temporaryDirectory.appending(path: "bot-work-\(UUID()).json")

    private func publish(waiting: Bool) throws {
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
                rows[i]["agentRuntime"] = "nuphos"
            case "t1":
                rows[i]["parentSessionId"] = "t2"
                if !waiting { rows[i].removeValue(forKey: "inputRequests") }
                rows[i]["runtimeState"] = ["schemaVersion": 2, "epoch": "test", "revision": waiting ? 2 : 1,
                                           "state": "active", "phase": "running"]
            case "t3":
                rows[i]["parentSessionId"] = "t2"
                rows[i]["agentRuntime"] = "nuphos"
            default: break
            }
        }
        body["conversations"] = rows
        response["body"] = body
        all["GET /agent/conversations"] = response
        try JSONSerialization.data(withJSONObject: all).write(to: live, options: .atomic)
    }

    func testTheChatTracksNestedWorkAndOpensTheChosenJob() throws {
        continueAfterFailure = false
        defer { try? FileManager.default.removeItem(at: live) }
        try publish(waiting: false)
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(pt-BR)", "-AppleLocale", "pt_BR", "-preview-home",
                               "-preview-no-push", "-no-animations", "-page", "chats"]
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": live.path]
        app.launch()
        let dock = app.buttons["home.dock.bots"]
        XCTAssertTrue(dock.waitForExistence(timeout: 20), "The Bots page did not load")
        let bot = app.staticTexts["Financeiro"].firstMatch
        // A loaded list row can sit behind the floating bar on smaller iPhones.
        for _ in 0..<4 {
            if bot.waitForExistence(timeout: 2), bot.isHittable, bot.frame.maxY <= dock.frame.minY { break }
            app.swipeUp(velocity: .slow)
        }
        XCTAssertTrue(bot.isHittable, "Financeiro is not reachable in the Bots list")
        XCTAssertLessThanOrEqual(bot.frame.maxY, dock.frame.minY, "The bar covers Financeiro")
        bot.tap()
        let transcript = app.collectionViews["chat.transcript"].descendants(matching: .any)
        let reply = transcript.matching(NSPredicate(format: "label CONTAINS 'Deixei na sua Caixa de entrada'")).firstMatch
        XCTAssertTrue(reply.waitForExistence(timeout: 15), "The Financeiro conversation did not open")
        let work = app.buttons["bot.work"]
        XCTAssertTrue(work.waitForExistence(timeout: 15), "Missing work summary in the open chat. Buttons: \(app.buttons.allElementsBoundByIndex.map(\.identifier))")
        XCTAssertTrue(work.label.contains("4820"), work.label)
        XCTAssertTrue(work.label.contains("trabalhando"), work.label)
        try shot("bot-trabalhando")
        try publish(waiting: true)
        let changed = expectation(for: NSPredicate(format: "label CONTAINS 'esperando'"), evaluatedWith: work)
        wait(for: [changed], timeout: 20)
        XCTAssertFalse(work.label.contains("trabalhando"), "The same task was counted twice")
        work.tap()
        let job = app.buttons["bot.work.job.t3"]
        XCTAssertTrue(job.waitForExistence(timeout: 10))
        XCTAssertTrue(app.buttons["bot.work.job.t1"].exists)
        try shot("bot-tarefas")
        job.tap()
        let result = transcript.matching(NSPredicate(format: "label CONTAINS 'Três itens venderam menos de 5 unidades'"))
        XCTAssertTrue(result.firstMatch.waitForExistence(timeout: 15), "The selected task's final reply did not appear")
    }

    private func shot(_ name: String) throws {
        let env = ProcessInfo.processInfo.environment
        guard let folder = env["NUPHOS_SHOTS"] else { return }
        let root = URL(filePath: folder)
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        let style = env["NUPHOS_SHOTS_STYLE"] ?? "claro"
        try XCUIScreen.main.screenshot().pngRepresentation.write(to: root.appending(path: "\(name)-\(style).png"))
    }
}
