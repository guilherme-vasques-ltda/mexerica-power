import XCTest

/// The App Store screenshots (MEP-1179): the screens of a made-up shop, "Loja da Ana", in Brazilian
/// Portuguese, on the offline fixture `mexerica-home-responses.json`. Nothing here reaches a server.
/// Skipped unless `NUPHOS_SHOTS` names the folder that receives them; `mexerica/loja/capturas.sh` runs it.
final class MexericaLojaCapturasUITests: XCTestCase {
    private static let team = "64b5f1c2e4b0a1d2c3e4f5a6"
    private var app: XCUIApplication!
    private var folder: URL!

    override func setUpWithError() throws {
        continueAfterFailure = true
        guard let shots = ProcessInfo.processInfo.environment["NUPHOS_SHOTS"] else {
            throw XCTSkip("Set NUPHOS_SHOTS to the folder that receives the screenshots")
        }
        folder = URL(filePath: shots)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    }

    override func tearDown() {
        XCUIDevice.shared.appearance = .light
    }

    func test01Bots() {
        launch(["-page", "chats"])
        shot("01-bots", after: text("Bling Pedidos"))
    }

    func test02BotsDark() {
        XCUIDevice.shared.appearance = .dark
        launch(["-page", "chats"])
        shot("02-bots-escuro", after: text("Bling Pedidos"))
    }

    func test03Berga() {
        launch(["-page", "chats"])
        let row = app.buttons["berga.row"]
        XCTAssertTrue(row.waitForExistence(timeout: 20), "Berga is not on the Bots list")
        row.tap()
        shot("03-berga", after: text("O resumo de hoje"))
    }

    func test04Tasks() {
        launch(["-page", "agent", "-nuphos.agent.foldedThreads", "{}"])
        shot("04-tarefas", after: text("Planejar a promoção de Natal"))
    }

    func test05Task() {
        launch(["-open-links", "https://web.mexerica.app/teams/\(Self.team)/agent/t3"])
        shot("05-conversa", after: text("Novembro fechou com 412 pedidos"))
    }

    func test06Bot() {
        launch(["-open-links", "https://web.mexerica.app/teams/\(Self.team)/agent/chat-financeiro"])
        shot("06-bot", after: text("O saldo do dia"))
    }

    func test07Approval() {
        launch(["-page", "inbox"])
        let question = app.descendants(matching: .any).matching(identifier: "inbox.row").firstMatch
        shot("07-caixa-de-entrada", after: question)
        guard question.exists else { return }
        question.tap()
        shot("08-aprovacao", after: app.buttons["Cancelar o 4821"])
    }

    func test09Voice() {
        launch(["-page", "chats", "-preview-saved-account"])
        // The iPad's account sheet lists Voice itself; the iPhone's keeps it under Settings.
        for names in [["Account", "Conta"], ["Settings", "Configurações"]] {
            let button = app.buttons.matching(NSPredicate(format: "label IN %@", names)).firstMatch
            if button.waitForExistence(timeout: 8) { button.tap() }
        }
        let voice = app.buttons.matching(NSPredicate(format: "label IN %@", ["Voice", "Voz"])).firstMatch
        guard reach(voice) else { return shot("09-voz", after: voice) }
        voice.tap()
        shot("09-voz", after: text("Ditado (microfone)"))
        let drive = text("Antes de dirigir")
        if reach(drive) {
            app.swipeUp(velocity: .slow)
            shot("10-antes-de-dirigir", after: drive)
        }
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

    private func reach(_ element: XCUIElement) -> Bool {
        for _ in 0..<12 {
            if element.waitForExistence(timeout: 3), element.isHittable { return true }
            app.swipeUp()
        }
        return false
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
