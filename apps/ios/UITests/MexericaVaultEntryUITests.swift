import XCTest

/// Account → Settings → Vault opens the Vault, the old one as it is today and the typed entries when the server
/// keeps them (MEP-658).
final class MexericaVaultEntryUITests: XCTestCase {
    func testVaultOpensFromAccount() throws {
        continueAfterFailure = false
        let app = XCUIApplication()
        let fixture = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures/channel-responses.json")
        var responses = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: fixture)) as? [String: Any])
        responses["GET /vault/devices"] = ["status": 200, "body": ["devices": []]]
        responses["GET /vault/items"] = ["status": 200, "body": ["items": []]]
        let file = FileManager.default.temporaryDirectory.appending(path: "vault-entry-\(UUID().uuidString).json")
        try JSONSerialization.data(withJSONObject: responses).write(to: file)
        app.launchArguments = ["-preview-home", "-preview-saved-account", "-preview-no-push", "-page", "chats", "-AppleInterfaceStyle", "Light"]
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": file.path]
        app.launch()

        XCTAssertTrue(app.buttons["Account"].waitForExistence(timeout: 15))
        app.buttons["Account"].tap()
        // Account opens a menu; its Settings row opens the account page.
        let settings = app.buttons["Settings"]
        XCTAssertTrue(settings.waitForExistence(timeout: 5))
        settings.tap()
        let vault = app.descendants(matching: .any).matching(identifier: "profile-vault").firstMatch
        XCTAssertTrue(vault.waitForExistence(timeout: 8))
        for _ in 0..<6 where !vault.isHittable { app.swipeUp() }
        XCTAssertTrue(vault.isHittable, "Account must open the Vault")
        vault.tap()
        XCTAssertTrue(app.navigationBars["Vault"].waitForExistence(timeout: 8))
        let capture = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        capture.name = "account-vault"
        capture.lifetime = .keepAlways
        add(capture)
    }
}
