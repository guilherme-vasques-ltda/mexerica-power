import XCTest

/// Proof only: the live call strip on a narrow iPhone, with ordinary text and with the largest one. No server, no microphone.
final class ProvaFaixaVozUITests: XCTestCase {
    func testNormal() throws { try strip("normal", size: "UICTContentSizeCategoryL") }
    func testLargest() throws { try strip("maior", size: "UICTContentSizeCategoryAccessibilityXXXL") }

    private func strip(_ name: String, size: String) throws {
        continueAfterFailure = true
        let folder = URL(filePath: try XCTUnwrap(ProcessInfo.processInfo.environment["NUPHOS_SHOTS"]))
        let app = XCUIApplication()
        func shot(_ part: String) {
            RunLoop.current.run(until: Date().addingTimeInterval(2))
            try? XCUIScreen.main.screenshot().pngRepresentation.write(to: folder.appending(path: "\(part)-\(name).png"))
        }
        app.launchArguments = ["-AppleLanguages", "(pt-BR)", "-AppleLocale", "pt_BR", "-previewUserName", "Ana Souza", "-preview-home", "-preview-no-push",
                               "-no-animations", "-preview-live-call", "-UIPreferredContentSizeCategoryName", size, "-AppleInterfaceStyle", "Light",
                               "-open-links", "https://web.mexerica.app/teams/64b5f1c2e4b0a1d2c3e4f5a6/agent/chat-financeiro"]
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures/mexerica-home-responses.json").path]
        app.launch()
        let call = app.buttons["Ligar para o Bot"].firstMatch
        let found = call.waitForExistence(timeout: 40)
        if !found { shot("sem-botao"); try? app.debugDescription.write(to: folder.appending(path: "arvore-\(name).txt"), atomically: true, encoding: .utf8) }
        XCTAssertTrue(found, "No live voice button")
        guard found else { return }
        call.tap()
        let end = app.buttons["call.end"]
        XCTAssertTrue(end.waitForExistence(timeout: 15), "The strip does not show")
        shot("faixa")
        try? app.debugDescription.write(to: folder.appending(path: "arvore-\(name).txt"), atomically: true, encoding: .utf8)
        let screen = app.windows.firstMatch.frame
        let mute = app.buttons["Silenciar"].firstMatch
        print("PROVA-FAIXA \(name) tela \(screen) encerrar \(end.frame) mudo \(mute.exists ? "\(mute.frame)" : "nao achado")")
        XCTAssertTrue(end.isHittable, "Hang up cannot be tapped")
        XCTAssertTrue(screen.contains(end.frame), "Hang up leaves the screen")
        XCTAssertGreaterThanOrEqual(end.frame.height, 44)
    }
}
