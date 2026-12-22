import XCTest

/// The iPhone's bottom bar and the Areas tab, in Brazilian Portuguese, on the offline fixture
/// `mexerica-home-responses.json`. Nothing here reaches a server.
/// Skipped unless `NUPHOS_SHOTS` names the folder that receives the screenshots.
final class MexericaBarraCapturasUITests: XCTestCase {
    private var app: XCUIApplication!
    private var folder: URL!
    private var style = "claro"

    override func setUpWithError() throws {
        continueAfterFailure = true
        guard let shots = ProcessInfo.processInfo.environment["NUPHOS_SHOTS"] else {
            throw XCTSkip("Set NUPHOS_SHOTS to the folder that receives the screenshots")
        }
        try XCTSkipIf(UIDevice.current.userInterfaceIdiom == .pad, "The bar is the iPhone's")
        folder = URL(filePath: shots)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        style = ProcessInfo.processInfo.environment["NUPHOS_SHOTS_STYLE"] ?? "claro"
        let fixture = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures/mexerica-home-responses.json")
        app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(pt-BR)", "-AppleLocale", "pt_BR", "-previewUserName", "Ana Souza",
                               "-preview-home", "-preview-no-push", "-no-animations", "-preview-saved-account", "-page", "chats"]
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": fixture.path]
        app.launch()
    }

    func testEveryItemOpensItsPage() {
        let items = [("bots", "Bots"), ("inbox", "Caixa de entrada"), ("tasks", "Trabalhos"), ("search", "Pesquisar"), ("areas", "Áreas")]
        XCTAssertTrue(item("bots").waitForExistence(timeout: 25), "The bar is not on screen")
        for (id, label) in items {
            let button = item(id)
            XCTAssertEqual(button.label, label)
            XCTAssertGreaterThanOrEqual(button.frame.height, 44)
            XCTAssertGreaterThanOrEqual(button.frame.width, 44)
            if id != "bots" { button.tap() }
            XCTAssertTrue(button.wait(for: \.isSelected, toEqual: true, timeout: 5), "\(id) is not selected after a tap")
            // Search covers the page it was called from, title included.
            if id != "bots" { XCTAssertTrue(app.navigationBars[label].waitForExistence(timeout: 5), "The title is not \(label)") }
            shot("\(id)-\(style)")
        }
        // Search closes when another item opens, and Areas reaches Settings.
        item("search").tap()
        item("areas").tap()
        XCTAssertFalse(item("search").isSelected)
        let settings = app.buttons["Ajustes"].firstMatch
        XCTAssertTrue(settings.waitForExistence(timeout: 5), "Settings is not in Areas")
        XCTAssertLessThanOrEqual(settings.frame.maxY, item("areas").frame.minY, "The bar covers Settings")
        settings.tap()
        XCTAssertTrue(app.buttons["Fechar conta"].waitForExistence(timeout: 15), "Settings did not open")
        shot("ajustes-\(style)")
    }

    private func item(_ id: String) -> XCUIElement { app.buttons["home.dock.\(id)"] }

    private func shot(_ name: String) {
        RunLoop.current.run(until: Date().addingTimeInterval(1.5))
        try? XCUIScreen.main.screenshot().pngRepresentation.write(to: folder.appending(path: "\(name).png"))
    }
}
