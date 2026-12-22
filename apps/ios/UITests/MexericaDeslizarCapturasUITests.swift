import XCTest

/// MEP-1354: the configurable swipe actions on the Bots list, in Brazilian Portuguese, light and
/// dark, on the offline fixture `mexerica-home-responses.json`. Nothing here reaches a server.
/// Skipped unless `NUPHOS_SHOTS` names the folder that receives the screenshots.
final class MexericaDeslizarCapturasUITests: XCTestCase {
    private var app: XCUIApplication!
    private var folder: URL!
    /// The Simulator's appearance, set by the script that runs this (\`simctl ui appearance\`): "claro" or "escuro".
    private var style = "claro"
    private let swipeDefaults = ["-mexerica.swipe.leading", "pin", "-mexerica.swipe.trailing", "archive", "-mexerica.swipe.fullSwipe", "NO"]

    override func setUpWithError() throws {
        continueAfterFailure = true
        guard let shots = ProcessInfo.processInfo.environment["NUPHOS_SHOTS"] else {
            throw XCTSkip("Set NUPHOS_SHOTS to the folder that receives the screenshots")
        }
        folder = URL(filePath: shots)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        style = ProcessInfo.processInfo.environment["NUPHOS_SHOTS_STYLE"] ?? "claro"
    }

    func testSwipeSettingsShowTheDefaults() {
        launch(["-page", "chats", "-preview-saved-account"] + swipeDefaults)
        let account = app.buttons.matching(NSPredicate(format: "label IN %@", ["Account", "Conta", "Areas", "Áreas"])).firstMatch
        XCTAssertTrue(account.waitForExistence(timeout: 25), "Account is not in the home bar")
        account.tap()
        // The iPad's Account toolbar item opens the settings list itself; the iPhone's account sheet
        // reaches it through Settings.
        let settings = app.buttons.matching(NSPredicate(format: "label IN %@", ["Settings", "Ajustes"])).firstMatch
        if settings.waitForExistence(timeout: 3) { settings.tap() }
        let close = app.buttons.matching(NSPredicate(format: "label IN %@", ["Close account", "Fechar conta"])).firstMatch
        XCTAssertTrue(close.waitForExistence(timeout: 15), "The account sheet did not open")

        let section = app.staticTexts["Ações ao deslizar"]
        let full = app.staticTexts["Deslizar por completo"]
        for _ in 0..<16 {
            if section.exists, section.isHittable, full.exists, full.isHittable { break }
            app.swipeUp(velocity: .slow)
        }
        XCTAssertTrue(section.exists && section.isHittable, "Swipe actions is not in the account sheet")
        XCTAssertTrue(full.exists && full.isHittable, "Full swipe is not under Swipe actions")
        XCTAssertTrue(app.staticTexts["Deslizar para a direita"].exists, "Missing the right swipe row")
        XCTAssertTrue(app.staticTexts["Deslizar para a esquerda"].exists, "Missing the left swipe row")
        XCTAssertTrue(shows("Fixar"), "The right swipe default is not Pin")
        XCTAssertTrue(shows("Arquivar"), "The left swipe default is not Archive")
        let help = app.staticTexts["Na lista de Bots, deslize até o fim para fazer a ação sem tocar no botão. Arquivar um Bot ainda pede confirmação."]
        XCTAssertTrue(help.waitForExistence(timeout: 5), "The full swipe help is missing")
        shot("deslizar-ajustes-\(style)", after: section)
    }

    func testSwipingRightShowsPinByDefault() {
        launch(["-page", "chats"] + swipeDefaults)
        let row = text("Bling Pedidos")
        XCTAssertTrue(row.waitForExistence(timeout: 25), "Bling Pedidos is not on the Bots list")
        row.swipeRight()
        XCTAssertTrue(pinButton.waitForExistence(timeout: 5), "Swiping right did not reveal Pin")
        XCTAssertFalse(archiveButton.exists, "Swiping right must not reveal Archive")
        shot("deslizar-fixar-\(style)", after: pinButton)
    }

    func testSwipingLeftShowsArchiveByDefault() {
        launch(["-page", "chats"] + swipeDefaults)
        let row = text("Bling Pedidos")
        XCTAssertTrue(row.waitForExistence(timeout: 25), "Bling Pedidos is not on the Bots list")
        row.swipeLeft()
        XCTAssertTrue(archiveButton.waitForExistence(timeout: 5), "Swiping left did not reveal Archive")
        XCTAssertFalse(pinButton.exists, "Swiping left must not reveal Pin")
        shot("deslizar-arquivar-\(style)", after: archiveButton)
    }

    func testFullSwipeToArchiveABotAsksFirst() {
        launch(["-page", "chats", "-mexerica.swipe.leading", "pin", "-mexerica.swipe.trailing", "archive", "-mexerica.swipe.fullSwipe", "YES"])
        let row = text("Bling Pedidos")
        XCTAssertTrue(row.waitForExistence(timeout: 25), "Bling Pedidos is not on the Bots list")
        fullSwipeLeft(row)
        let alert = app.alerts.matching(NSPredicate(format: "label CONTAINS %@", "Arquivar o Bot")).firstMatch
        XCTAssertTrue(alert.waitForExistence(timeout: 5), "A full swipe did not ask before archiving the Bot")
        XCTAssertTrue(alert.buttons["Cancelar"].exists, "The archive confirmation has no Cancel")
        XCTAssertTrue(alert.buttons["Arquivar Bot"].exists, "The archive confirmation has no Archive Bot")
        shot("deslizar-completo-confirmacao-\(style)", after: alert)
        alert.buttons["Cancelar"].tap()
        XCTAssertFalse(alert.waitForExistence(timeout: 1), "Cancelling left the archive confirmation open")
        XCTAssertTrue(row.exists, "Cancelling must leave the Bot on the list")
    }

    func testSwappedLeadingEdgeShowsArchiveInsteadOfPin() {
        launch(["-page", "chats", "-mexerica.swipe.leading", "archive", "-mexerica.swipe.trailing", "none", "-mexerica.swipe.fullSwipe", "NO"])
        let row = text("Bling Pedidos")
        XCTAssertTrue(row.waitForExistence(timeout: 25), "Bling Pedidos is not on the Bots list")
        row.swipeRight()
        XCTAssertTrue(archiveButton.waitForExistence(timeout: 5), "With leading=archive, swiping right must reveal Archive")
        XCTAssertFalse(pinButton.exists, "With leading=archive, swiping right must not reveal Pin")
        archiveButton.tap()
        let alert = app.alerts.matching(NSPredicate(format: "label CONTAINS %@", "Arquivar o Bot")).firstMatch
        XCTAssertTrue(alert.waitForExistence(timeout: 5), "Archiving a Bot from its swipe must ask first")
        alert.buttons["Cancelar"].tap()
    }

    func testSwappedTrailingEdgeShowsPinInsteadOfArchive() {
        launch(["-page", "chats", "-mexerica.swipe.leading", "none", "-mexerica.swipe.trailing", "pin", "-mexerica.swipe.fullSwipe", "NO"])
        let row = text("Bling Pedidos")
        XCTAssertTrue(row.waitForExistence(timeout: 25), "Bling Pedidos is not on the Bots list")
        row.swipeLeft()
        XCTAssertTrue(pinButton.waitForExistence(timeout: 5), "With trailing=pin, swiping left must reveal Pin")
        XCTAssertFalse(archiveButton.exists, "With trailing=pin, swiping left must not reveal Archive")
    }

    private var pinButton: XCUIElement {
        app.buttons.matching(NSPredicate(format: "label IN %@", ["Fixar Bot", "Fixar", "Pin Bot", "Pin"])).firstMatch
    }

    private var archiveButton: XCUIElement {
        app.buttons.matching(NSPredicate(format: "label IN %@", ["Arquivar", "Archive"])).firstMatch
    }

    private func shows(_ label: String) -> Bool {
        app.staticTexts[label].exists ||
        app.buttons.matching(NSPredicate(format: "label == %@ OR label CONTAINS %@", label, label)).firstMatch.exists
    }

    private func launch(_ arguments: [String]) {
        let fixture = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures/mexerica-home-responses.json")
        app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(pt-BR)", "-AppleLocale", "pt_BR", "-previewUserName", "Ana Souza",
                               "-preview-home", "-preview-no-push", "-no-animations"] + arguments
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": fixture.path]
        app.launch()
    }

    private func text(_ part: String) -> XCUIElement {
        app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", part)).firstMatch
    }

    /// A drag across most of the row, enough for a full swipe action to fire.
    private func fullSwipeLeft(_ row: XCUIElement) {
        let window = app.windows.firstMatch
        let y = row.frame.midY
        let start = window.coordinate(withNormalizedOffset: CGVector(dx: 0.92, dy: 0)).withOffset(CGVector(dx: 0, dy: y))
        let end = window.coordinate(withNormalizedOffset: CGVector(dx: 0.05, dy: 0)).withOffset(CGVector(dx: 0, dy: y))
        start.press(forDuration: 0.05, thenDragTo: end)
    }

    /// Saves the screen once `element` shows. Without it the screen is saved all the same, beside what
    /// was on it, so a run tells what went wrong.
    private func shot(_ name: String, after element: XCUIElement) {
        let shown = element.waitForExistence(timeout: 20)
        XCTAssertTrue(shown, "\(name): the screen did not show what it should")
        RunLoop.current.run(until: Date().addingTimeInterval(1.5))
        try? XCUIScreen.main.screenshot().pngRepresentation.write(to: folder.appending(path: "\(name).png"))
        if !shown { try? app.debugDescription.write(to: folder.appending(path: "\(name).txt"), atomically: true, encoding: .utf8) }
    }
}
