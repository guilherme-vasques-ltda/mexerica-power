import XCTest

/// Berga on the Bots list (MEP-657), against the offline chats fixture with the server's Berga
/// routes: the row and its count, the proposals answered from the list, and the conversation.
final class BergaRowUITests: XCTestCase {
    private var live: URL!
    private var sent: URL!
    private var app: XCUIApplication!

    override func setUpWithError() throws {
        continueAfterFailure = false
        let fixture = URL(filePath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures/berga-responses.json")
        live = fixture.deletingLastPathComponent().appending(path: "berga-live-\(UUID().uuidString).json")
        sent = fixture.deletingLastPathComponent().appending(path: "berga-sent-\(UUID().uuidString).jsonl")
        try FileManager.default.copyItem(at: fixture, to: live)
    }

    override func tearDown() {
        try? FileManager.default.removeItem(at: live)
        try? FileManager.default.removeItem(at: sent)
    }

    private func launch(language: [String] = []) {
        app = XCUIApplication()
        app.launchArguments = ["-preview-home", "-preview-no-push", "-page", "chats"] + language
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": live.path, "NUPHOS_PREVIEW_REQUESTS": sent.path]
        app.launch()
    }

    private func requests() -> [[String: Any]] {
        ((try? String(contentsOf: sent, encoding: .utf8)) ?? "").split(separator: "\n").compactMap {
            try? JSONSerialization.jsonObject(with: Data($0.utf8)) as? [String: Any]
        }
    }

    func testTheRowCountsWhatWaitsAndAProposalIsAnsweredFromTheList() throws {
        launch()
        let row = app.buttons["berga.row"]
        XCTAssertTrue(row.waitForExistence(timeout: 10), "Berga is not on the Bots list")
        XCTAssertEqual(row.label, "Chat with Berga")
        let counted = NSPredicate(format: "value == '3 requests waiting for your decision'")
        XCTAssertEqual(XCTWaiter().wait(for: [expectation(for: counted, evaluatedWith: row)], timeout: 10), .completed, "The count is not Desktop's")

        app.buttons["berga.count"].tap()
        XCTAssertTrue(app.staticTexts["Pass to Agenda"].waitForExistence(timeout: 5), "The handoff is not listed")
        XCTAssertTrue(app.staticTexts["Jurídico"].exists, "The new specialist is not listed")
        app.buttons["berga.approve.p-handoff"].tap()

        let deadline = Date().addingTimeInterval(5)
        while Date() < deadline, !requests().contains(where: { $0["request"] as? String == "POST /teams/64b5f1c2e4b0a1d2c3e4f5a6/berga/proposals/p-handoff/answer" }) {
            RunLoop.current.run(until: Date().addingTimeInterval(0.2))
        }
        let answer = requests().first { $0["request"] as? String == "POST /teams/64b5f1c2e4b0a1d2c3e4f5a6/berga/proposals/p-handoff/answer" }
        XCTAssertEqual((answer?["body"] as? [String: Any])?["accept"] as? Bool, true, "The approval did not reach the server")

        // A new specialist asks first, as on Desktop.
        app.buttons["berga.approve.p-bot"].tap()
        XCTAssertTrue(app.alerts["Create Jurídico?"].waitForExistence(timeout: 5), "Creating a Bot did not ask first")
        app.alerts.buttons["Cancel"].tap()
    }

    func testTheRowOpensThePersonsConversation() throws {
        launch()
        let row = app.buttons["berga.row"]
        XCTAssertTrue(row.waitForExistence(timeout: 10))
        row.tap()
        XCTAssertTrue(app.staticTexts.containing(NSPredicate(format: "label CONTAINS 'separar os horários'")).firstMatch.waitForExistence(timeout: 10),
                      "Berga's conversation did not open")
    }

    func testAServerWithoutBergaShowsNoRow() throws {
        var responses = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: live)) as? [String: Any])
        responses.removeValue(forKey: "GET /teams/64b5f1c2e4b0a1d2c3e4f5a6/berga/capabilities")
        try JSONSerialization.data(withJSONObject: responses).write(to: live)
        launch()
        XCTAssertTrue(app.staticTexts["release-planning"].firstMatch.waitForExistence(timeout: 10), "The Bots list did not load")
        XCTAssertFalse(app.buttons["berga.row"].exists, "Berga shows on a server that does not offer it")
    }

    /// Screens for review in Portuguese, written to `BERGA_SHOTS` (`TEST_RUNNER_BERGA_SHOTS` to xcodebuild); skipped otherwise.
    func testScreensInPortuguese() throws {
        let path = ProcessInfo.processInfo.environment["BERGA_SHOTS"]
        try XCTSkipUnless(path != nil, "Screens are taken only when BERGA_SHOTS names a folder")
        let folder = URL(filePath: path!)
        func shot(_ name: String) throws {
            RunLoop.current.run(until: Date().addingTimeInterval(1))
            try XCUIScreen.main.screenshot().pngRepresentation.write(to: folder.appending(path: "\(name).png"))
        }
        launch(language: ["-AppleLanguages", "(pt-BR)", "-AppleLocale", "pt_BR"])
        XCTAssertTrue(app.buttons["berga.row"].waitForExistence(timeout: 10))
        try shot("ios-1-lista")
        app.buttons["berga.count"].tap()
        XCTAssertTrue(app.buttons["berga.approve.p-bot"].waitForExistence(timeout: 5))
        try shot("ios-2-pedidos")
        app.buttons["berga.approve.p-bot"].tap()
        XCTAssertTrue(app.alerts.firstMatch.waitForExistence(timeout: 5))
        try shot("ios-3-confirmar")
        app.alerts.buttons.element(boundBy: 0).tap()
        app.swipeDown(velocity: .fast)
        XCTAssertTrue(app.buttons["berga.row"].waitForExistence(timeout: 5))
        app.buttons["berga.row"].tap()
        XCTAssertTrue(app.staticTexts.containing(NSPredicate(format: "label CONTAINS 'separar os horários'")).firstMatch.waitForExistence(timeout: 10))
        try shot("ios-4-conversa")
    }
}
