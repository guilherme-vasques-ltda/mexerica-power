import XCTest

/// The age check with each answer the system can give, simulated: who enters and who sees why not.
final class AgeCheckUITests: XCTestCase {
    private let app = XCUIApplication()

    private func launch(_ answer: String?, closes: Bool = false, signedIn: Bool = false, language: String = "en") {
        app.launchArguments = ["-AppleLanguages", "(\(language))", signedIn ? "-preview-home" : "-preview-login", "-preview-no-push"]
        if let answer { app.launchArguments += ["-age-answer", answer] }
        if closes { app.launchArguments.append("-age-closes") }
        app.launch()
    }

    private var again: XCUIElement { app.buttons["Check again"] }

    private func keep(_ name: String) {
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }

    func testWhoIsTooYoungSeesWhyAndCanManageTheAccount() {
        for answer in ["under", "13"] {
            launch(answer, signedIn: true)
            XCTAssertTrue(app.staticTexts["Mexerica is for people aged 16 and over"].waitForExistence(timeout: 20), answer)
            XCTAssertTrue(again.exists)
        }
        keep("idade-menor-en")
        again.tap()
        XCTAssertTrue(app.staticTexts["Mexerica is for people aged 16 and over"].exists)
        app.buttons["Manage my account"].tap()
        XCTAssertTrue(app.navigationBars.firstMatch.waitForExistence(timeout: 10))
        keep("idade-menor-conta")
        launch("13")
        XCTAssertTrue(again.waitForExistence(timeout: 20))
        XCTAssertFalse(app.buttons["Manage my account"].exists)
        launch("13", signedIn: true, language: "pt-BR")
        XCTAssertTrue(app.staticTexts["O Mexerica é para pessoas com 16 anos ou mais"].waitForExistence(timeout: 20))
        keep("idade-menor-pt")
    }

    func testEveryoneElseEnters() {
        for answer in [nil, "16", "18", "not-required", "declined", "unavailable"] {
            launch(answer)
            XCTAssertTrue(app.buttons.firstMatch.waitForExistence(timeout: 20), answer ?? "off")
            XCTAssertFalse(again.waitForExistence(timeout: 2), answer ?? "off")
        }
    }

    func testNoAnswerWhereThePolicyCloses() {
        for answer in ["under18", "15", "declined", "unavailable"] {
            launch(answer, closes: !answer.hasPrefix("under") && answer != "15")
            XCTAssertTrue(app.staticTexts["We could not confirm your age range"].waitForExistence(timeout: 20), answer)
        }
        keep("idade-sem-resposta-en")
        XCTAssertFalse(app.buttons["Manage my account"].exists)
        launch("unavailable", closes: true, signedIn: true)
        XCTAssertTrue(app.buttons["Manage my account"].waitForExistence(timeout: 20))
        keep("idade-sem-resposta-com-conta")
        launch("declined", closes: true, language: "pt-BR")
        XCTAssertTrue(app.staticTexts["Não foi possível confirmar sua faixa de idade"].waitForExistence(timeout: 20))
        keep("idade-sem-resposta-pt")
    }
}
