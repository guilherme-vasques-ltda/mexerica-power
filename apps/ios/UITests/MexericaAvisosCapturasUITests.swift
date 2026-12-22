import XCTest

/// MEP-1350: "Avisar quando uma resposta ficar pronta" in the account sheet, in Brazilian Portuguese,
/// light and dark, on the offline fixture `mexerica-home-responses.json`. Nothing reaches a server.
/// Skipped unless `NUPHOS_SHOTS` names the folder that receives the screenshots; `NUPHOS_SHOTS_STYLE`
/// is "claro" or "escuro".
final class MexericaAvisosCapturasUITests: XCTestCase {
    private static let label = "Avisar quando uma resposta ficar pronta"
    private static let help = "Desative para receber avisos só quando uma conversa precisar de você: aprovações, perguntas, planos e erros."
    private var app: XCUIApplication!
    private var folder: URL!
    private var style = "claro"

    override func setUpWithError() throws {
        continueAfterFailure = true
        guard let shots = ProcessInfo.processInfo.environment["NUPHOS_SHOTS"] else {
            throw XCTSkip("Set NUPHOS_SHOTS to the folder that receives the screenshots")
        }
        folder = URL(filePath: shots)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        style = ProcessInfo.processInfo.environment["NUPHOS_SHOTS_STYLE"] ?? "claro"
    }

    /// The switch when the server announced the preference, with the help sentence below it.
    private var toggle: XCUIElement {
        app.switches.matching(NSPredicate(format: "identifier == %@ OR label == %@",
                                          "push.notifyOnCompletion", Self.label)).firstMatch
    }

    private var helpText: XCUIElement {
        app.staticTexts[Self.help]
    }

    func testSwitchOn() throws {
        try launch(supported: true, enabled: "YES")
        let control = openNotifications()
        XCTAssertEqual(control.value as? String, "1", "The switch starts on")
        XCTAssertTrue(app.staticTexts[Self.label].exists, "The switch has its label")
        XCTAssertTrue(helpText.exists && helpText.isHittable, "The switch has its help sentence")
        shot("avisos-ligado", after: control)
    }

    func testSwitchOff() throws {
        try launch(supported: true, enabled: "NO")
        let control = openNotifications()
        XCTAssertEqual(control.value as? String, "0", "The switch can be off")
        XCTAssertTrue(app.staticTexts[Self.label].exists)
        XCTAssertTrue(helpText.exists && helpText.isHittable)
        shot("avisos-desligado", after: control)
    }

    func testSwitchHiddenWithoutServerSupport() throws {
        try launch(supported: false)
        openAccount()
        let notifications = app.staticTexts.matching(NSPredicate(format: "label IN %@", ["Notificações", "NOTIFICAÇÕES", "Notifications", "NOTIFICATIONS"])).firstMatch
        for _ in 0..<16 {
            if notifications.exists && notifications.isHittable { break }
            app.swipeUp(velocity: .slow)
        }
        XCTAssertTrue(notifications.exists, "The Notifications section is on the account sheet")
        XCTAssertTrue(app.buttons["Notificações de computadores"].exists || app.buttons["Computer notifications"].exists,
                      "Computer notifications stays in the section")
        XCTAssertFalse(toggle.exists, "The switch needs the server's support")
    }

    private func openAccount() {
        let account = app.buttons.matching(NSPredicate(format: "label IN %@", ["Account", "Conta", "Areas", "Áreas"])).firstMatch
        XCTAssertTrue(account.waitForExistence(timeout: 25), "Account is on Home")
        account.tap()
        let settings = app.buttons.matching(NSPredicate(format: "label IN %@", ["Settings", "Ajustes"])).firstMatch
        if settings.waitForExistence(timeout: 3) { settings.tap() }
        let close = app.buttons.matching(NSPredicate(format: "label IN %@", ["Close account", "Fechar conta"])).firstMatch
        XCTAssertTrue(close.waitForExistence(timeout: 15), "The account sheet did not open")
    }

    private func openNotifications() -> XCUIElement {
        openAccount()
        let control = toggle
        for _ in 0..<24 {
            if control.exists && control.isHittable && helpText.exists && helpText.isHittable { break }
            app.swipeUp(velocity: .slow)
        }
        if !(control.exists && control.isHittable && helpText.exists && helpText.isHittable) {
            app.swipeUp(velocity: .slow)
        }
        XCTAssertTrue(control.exists && control.isHittable, "The notifications switch is reachable")
        XCTAssertTrue(helpText.exists && helpText.isHittable, "The notifications help sentence is visible")
        return control
    }

    private func launch(supported: Bool, enabled: String? = nil) throws {
        let fixture = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures/mexerica-home-responses.json")
        app = XCUIApplication()
        var arguments = ["-AppleLanguages", "(pt-BR)", "-AppleLocale", "pt_BR",
                         "-previewUserName", "Ana Souza", "-preview-home", "-preview-saved-account",
                         "-preview-no-push", "-no-animations", "-page", "chats",
                         "-AppleInterfaceStyle", style == "escuro" ? "Dark" : "Light",
                         "-push.supportsNotifyOnCompletion", supported ? "YES" : "NO"]
        if let enabled { arguments += ["-push.notifyOnCompletion", enabled] }
        app.launchArguments = arguments
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": fixture.path]
        app.launch()
    }

    /// Saves the screen once `element` shows; without it the screen is saved all the same, with what was on it.
    private func shot(_ name: String, after element: XCUIElement) {
        let shown = element.waitForExistence(timeout: 20)
        XCTAssertTrue(shown, "\(name): the screen did not show what it should")
        RunLoop.current.run(until: Date().addingTimeInterval(1.5))
        try? XCUIScreen.main.screenshot().pngRepresentation.write(to: folder.appending(path: "\(name)-\(style).png"))
        if !shown { try? app.debugDescription.write(to: folder.appending(path: "\(name)-\(style).txt"), atomically: true, encoding: .utf8) }
    }
}
