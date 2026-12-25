import XCTest

/// A contact's history: the newest line, which the server keeps last, comes first on the page and shows on the list,
/// and a new line goes after the others. Offline, with made-up data.
final class PersonHistoryUITests: XCTestCase {
    private let people = "/teams/64b5f1c2e4b0a1d2c3e4f5a6/personal-people/v1"
    private var app: XCUIApplication!
    private var live: URL!
    private var sent: URL!

    override func setUpWithError() throws {
        continueAfterFailure = false
        live = FileManager.default.temporaryDirectory.appending(path: "history-\(UUID().uuidString).json")
        sent = live.deletingPathExtension().appendingPathExtension("jsonl")
        let fixture = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures/bot-desktop-responses.json")
        var responses = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: fixture)) as? [String: Any])
        let log = [["id": "l1", "at": "2026-12-01T10:00:00Z", "text": "Older line"], ["id": "l2", "at": "2026-12-20T10:00:00Z", "text": "Newer line"]]
        let person: [String: Any] = ["id": "p1", "rev": 1, "name": "Clara", "relation": "Market", "notes": "", "log": log]
        func answer(_ request: String, _ body: [String: Any]) { responses[request] = ["status": 200, "body": body] }
        answer("GET \(people)/capability", ["personalPeople": true, "version": 1, "personExtras": 1, "personLog": 1])
        answer("GET \(people)/snapshot", ["revision": 1, "people": [person]])
        answer("POST \(people)/apply", ["revision": 2])
        try JSONSerialization.data(withJSONObject: responses).write(to: live, options: .atomic)
    }

    override func tearDown() {
        try? FileManager.default.removeItem(at: live)
        try? FileManager.default.removeItem(at: sent)
    }

    func testTheNewestLineComesFirstAndANewOneGoesLast() throws {
        openContact(showing: "Newer line")
        let newer = app.staticTexts["Newer line"].firstMatch
        let older = app.staticTexts["Older line"].firstMatch
        XCTAssertTrue(newer.waitForExistence(timeout: 10) && older.exists, app.debugDescription)
        XCTAssertLessThan(newer.frame.maxY, older.frame.minY, "The oldest line comes first")

        let field = app.textFields["Add to history…"].firstMatch
        tap(field)
        field.typeText("Third")
        tap(app.buttons["Add"])
        let deadline = Date().addingTimeInterval(10)
        while Date() < deadline, sentLines() == nil { RunLoop.current.run(until: Date().addingTimeInterval(0.2)) }
        XCTAssertEqual(sentLines(), ["Older line", "Newer line", "Third"])
    }

    func testALineBeingTypedStaysWhenGoingBackToTheList() throws {
        openContact(showing: "Newer line")
        let field = app.textFields["Add to history…"].firstMatch
        tap(field)
        field.typeText("Call back")
        tap(app.navigationBars["Clara"].buttons.firstMatch)
        XCTAssertTrue(field.waitForNonExistence(timeout: 10), app.debugDescription)
        tap(row)
        XCTAssertTrue(field.waitForExistence(timeout: 10), app.debugDescription)
        XCTAssertEqual(field.value as? String, "Call back")
        XCTAssertNil(sentLines(), "Going back sent something")
    }

    private var row: XCUIElement { app.buttons.matching(NSPredicate(format: "label CONTAINS 'Clara'")).firstMatch }

    /// Opens Clara from the list, where her newest line shows under her name.
    private func openContact(showing line: String) {
        app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(en)", "-AppleLocale", "en_US", "-preview-home", "-preview-no-push", "-page", "chats"]
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": live.path, "NUPHOS_PREVIEW_REQUESTS": sent.path]
        app.launch()
        tap(app.buttons["home.shortcuts.button"])
        tap(app.buttons["home.shortcut.people"])
        XCTAssertTrue(row.waitForExistence(timeout: 25), app.debugDescription)
        XCTAssertTrue(row.label.contains(line), "The list shows \(row.label)")
        row.tap()
    }

    private func sentLines() -> [String]? {
        ((try? String(contentsOf: sent, encoding: .utf8)) ?? "").split(separator: "\n").compactMap {
            try? JSONSerialization.jsonObject(with: Data($0.utf8)) as? [String: Any]
        }.first { $0["request"] as? String == "POST \(people)/apply" }.flatMap {
            (($0["body"] as? [String: Any])?["fields"] as? [String: Any])?["log"] as? [[String: Any]]
        }?.compactMap { $0["text"] as? String }
    }

    private func tap(_ element: XCUIElement) {
        XCTAssertTrue(element.firstMatch.waitForExistence(timeout: 25), app.debugDescription)
        element.firstMatch.tap()
    }
}
