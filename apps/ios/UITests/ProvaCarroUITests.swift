import XCTest

/// Proof only: the "In the car" widget on the Home Screen, and when Places asks for the location.
final class ProvaCarroUITests: XCTestCase {
    private let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")

    func testCarWidgetLight() throws { try carWidget("claro") }
    func testCarWidgetDark() throws { try carWidget("escuro") }

    func testPlacesAsksOnlyOnTap() throws {
        continueAfterFailure = false
        let app = launch("mexerica-home-responses.json", ["-AppleLanguages", "(pt-BR)", "-AppleLocale", "pt_BR", "-previewUserName", "Ana Souza"])
        XCTAssertTrue(app.accountEntry.waitForExistence(timeout: 25))
        XCTAssertFalse(springboard.alerts.firstMatch.waitForExistence(timeout: 4), "The launch asks for something")
        app.openSettings("places")
        let allow = app.buttons["places.allow"]
        XCTAssertTrue(allow.waitForExistence(timeout: 10))
        XCTAssertFalse(springboard.alerts.firstMatch.waitForExistence(timeout: 4), "Opening Places asks before a tap")
        shot("lugares-antes-do-toque")
        allow.tap()
        XCTAssertTrue(springboard.alerts.firstMatch.waitForExistence(timeout: 10), "The button does not ask")
        shot("lugares-pedido-do-ios")
    }

    private func carWidget(_ style: String) throws {
        continueAfterFailure = false
        let app = launch("bot-desktop-responses.json", [])
        XCTAssertTrue(app.staticTexts["Release notes"].firstMatch.waitForExistence(timeout: 15), "The app listed no Bots")
        XCUIDevice.shared.press(.home)
        let icon = springboard.icons["Safari"]
        let add = springboard.buttons["Add Widget"].firstMatch
        for attempt in 1...3 where !add.exists {
            if attempt > 1 { XCUIDevice.shared.press(.home) }
            XCTAssertTrue(icon.waitForExistence(timeout: 10))
            icon.press(forDuration: 1.5)
            let editHome = springboard.buttons["Edit Home Screen"]
            if editHome.waitForExistence(timeout: 3) { editHome.tap() }
            let edit = springboard.buttons["Edit"].firstMatch
            if edit.waitForExistence(timeout: 3) { edit.tap() }
            _ = add.waitForExistence(timeout: 5)
        }
        add.tap()
        let cell = springboard.cells["Mexerica"]
        XCTAssertTrue(cell.waitForExistence(timeout: 10), "Mexerica is not in the widget gallery")
        for _ in 0..<5 where !cell.isHittable || cell.frame.maxY > springboard.frame.maxY - 40 {
            springboard.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.8))
                .press(forDuration: 0.1, thenDragTo: springboard.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)))
        }
        cell.tap()
        let confirm = springboard.buttons.matching(NSPredicate(format: "label ENDSWITH ' Add Widget'")).firstMatch
        XCTAssertTrue(confirm.waitForExistence(timeout: 5))
        let title = springboard.staticTexts["In the car"].firstMatch
        for _ in 0..<12 where !title.exists || !title.isHittable {
            springboard.coordinate(withNormalizedOffset: CGVector(dx: 0.85, dy: 0.55))
                .press(forDuration: 0.05, thenDragTo: springboard.coordinate(withNormalizedOffset: CGVector(dx: 0.15, dy: 0.55)))
            RunLoop.current.run(until: Date().addingTimeInterval(1))
        }
        shot("carro-galeria-\(style)")
        XCTAssertTrue(title.exists && title.isHittable, "No page for In the car")
        confirm.tap()
        let done = springboard.buttons["Done"].firstMatch
        if done.waitForExistence(timeout: 5) { done.tap() }
        RunLoop.current.run(until: Date().addingTimeInterval(5))
        shot("carro-widget-\(style)")
    }

    private func launch(_ fixture: String, _ more: [String]) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments = ["-preview-home", "-preview-saved-account", "-preview-no-push", "-page", "chats"] + more
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures/\(fixture)").path]
        app.launch()
        return app
    }

    private func shot(_ name: String) {
        let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
