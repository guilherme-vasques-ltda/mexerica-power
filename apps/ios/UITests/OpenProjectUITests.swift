import XCTest

/// An open project form when the project changed, or the server stopped answering, meanwhile. Offline, with made-up data.
final class OpenProjectUITests: XCTestCase {
    private let root = "/teams/64b5f1c2e4b0a1d2c3e4f5a6/mexerica-projects"
    private let question = "Someone changed this at the same time. Try again."
    private var app: XCUIApplication!
    private var live: URL!
    private var sent: URL!
    private var responses: [String: Any] = [:]
    private var field: XCUIElement { app.textFields["projects.name"].firstMatch }

    override func setUpWithError() throws {
        continueAfterFailure = false
        live = FileManager.default.temporaryDirectory.appending(path: "project-\(UUID().uuidString).json")
        sent = live.deletingPathExtension().appendingPathExtension("jsonl")
        let fixture = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures/bot-desktop-responses.json")
        responses = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: fixture)) as? [String: Any])
        try answer("GET \(root)/capabilities", ["projects": 1, "botProjects": 1])
        try answer("GET \(root)", ["projects": [project("Store", revision: 1)]])
        app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(en)", "-AppleLocale", "en_US", "-preview-home", "-preview-no-push", "-page", "agent"]
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": live.path, "NUPHOS_PREVIEW_REQUESTS": sent.path]
        app.launch()
        tap(app.buttons["projects.entry"])
        tap(app.staticTexts["Store"])
        openForm()
    }

    override func tearDown() {
        try? FileManager.default.removeItem(at: live)
        try? FileManager.default.removeItem(at: sent)
    }

    func testAChangeMadeElsewhereIsNotOverwritten() throws {
        write(" 2")
        try answer("GET \(root)", ["projects": [project("Shop", revision: 2)]])
        try answer("PATCH \(root)/project-store", ["error": ["code": "project_changed", "message": ""]], status: 409)
        comeBack()
        tap(app.buttons["projects.save"])
        tap(app.alerts[question].buttons["Keep editing"])
        XCTAssertEqual(field.value as? String, "Store 2", "Keep editing lost the text")
        XCTAssertEqual(saves().map(\.revision), [1], "Not saved over the project the form opened with")
        tap(app.buttons["projects.save"])
        tap(app.alerts[question].buttons["Load latest version"])
        XCTAssertTrue(app.alerts[question].waitForNonExistence(timeout: 5))
        XCTAssertEqual(field.value as? String, "Shop")
        tap(app.navigationBars["Edit project"].buttons["Cancel"])
        XCTAssertTrue(field.waitForNonExistence(timeout: 10), "The latest version, untouched, asks before closing")

        openForm()
        write(" 2")
        try answer("GET \(root)", ["projects": [project("Market", revision: 3)]])
        tap(app.buttons["projects.save"])
        XCTAssertTrue(app.alerts[question].waitForExistence(timeout: 10), app.debugDescription)
        try answer("PATCH \(root)/project-store", project("Shop 2", revision: 4))
        tap(app.alerts[question].buttons["Save my version"])
        XCTAssertTrue(field.waitForNonExistence(timeout: 10), app.debugDescription)
        XCTAssertEqual(saves().last?.revision, 3)
        XCTAssertEqual(saves().last?.name, "Shop 2")
    }

    func testTheFormStaysWhenTheServerDoesNotAnswer() throws {
        write(" 2")
        let capabilities = "GET \(root)/capabilities"
        try answer(capabilities, ["error": ["message": "Not now"]], status: 503)
        comeBack()
        XCTAssertEqual(field.value as? String, "Store 2", "A check without an answer lost the text")
        try answer(capabilities, ["error": ["message": "Not found"]], status: 404)
        comeBack()
        XCTAssertTrue(field.waitForNonExistence(timeout: 10), "The server refused and the project still shows")
    }

    private func project(_ name: String, revision: Int) -> [String: Any] {
        ["id": "project-store", "name": name, "folder": "Mexerica/store", "repos": [["fullName": "example/store", "branch": "main"]],
         "instructions": "", "visibility": "team", "memberIds": [String](), "createdBy": "507f1f77bcf86cd799439011", "canEdit": true, "revision": revision]
    }

    private func answer(_ request: String, _ body: [String: Any], status: Int = 200) throws {
        responses[request] = ["status": status, "body": body]
        try JSONSerialization.data(withJSONObject: responses).write(to: live, options: .atomic)
    }

    private func saves() -> [(name: String?, revision: Int?)] {
        ((try? String(contentsOf: sent, encoding: .utf8)) ?? "").split(separator: "\n").compactMap {
            guard let line = try? JSONSerialization.jsonObject(with: Data($0.utf8)) as? [String: Any],
                  line["request"] as? String == "PATCH \(root)/project-store", let body = line["body"] as? [String: Any] else { return nil }
            return (body["name"] as? String, body["expectedRevision"] as? Int)
        }
    }

    private func openForm() {
        tap(app.buttons["projects.edit"])
        XCTAssertTrue(field.waitForExistence(timeout: 10), app.debugDescription)
    }

    /// Leaves the app and returns, which reads the projects again.
    private func comeBack() {
        XCUIDevice.shared.press(.home)
        XCTAssertTrue(app.wait(for: .runningBackground, timeout: 10) || app.state == .runningBackgroundSuspended)
        app.activate()
        XCTAssertTrue(app.wait(for: .runningForeground, timeout: 10))
        RunLoop.current.run(until: Date().addingTimeInterval(2))
    }

    /// The tap lands after a short text, so the caret is at its end.
    private func write(_ text: String) {
        tap(field)
        field.typeText(text)
    }

    private func tap(_ element: XCUIElement) {
        XCTAssertTrue(element.firstMatch.waitForExistence(timeout: 25), app.debugDescription)
        element.firstMatch.tap()
    }
}
