// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import XCTest

/// A backend that answers with the notice before this build's must not lock the
/// app out: the user reads the notice this build shows and agreeing goes through.
final class AIConsentUITests: XCTestCase {
    private func capture(_ name: String) {
        let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }

    /// Types once the field has the keyboard: a tap right after launch does not always give it (#6561).
    private func type(_ text: String, into field: XCUIElement) {
        let focused = XCTNSPredicateExpectation(predicate: NSPredicate(format: "hasKeyboardFocus == true"), object: field)
        field.tap()
        if XCTWaiter.wait(for: [focused], timeout: 5) != .completed { field.tap() }
        field.typeText(text)
    }

    func testAgreeingGoesThroughWhenTheBackendAnswersWithAnOlderNotice() {
        let fixture = URL(filePath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures/ai-consent-older-notice-responses.json")
        let app = XCUIApplication()
        app.launchArguments = ["-preview-login", "-preview-no-push"]
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": fixture.path]
        app.launch()
        let email = app.textFields["login.email"]
        XCTAssertTrue(email.waitForExistence(timeout: 20))
        type("alex@example.com", into: email)
        app.buttons["login.submit"].tap()
        let code = app.textFields["login.code"]
        XCTAssertTrue(code.waitForExistence(timeout: 10))
        code.tap()
        code.typeText("123456")
        let agree = app.buttons["Agree and continue"]
        XCTAssertTrue(agree.waitForExistence(timeout: 20))
        capture("Consent screen")
        for receiver in ["OpenCode Zen", "Mamute Cloud", "Composio"] {
            XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", receiver)).firstMatch.exists, receiver)
        }
        app.swipeUp()
        capture("Consent screen, the rest")
        agree.tap()
        capture("After agreeing")
        XCTAssertTrue(app.accountEntry.waitForExistence(timeout: 20), "agreeing left the user on the consent screen")
    }

    /// Who agrees reads the notice in the app's language, not only its buttons.
    func testTheNoticeAndItsButtonsFollowTheLanguage() {
        let fixture = URL(filePath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures/ai-consent-older-notice-responses.json")
        let texts = [
            ("ja", "ja_JP", "同意して続行", "AI エージェントを使う前に", "このデータを受け取る相手", "あなたの選択"),
            ("ko", "ko_KR", "동의하고 계속", "AI 에이전트를 사용하기 전에", "이 데이터를 받는 곳", "선택은 사용자에게"),
            ("th", "th_TH", "ยอมรับและดำเนินการต่อ", "ก่อนใช้เอเจนต์ AI", "ใครได้รับข้อมูลนี้", "คุณเป็นผู้เลือก"),
            ("id", "id_ID", "Setuju dan lanjutkan", "Sebelum Anda memakai agen AI", "Siapa yang menerima data ini", "Pilihan Anda"),
            ("es", "es_ES", "Aceptar y continuar", "Antes de usar agentes de IA", "Quién recibe estos datos", "Tu elección"),
            ("fr", "fr_FR", "Accepter et continuer", "Avant d’utiliser des agents IA", "Qui reçoit ces données", "À vous de choisir"),
        ]
        for (language, locale, agree, title, receives, choice) in texts {
            let app = XCUIApplication()
            app.launchArguments = ["-preview-login", "-preview-no-push",
                                   "-AppleLanguages", "(\(language))", "-AppleLocale", locale]
            app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": fixture.path]
            app.launch()
            // A preview session can outlive a launch: sign in only when the form shows.
            let email = app.textFields["login.email"]
            let notice = app.staticTexts[title]
            _ = email.waitForExistence(timeout: 20)
            if email.exists && !notice.exists {
                type("alex@example.com", into: email)
                app.buttons["login.submit"].tap()
                let code = app.textFields["login.code"]
                XCTAssertTrue(code.waitForExistence(timeout: 10))
                code.tap()
                code.typeText("123456")
            }
            XCTAssertTrue(notice.waitForExistence(timeout: 20), "The \(language) notice is not translated")
            XCTAssertTrue(app.staticTexts[receives].exists, "Part of the \(language) notice is not translated")
            XCTAssertTrue(app.staticTexts[choice].exists, "Part of the \(language) notice is not translated")
            XCTAssertTrue(app.buttons[agree].exists, "The \(language) button is not translated")
            capture("Consent screen (\(language))")
            app.terminate()
        }
    }
}
