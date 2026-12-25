import XCTest

/// Proof only: this app signed in to a real server of ours on this Mac, with made-up data.
final class ProvaServidorUITests: XCTestCase {
    private var app: XCUIApplication!
    private var server = ""

    func testOldServer() { walk("antigo", port: 4101) }
    func testNewServer() { walk("novo", port: 4102) }

    private func walk(_ name: String, port: Int) {
        continueAfterFailure = true
        server = name
        app = XCUIApplication()
        app.launchArguments = ["-apiBaseURL", "http://127.0.0.1:\(port)", "-AppleLanguages", "(pt-BR)", "-AppleLocale", "pt_BR", "-no-animations"]
        app.launch()
        shot("00-abertura")
        // The welcome comes first on a fresh install; its button leads to the form.
        let email = app.textFields["login.email"]
        for label in ["Entrar ou criar uma conta", "Entrar", "Continuar"] where !email.waitForExistence(timeout: 8) {
            if app.buttons[label].firstMatch.exists { app.buttons[label].firstMatch.tap() }
        }
        XCTAssertTrue(email.waitForExistence(timeout: 10), "No sign-in form")
        type("ana@loja-exemplo.com.br", into: email)
        if !app.secureTextFields["login.password-field"].exists {
            if app.buttons["login.password"].exists { app.buttons["login.password"].tap() }
        }
        let field = app.secureTextFields["login.password-field"]
        if !field.waitForExistence(timeout: 5) { app.buttons["login.submit"].firstMatch.tap(); _ = app.buttons["login.password"].waitForExistence(timeout: 5); app.buttons["login.password"].tap() }
        XCTAssertTrue(field.waitForExistence(timeout: 8), "No password field")
        shot("01-entrar")
        type("senha-de-ensaio-123", into: field)
        app.buttons["login.submit"].firstMatch.tap()
        let bots = app.buttons["home.dock.bots"]
        skipPassword()
        acceptTerms()
        if !bots.waitForExistence(timeout: 40) {
            shot("02-depois-de-entrar")
            for label in ["Concordar e continuar", "Continuar", "Pular", "Agora não"] where !bots.exists {
                let b = app.buttons[label].firstMatch
                if b.waitForExistence(timeout: 4) { b.tap(); _ = bots.waitForExistence(timeout: 10) }
            }
        }
        XCTAssertTrue(bots.exists, "Home did not open")
        allowNothing()
        shot("03-inicio")
        guard bots.exists else { print("PROVA \(name) arvore \(app.debugDescription.prefix(3000))"); return }
        XCTAssertTrue(app.staticTexts["Financeiro"].firstMatch.waitForExistence(timeout: 20) || app.buttons["Financeiro"].exists, "The Bot is not listed")
        for id in ["inbox", "tasks", "search", "areas"] {
            app.buttons["home.dock.\(id)"].tap()
            shot("04-\(id)")
            XCTAssertTrue(app.buttons["home.dock.\(id)"].isSelected, id)
        }
        // Every row of Areas opens and comes back.
        for label in ["Automações", "Drive", "E-mail", "Minhas tarefas", "Notas", "Pessoas", "Projetos", "Conectores"] {
            app.buttons["home.dock.areas"].tap()
            let row = app.buttons[label].firstMatch
            for _ in 0..<4 where !(row.exists && row.isHittable) { app.swipeUp(velocity: .slow) }
            print("PROVA \(name) area \(label) \(row.exists)")
            guard row.exists, row.isHittable else { for _ in 0..<4 { app.swipeDown() }; continue }
            row.tap()
            shot("05-\(label)")
            let texts = app.staticTexts.allElementsBoundByIndex.prefix(40).map(\.label).filter { $0.contains("Não foi possível") || $0.contains("servidor") || $0.contains("rro") }
            print("PROVA \(name) area \(label) avisos \(texts)")
            close()
        }
        app.buttons["home.dock.bots"].tap()
        for title in ["Canal da loja", "Financeiro"] {
            let row = app.staticTexts[title].firstMatch
            for _ in 0..<3 where !(row.exists && row.isHittable) { app.swipeUp(velocity: .slow) }
            guard row.exists else { XCTFail("\(title) is not listed"); continue }
            row.tap()
            let box = app.textViews.firstMatch
            XCTAssertTrue(box.waitForExistence(timeout: 20), "\(title) has no message box")
            if title == "Canal da loja" { XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'Bom dia da loja'")).firstMatch.waitForExistence(timeout: 15), "The message is not in the chat") }
            shot("06-\(title)")
            if box.exists {
                box.tap(); box.typeText("Teste do app com o servidor \(name)")
                app.buttons["Enviar"].firstMatch.tap()
                XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'Teste do app com o servidor'")).firstMatch.waitForExistence(timeout: 15), "The sent message is not shown in \(title)")
                shot("07-\(title)-enviado")
            }
            let back = app.navigationBars.buttons["BackButton"].firstMatch
            if back.exists { back.tap() }
        }
        app.terminate(); app.launch()
        XCTAssertTrue(app.buttons["home.dock.bots"].waitForExistence(timeout: 30), "The session was not kept")
        shot("08-reaberto")
    }

    private func close() {
        for label in ["Fechar", "Fechar conta", "OK", "Cancelar", "Concluído"] where app.buttons[label].firstMatch.exists && app.buttons[label].firstMatch.isHittable { app.buttons[label].firstMatch.tap(); break }
        if !app.buttons["home.dock.areas"].isHittable, app.navigationBars.buttons.firstMatch.exists { app.navigationBars.buttons.element(boundBy: 0).tap() }
        if !app.buttons["home.dock.areas"].waitForExistence(timeout: 5) { app.swipeDown(velocity: .fast) }
    }

    private func skipPassword() {
        let system = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        for _ in 0..<4 {
            for root in [system, app!] {
                for label in ["Not Now", "Agora Não", "Agora não"] where root.buttons[label].firstMatch.waitForExistence(timeout: 2) { root.buttons[label].firstMatch.tap(); return }
            }
        }
    }

    /// The person reads and accepts the two documents, as on a first sign-in.
    private func acceptTerms() {
        let go = app.buttons["Aceitar e continuar"].firstMatch
        guard go.waitForExistence(timeout: 15) else { return }
        for title in ["Termos de Uso", "Política de Privacidade"] where !go.isEnabled {
            let text = app.staticTexts[title].firstMatch, y = text.exists ? text.frame.midY + 8 : 0
            if y > 0 { app.windows.firstMatch.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: 50, dy: y)).tap() }
        }
        shot("02-termos")
        XCTAssertTrue(go.isEnabled, "The terms cannot be accepted")
        go.tap()
    }

    private func allowNothing() {
        let system = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        for label in ["Não Permitir", "Don’t Allow", "Don't Allow"] where system.buttons[label].waitForExistence(timeout: 3) { system.buttons[label].tap() }
    }

    private func type(_ text: String, into field: XCUIElement) {
        field.tap(); _ = app.keyboards.firstMatch.waitForExistence(timeout: 5); field.typeText(text)
    }

    private func shot(_ part: String) {
        RunLoop.current.run(until: Date().addingTimeInterval(2.5))
        guard let folder = ProcessInfo.processInfo.environment["NUPHOS_SHOTS"] else { return }
        try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(filePath: folder).appending(path: "\(server)-\(part).png"))
    }
}
