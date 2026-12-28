// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import XCTest

/// A backend that answers with the notice before this build's must not lock the
/// app out: the user reads the notice this build shows and agreeing goes through.
final class AIConsentUITests: XCTestCase {
    func testAnOldLegalReceiptNeedsBothNewDocumentsAndReturnsToTheApp() throws {
        let original = URL(filePath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures/ai-consent-older-notice-responses.json")
        let fixture = FileManager.default.temporaryDirectory.appending(path: "legal-\(UUID().uuidString).json")
        let requests = FileManager.default.temporaryDirectory.appending(path: "legal-\(UUID().uuidString).jsonl")
        let app = XCUIApplication()
        defer {
            app.terminate()
            try? FileManager.default.removeItem(at: fixture)
            try? FileManager.default.removeItem(at: requests)
        }
        var entries = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: original)) as? [String: Any])
        func response(_ body: [String: Any]) -> [String: Any] { ["status": 200, "body": body] }
        func document(_ title: String, _ path: String, _ marker: String) -> [String: Any] {
            response([
                "url": "https://www.mexerica.app/\(path)/", "title": title,
                "updatedLabel": "Last updated: December 28, 2026",
                "sections": [["heading": marker, "paragraphs": ["Synthetic text only."]]],
            ])
        }
        let version = "2026-12-28"
        let stale: [String: Any] = ["requiredVersion": version, "version": "2026-12-19", "accepted": false]
        let accepted: [String: Any] = ["requiredVersion": version, "version": version, "accepted": true]
        entries["GET /auth/ai-consent"] = response(["version": "2026-11-23", "accepted": true])
        entries["GET /auth/legal-consent"] = response(["terms": stale, "privacy": stale, "allAccepted": false])
        entries["GET /auth/legal-consent/document/terms"] = document("Terms of Service", "terms", "Fixture terms document")
        entries["GET /auth/legal-consent/document/privacy"] = document("Privacy Policy", "privacy", "Fixture privacy document")
        entries["PUT /auth/legal-consent"] = response(["terms": accepted, "privacy": accepted, "allAccepted": true])
        try JSONSerialization.data(withJSONObject: entries).write(to: fixture)
        app.launchArguments = ["-preview-login", "-preview-no-push", "-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": fixture.path, "NUPHOS_PREVIEW_REQUESTS": requests.path]
        app.launch()
        let email = app.textFields["login.email"]
        XCTAssertTrue(email.waitForExistence(timeout: 20))
        type("alex@example.com", into: email)
        app.buttons["login.submit"].tap()
        let code = app.textFields["login.code"]
        XCTAssertTrue(code.waitForExistence(timeout: 10))
        code.tap()
        code.typeText("123456")
        let accept = app.buttons["Accept and continue"]
        XCTAssertTrue(accept.waitForExistence(timeout: 20))
        XCTAssertFalse(accept.isEnabled)
        XCTAssertEqual(app.staticTexts.matching(identifier: "v\(version)").count, 2)
        for (index, marker) in ["Fixture terms document", "Fixture privacy document"].enumerated() {
            app.buttons.matching(identifier: "Read").element(boundBy: index).tap()
            let content = app.staticTexts[marker]
            XCTAssertTrue(content.waitForExistence(timeout: 10))
            let close = app.buttons["Close"].firstMatch
            XCTAssertTrue(close.exists)
            close.tap()
            XCTAssertTrue(content.waitForNonExistence(timeout: 8))
        }
        app.buttons["I read and accept the Terms of Service"].tap()
        XCTAssertFalse(accept.isEnabled)
        app.buttons["I read and accept the Privacy Policy"].tap()
        XCTAssertTrue(accept.isEnabled)
        accept.tap()
        XCTAssertTrue(app.accountEntry.waitForExistence(timeout: 20))
        XCTAssertFalse(accept.exists)
        let records = try String(contentsOf: requests, encoding: .utf8).split(separator: "\n").compactMap {
            (try? JSONSerialization.jsonObject(with: Data($0.utf8))) as? [String: Any]
        }
        let saves = records.filter { ($0["request"] as? String) == "PUT /auth/legal-consent" }
        XCTAssertEqual(saves.count, 1)
        let payload = try XCTUnwrap(saves.first?["body"] as? [String: [String: Any]])
        for doc in ["terms", "privacy"] {
            XCTAssertEqual(payload[doc]?["version"] as? String, version)
            XCTAssertEqual(payload[doc]?["accepted"] as? Bool, true)
        }
    }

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
        agree.tap()
        capture("After agreeing")
        XCTAssertTrue(app.accountEntry.waitForExistence(timeout: 20), "agreeing left the user on the consent screen")
    }

    /// The notice's legal text ships in English until a native speaker reviews each translation
    /// (#3031), while the screen's buttons follow the app's language.
    func testTheNoticeStaysInEnglishWhileItsButtonsAreTranslated() {
        let fixture = URL(filePath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures/ai-consent-older-notice-responses.json")
        let buttons = [
            ("ja", "ja_JP", "同意して続行"),
            ("ko", "ko_KR", "동의하고 계속"),
            ("th", "th_TH", "ยอมรับและดำเนินการต่อ"),
            ("id", "id_ID", "Setuju dan lanjutkan"),
            ("es", "es_ES", "Aceptar y continuar"),
            ("fr", "fr_FR", "Accepter et continuer"),
        ]
        for (language, locale, agree) in buttons {
            let app = XCUIApplication()
            app.launchArguments = ["-preview-login", "-preview-no-push",
                                   "-AppleLanguages", "(\(language))", "-AppleLocale", locale]
            app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": fixture.path]
            app.launch()
            // A preview session can outlive a launch: sign in only when the form shows.
            let email = app.textFields["login.email"]
            let notice = app.staticTexts["Before you use AI agents"]
            _ = email.waitForExistence(timeout: 20)
            if email.exists && !notice.exists {
                type("alex@example.com", into: email)
                app.buttons["login.submit"].tap()
                let code = app.textFields["login.code"]
                XCTAssertTrue(code.waitForExistence(timeout: 10))
                code.tap()
                code.typeText("123456")
            }
            XCTAssertTrue(notice.waitForExistence(timeout: 20), "The \(language) notice is not in English")
            XCTAssertTrue(app.staticTexts["Who receives this data"].exists, "Part of the \(language) notice is translated")
            XCTAssertTrue(app.staticTexts["Your choice"].exists, "Part of the \(language) notice is translated")
            XCTAssertTrue(app.buttons[agree].exists, "The \(language) button is not translated")
            capture("Consent screen (\(language))")
            app.terminate()
        }
    }
}
