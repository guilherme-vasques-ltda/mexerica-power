// Built only with `MEXERICA_PLACES`, which nothing sets: "Always" location waits for the automations that use it (MEP-1912).
#if MEXERICA_PLACES
import XCTest

/// Settings → Places in Brazilian Portuguese, light and dark, with made-up places (`-places-preview`)
/// on the offline fixture. Nothing reaches a server and no permission is asked. Skipped unless
/// `NUPHOS_SHOTS` names the folder that receives the screenshots.
final class MexericaLugaresCapturasUITests: XCTestCase {
    func testPlaces() throws {
        guard let shots = ProcessInfo.processInfo.environment["NUPHOS_SHOTS"] else {
            throw XCTSkip("Set NUPHOS_SHOTS to the folder that receives the screenshots")
        }
        continueAfterFailure = false
        let folder = URL(filePath: shots)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let style = ProcessInfo.processInfo.environment["NUPHOS_SHOTS_STYLE"] ?? "claro"
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(pt-BR)", "-AppleLocale", "pt_BR", "-previewUserName", "Ana Souza", "-preview-home",
                               "-preview-saved-account", "-preview-no-push", "-no-animations", "-page", "chats", "-places-preview",
                               "-AppleInterfaceStyle", style == "escuro" ? "Dark" : "Light"]
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures/mexerica-home-responses.json").path]
        app.launch()

        func shot(_ name: String) {
            RunLoop.current.run(until: Date().addingTimeInterval(1.5))
            try? XCUIScreen.main.screenshot().pngRepresentation.write(to: folder.appending(path: "\(name)-\(style).png"))
        }

        app.openSettings("places")
        let office = app.buttons["place.office"]
        XCTAssertTrue(office.waitForExistence(timeout: 20), "The saved place is listed")
        XCTAssertTrue(office.label.contains("Chegou"), "The place tells its last arrival: \(office.label)")
        XCTAssertTrue(app.buttons["places.allow"].exists, "Without the permission the page says what is missing")
        shot("lugares")

        office.tap()
        let name = app.textFields["place.name"]
        XCTAssertTrue(name.waitForExistence(timeout: 10), "The place opens")
        XCTAssertEqual(name.value as? String, "Office")
        XCTAssertTrue(app.buttons["place.save"].isEnabled)
        shot("lugar-editar")
        app.buttons["Cancelar"].firstMatch.tap()

        app.buttons["places.add"].tap()
        XCTAssertTrue(name.waitForExistence(timeout: 10), "A new place opens")
        XCTAssertFalse(app.buttons["place.save"].isEnabled, "Without a name and a spot there is nothing to save")
        shot("lugar-novo")
    }
}
#endif
