import XCTest

/// Who receives the data is said where an account is connected, and only what is true for that account. Offline, with
/// made-up data.
final class DataNoticesUITests: XCTestCase {
    private let team = "64b5f1c2e4b0a1d2c3e4f5a6"
    private var live: URL!
    private var app: XCUIApplication!
    private var responses: [String: Any] = [:]
    private var plugins: XCUIElement { app.descendants(matching: .any)["mexericaPlugins.providers"].firstMatch }

    override func setUpWithError() throws {
        continueAfterFailure = false
        live = FileManager.default.temporaryDirectory.appending(path: "data-notices-\(UUID().uuidString).json")
        let fixture = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures/mexerica-home-responses.json")
        responses = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: fixture)) as? [String: Any])
    }

    override func tearDown() { try? FileManager.default.removeItem(at: live) }

    /// Gmail is the Mexerica Plugins connection, which allowed Agents use; a mailbox with a password is neither.
    func testGmailNeverPromisesWhatAPasswordMailboxDoes() throws {
        try XCTSkipIf(UIDevice.current.userInterfaceIdiom == .pad, "Areas is on the iPhone's bottom bar")
        let mail = "GET /mexerica-mail/v1/\(team)"
        responses["\(mail)/state"] = ["status": 200, "body": ["mail": ["version": 1, "providers": ["imap", "gmail"]], "active": true] as [String: Any]]
        responses["\(mail)/accounts"] = ["status": 200, "body": ["accounts": [Any]()]]
        responses["\(mail)/accounts/gmail"] = ["status": 200, "body": ["addresses": ["bruce@example.com"]]]
        try launch()
        tap(app.homeTab("areas"))
        let tile = app.buttons["areas.mail"]
        XCTAssertTrue(tile.waitForExistence(timeout: 20), "No Email in Areas")
        for _ in 0..<5 where !tile.isHittable { app.swipeUp() }
        tile.tap()
        let notice = app.staticTexts["mail-connect-notice"]
        XCTAssertTrue(notice.waitForExistence(timeout: 20), "Email does not ask for an account")
        XCTAssertTrue(notice.label.contains("Agents you allow in Connectors can use this Gmail."))
        XCTAssertFalse(notice.label.contains("stored encrypted"), "Gmail promises what only a password mailbox does")
        XCTAssertTrue(plugins.exists, "Nothing says who runs the Gmail connection")
        shot("mail-notice-gmail")

        tap(app.buttons["mail-provider"])
        tap(app.buttons["iCloud"])
        XCTAssertTrue(app.secureTextFields["mail-password"].waitForExistence(timeout: 10))
        XCTAssertTrue(notice.label.contains("stored encrypted on Mexerica’s server. Agents do not use the accounts connected here."))
        XCTAssertFalse(plugins.exists, "A password mailbox is not run by Mexerica Plugins")
        shot("mail-notice-password")
    }

    func testAQuestionForGmailSaysWhoRunsTheConnection() throws {
        try ask(for: "gmail")
        XCTAssertTrue(app.buttons["Use your own Gmail"].waitForExistence(timeout: 20))
        XCTAssertTrue(plugins.exists, "Nothing says who runs the Gmail connection")
        shot("question-notice-gmail")
    }

    func testAQuestionForGitHubDoesNot() throws {
        try ask(for: "github")
        XCTAssertTrue(app.buttons["Use your own GitHub"].waitForExistence(timeout: 20))
        XCTAssertFalse(plugins.exists, "GitHub signs in directly")
    }

    private func ask(for provider: String) throws {
        responses["GET /agent/conversations?pendingDecision=true"] = ["status": 200, "body": ["conversations": [[
            "sessionId": "task-guide", "teamId": team, "title": "Prepare the guide", "firstMessage": "Prepare the guide",
            "messageCount": 2, "createdAt": "2026-11-03T08:00:00Z", "lastActiveAt": "2026-11-03T09:40:00Z",
            "isOwner": true, "readOnly": false, "agentRuntime": "codex",
            "inputRequests": [["id": "ask-account", "question": "Connect an account?", "category": "integration",
                               "credentials": [["provider": "personal", "id": provider]], "askedAt": "2026-11-03T09:30:00Z", "status": "open"] as [String: Any]],
        ] as [String: Any]], "parents": [Any](), "nextCursor": NSNull(), "hasMore": false] as [String: Any]]
        try launch()
        tap(app.homeTab("inbox"))
        tap(app.descendants(matching: .any).matching(identifier: "inbox.row").firstMatch)
    }

    private func launch() throws {
        try JSONSerialization.data(withJSONObject: responses).write(to: live, options: .atomic)
        app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(en)", "-AppleLocale", "en_US", "-preview-home", "-preview-no-push", "-page", "chats",
                               "-mexerica.home.bar.order", "berga,bots,tasks,inbox,areas"]
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": live.path]
        app.launch()
    }

    private func tap(_ element: XCUIElement) {
        XCTAssertTrue(element.firstMatch.waitForExistence(timeout: 25), "\(element) is not on screen")
        element.firstMatch.tap()
    }

    private func shot(_ name: String) {
        let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
