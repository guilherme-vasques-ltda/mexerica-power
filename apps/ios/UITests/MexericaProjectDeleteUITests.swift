import XCTest

/// Deleting a project (MEP-500): the question opens beside its button, says what happens, and the list comes back.
/// Offline, in Brazilian Portuguese, with a fictional project.
final class MexericaProjectDeleteUITests: XCTestCase {
    private let root = "/teams/64b5f1c2e4b0a1d2c3e4f5a6/mexerica-projects"
    private var app: XCUIApplication!
    private var live: URL!
    private var responses: [String: Any] = [:]

    override func setUpWithError() throws {
        continueAfterFailure = false
        live = FileManager.default.temporaryDirectory.appending(path: "project-delete-\(UUID().uuidString).json")
        let fixture = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures/bot-desktop-responses.json")
        responses = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: fixture)) as? [String: Any])
    }

    override func tearDown() { try? FileManager.default.removeItem(at: live) }

    func testDeleteLight() throws { try delete("Light") }
    func testDeleteDark() throws { try delete("Dark") }

    func testProvaMemberSwitchLight() throws { try memberSwitch("Light") }
    func testProvaMemberSwitchDark() throws { try memberSwitch("Dark") }

    private func memberSwitch(_ style: String) throws {
        let project: [String: Any] = [
            "id": "project-store", "name": "Loja de exemplo", "folder": "Mexerica/loja",
            "repos": [Any](), "instructions": "", "visibility": "members", "memberIds": ["m3"],
            "createdBy": "507f1f77bcf86cd799439011", "canEdit": true, "revision": 1,
        ]
        responses["GET \(root)/capabilities"] = ["status": 200, "body": ["projects": 1, "botProjects": 1]]
        responses["GET \(root)"] = ["status": 200, "body": ["projects": [project]]]
        responses["GET /teams/64b5f1c2e4b0a1d2c3e4f5a6/members"] = ["status": 200, "body": ["members": [["id": "m3", "name": "Dick Grayson", "email": "m3@example.com", "username": "m3", "role": "EDITOR"]]]]
        try write()
        app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(pt-BR)", "-AppleLocale", "pt_BR", "-preview-home", "-preview-no-push",
                               "-AppleInterfaceStyle", style, "-page", "agent"]
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": live.path]
        app.launch()
        tap(app.buttons["projects.entry"].firstMatch)
        tap(app.staticTexts["Loja de exemplo"].firstMatch)
        tap(app.buttons["projects.edit"].firstMatch)
        let person = app.switches["Dick Grayson"].firstMatch
        _ = person.waitForExistence(timeout: 10)
        for _ in 0..<8 where !(person.exists && person.isHittable && person.frame.maxY < 760) { app.swipeUp(velocity: .slow) }
        XCTAssertEqual(person.value as? String, "1", app.debugDescription)
        shot("member", style)
        try person.assertSwitchIsGreen(dark: style == "Dark")
    }

    private func delete(_ style: String) throws {
        let project: [String: Any] = [
            "id": "project-store", "name": "Loja de exemplo", "folder": "Mexerica/loja",
            "repos": [["fullName": "example/store", "branch": "main"]], "instructions": "Responda em português.",
            "visibility": "team", "memberIds": [String](), "createdBy": "507f1f77bcf86cd799439011", "canEdit": true, "revision": 1,
        ]
        responses["GET \(root)/capabilities"] = ["status": 200, "body": ["projects": 1, "botProjects": 1]]
        responses["GET \(root)"] = ["status": 200, "body": ["projects": [project]]]
        try write()
        app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(pt-BR)", "-AppleLocale", "pt_BR", "-preview-home", "-preview-no-push",
                               "-AppleInterfaceStyle", style, "-page", "agent"]
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": live.path]
        app.launch()
        tap(app.buttons["projects.entry"].firstMatch)
        tap(app.staticTexts["Loja de exemplo"].firstMatch)
        tap(app.buttons["projects.edit"].firstMatch)
        XCTAssertTrue(app.textFields["projects.name"].waitForExistence(timeout: 10), app.debugDescription)
        let button = app.buttons["projects.delete"].firstMatch
        for _ in 0..<8 where !(button.exists && button.isHittable && button.frame.maxY < 760) { app.swipeUp(velocity: .slow) }
        let row = button.frame
        tap(button)

        let words = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "ainda abertas são canceladas")).firstMatch
        XCTAssertTrue(words.waitForExistence(timeout: 5), app.debugDescription)
        let confirm = app.buttons.matching(NSPredicate(format: "label == %@ AND identifier != %@", "Apagar projeto", "projects.delete")).firstMatch
        XCTAssertTrue(confirm.exists && confirm.isHittable, app.debugDescription)
        shot("question", style)
        XCTAssertLessThan(max(row.minY - confirm.frame.maxY, words.frame.minY - row.maxY), 120, "The question opens away from its button")

        responses["DELETE \(root)/project-store"] = ["status": 200, "body": ["ok": true]]
        responses["GET \(root)"] = ["status": 200, "body": ["projects": [Any]()]]
        try write()
        confirm.tap()
        XCTAssertTrue(app.staticTexts["Nenhum projeto ainda"].waitForExistence(timeout: 10), "The list does not come back: \(app.debugDescription)")
        XCTAssertFalse(app.staticTexts["Este projeto não está mais disponível."].exists)
        shot("deleted", style)
    }

    private func tap(_ element: XCUIElement) {
        XCTAssertTrue(element.waitForExistence(timeout: 25), app.debugDescription)
        element.tap()
    }

    private func write() throws { try JSONSerialization.data(withJSONObject: responses).write(to: live, options: .atomic) }

    private func shot(_ name: String, _ style: String) {
        sleep(1)
        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.name = "project-delete-\(name)-pt-BR-\(style.lowercased())"
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
