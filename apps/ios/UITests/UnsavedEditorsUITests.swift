import XCTest

/// Leaving a note, a contact or a project with something written and not saved asks first, and the swipe down is held;
/// with nothing to lose both close at once. Offline, with made-up data.
final class UnsavedEditorsUITests: XCTestCase {
    private let team = "/teams/64b5f1c2e4b0a1d2c3e4f5a6"
    private let question = "Discard changes?"
    private var app: XCUIApplication!
    private var live: URL!
    private var sent: URL!
    private var responses: [String: Any] = [:]

    override func setUpWithError() throws {
        continueAfterFailure = false
        live = FileManager.default.temporaryDirectory.appending(path: "unsaved-\(UUID().uuidString).json")
        sent = live.deletingPathExtension().appendingPathExtension("jsonl")
        let fixture = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures/bot-desktop-responses.json")
        responses = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: fixture)) as? [String: Any])
    }

    override func tearDown() {
        try? FileManager.default.removeItem(at: live)
        try? FileManager.default.removeItem(at: sent)
    }

    func testANoteAsksOnlyWhenSomethingWouldBeLost() throws {
        let notes = "\(team)/personal-notes/v1"
        let note: [String: Any] = ["id": "n1", "rev": 1, "title": "Market", "body": "Fruit", "category": "Shopping"]
        try answer("GET \(notes)/capability", ["personalNotes": true, "version": 1, "noteExtras": 1])
        try answer("GET \(notes)/notes", ["notes": [note]])
        try answer("GET \(notes)/notes/n1", note)
        try answer("POST \(notes)/apply", ["error": ["code": "personal_notes_gone", "message": ""]], status: 409)
        launch(page: "chats")
        tap(app.buttons["home.shortcuts.button"])
        tap(app.buttons["home.shortcut.notes"])
        let title = app.textFields["Title"].firstMatch
        func open() { tap(button("Market")); XCTAssertTrue(title.waitForExistence(timeout: 10)) }

        open()
        pullDown("Edit note")
        closes("Edit note", "The swipe is held with nothing changed")
        tap(app.navigationBars["Notes"].buttons["New note"])
        cancel("New note")
        closes("New note", "An empty new note asks")

        open()
        write(" 2", in: title)
        asksAndKeeps("Edit note")
        XCTAssertEqual(title.value as? String, "Market 2", "Keep editing lost the text")
        erase(2, in: title)
        cancel("Edit note")
        closes("Edit note", "Text put back as it was asks")

        open()
        write(" 2", in: title)
        cancel("Edit note")
        tap(app.alerts[question].buttons["Discard"])
        closes("Edit note", "Discard does not leave")
        XCTAssertFalse(requests().contains("POST \(notes)/apply"), "Leaving sent something")

        // Removed on another device: with the text as it was opened, it still exists only here.
        open()
        write(" 2", in: title)
        tap(app.navigationBars["Edit note"].buttons["Save"])
        XCTAssertTrue(app.staticTexts["This note was removed elsewhere. Your draft is still here."].waitForExistence(timeout: 10))
        erase(2, in: title)
        asksAndKeeps("Edit note")
        try answer("POST \(notes)/apply", ["id": "n2", "rev": 1])
        tap(button("Save as new note"))
        closes("Edit note", "A saved note stays open")
        closes("New note", "A saved note stays open")
    }

    func testAContactAsksOnlyWhenSomethingWouldBeLost() throws {
        let people = "\(team)/personal-people/v1"
        let person: [String: Any] = ["id": "p1", "rev": 1, "name": "Clara", "relation": "Market", "notes": ""]
        try answer("GET \(people)/capability", ["personalPeople": true, "version": 1, "personExtras": 1, "personLog": 1])
        try answer("GET \(people)/snapshot", ["revision": 1, "people": [person]])
        launch(page: "chats")
        tap(app.buttons["home.shortcuts.button"])
        tap(app.buttons["home.shortcut.people"])
        tap(button("Clara"))
        let name = app.textFields["Name"].firstMatch
        func open() { tap(app.navigationBars["Clara"].buttons["Edit"]); XCTAssertTrue(name.waitForExistence(timeout: 10)) }

        open()
        pullDown("Edit contact")
        closes("Edit contact", "The swipe is held with nothing changed")
        open()
        write(" 2", in: name)
        asksAndKeeps("Edit contact")
        erase(2, in: name)
        cancel("Edit contact")
        closes("Edit contact", "Text put back as it was asks")
        open()
        write(" 2", in: name)
        cancel("Edit contact")
        tap(app.alerts[question].buttons["Discard"])
        closes("Edit contact", "Discard does not leave")
        XCTAssertFalse(requests().contains("POST \(people)/apply"), "Leaving sent something")
    }

    func testAProjectAsksOnlyWhenSomethingWouldBeLost() throws {
        let root = "\(team)/mexerica-projects"
        let project: [String: Any] = [
            "id": "project-store", "name": "Store", "folder": "Mexerica/store", "repos": [["fullName": "example/store", "branch": "main"]],
            "instructions": "", "visibility": "team", "memberIds": [String](), "createdBy": "507f1f77bcf86cd799439011", "canEdit": true, "revision": 1,
        ]
        try answer("GET \(root)/capabilities", ["projects": 1, "botProjects": 1])
        try answer("GET \(root)", ["projects": [project]])
        try answer("PATCH \(root)/project-store", ["error": ["message": "Not now"]], status: 500)
        launch(page: "agent")
        tap(app.buttons["projects.entry"])
        tap(app.staticTexts["Store"])
        let name = app.textFields["projects.name"].firstMatch
        func open() { tap(app.buttons["projects.edit"]); XCTAssertTrue(name.waitForExistence(timeout: 10)) }

        open()
        pullDown("Edit project")
        closes("Edit project", "The swipe is held with nothing changed")
        open()
        tap(app.buttons["projects.addRepo"])
        tap(app.navigationBars["GitHub repositories"].buttons.firstMatch)
        XCTAssertTrue(app.navigationBars["Edit project"].waitForExistence(timeout: 5), app.debugDescription)
        cancel("Edit project")
        closes("Edit project", "A look at the repositories asks")

        open()
        write(" 2", in: name)
        asksAndKeeps("Edit project")
        tap(app.buttons["projects.save"])
        let failure = app.alerts.matching(NSPredicate(format: "label BEGINSWITH 'Could not save the project'")).firstMatch
        tap(failure.buttons["OK"])
        asksAndKeeps("Edit project")
        XCTAssertEqual(name.value as? String, "Store 2", "The failed save lost the text")

        // Deleting has its own question, and leaves without this one.
        try answer("DELETE \(root)/project-store", ["ok": true])
        try answer("GET \(root)", ["projects": [Any]()])
        let delete = app.buttons["projects.delete"].firstMatch
        for _ in 0..<8 where !(delete.exists && delete.isHittable && delete.frame.maxY < 760) { app.swipeUp(velocity: .slow) }
        tap(delete)
        tap(app.buttons.matching(NSPredicate(format: "label == 'Delete project' AND identifier != 'projects.delete'")).firstMatch)
        closes("Edit project", "A deleted project stays open")
    }

    private func launch(page: String) {
        app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(en)", "-AppleLocale", "en_US", "-preview-home", "-preview-no-push", "-page", page]
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": live.path, "NUPHOS_PREVIEW_REQUESTS": sent.path]
        app.launch()
    }

    private func answer(_ request: String, _ body: [String: Any], status: Int = 200) throws {
        responses[request] = ["status": status, "body": body]
        try JSONSerialization.data(withJSONObject: responses).write(to: live, options: .atomic)
    }

    private func requests() -> [String] {
        ((try? String(contentsOf: sent, encoding: .utf8)) ?? "").split(separator: "\n").compactMap {
            (try? JSONSerialization.jsonObject(with: Data($0.utf8)) as? [String: Any])?["request"] as? String
        }
    }

    private func button(_ title: String) -> XCUIElement {
        app.buttons.matching(NSPredicate(format: "label CONTAINS %@", title)).firstMatch
    }

    private func tap(_ element: XCUIElement) {
        XCTAssertTrue(element.firstMatch.waitForExistence(timeout: 25), app.debugDescription)
        element.firstMatch.tap()
    }

    /// The tap lands after a short text, so the caret is at its end.
    private func write(_ text: String, in field: XCUIElement) {
        tap(field)
        field.typeText(text)
    }

    private func erase(_ count: Int, in field: XCUIElement) {
        write(String(repeating: XCUIKeyboardKey.delete.rawValue, count: count), in: field)
    }

    private func cancel(_ sheet: String) { tap(app.navigationBars[sheet].buttons["Cancel"]) }

    private func pullDown(_ sheet: String) {
        let bar = app.navigationBars[sheet]
        XCTAssertTrue(bar.waitForExistence(timeout: 10), app.debugDescription)
        bar.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
            .press(forDuration: 0.05, thenDragTo: app.windows.firstMatch.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.95)))
    }

    /// The swipe leaves the sheet where it is, Cancel asks, and Keep editing stays.
    private func asksAndKeeps(_ sheet: String) {
        pullDown(sheet)
        XCTAssertFalse(app.navigationBars[sheet].waitForNonExistence(timeout: 2), "The swipe closed \(sheet)")
        cancel(sheet)
        tap(app.alerts[question].buttons["Keep editing"])
        XCTAssertTrue(app.alerts[question].waitForNonExistence(timeout: 5))
        XCTAssertTrue(app.navigationBars[sheet].exists, "Keep editing closed \(sheet)")
    }

    private func closes(_ sheet: String, _ problem: String) {
        XCTAssertTrue(app.navigationBars[sheet].waitForNonExistence(timeout: 10), "\(problem): \(app.debugDescription)")
        XCTAssertFalse(app.alerts.firstMatch.exists, problem)
    }
}
