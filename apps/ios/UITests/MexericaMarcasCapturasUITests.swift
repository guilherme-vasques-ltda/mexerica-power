import XCTest

/// Our marks in place of other companies' logos, on the offline fixtures and made-up accounts, in Brazilian
/// Portuguese. Skipped unless `NUPHOS_SHOTS` names the folder that receives the screenshots.
final class MexericaMarcasCapturasUITests: XCTestCase {
    private static let team = "64b5f1c2e4b0a1d2c3e4f5a6"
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

    func testIconMarks() throws { try captureAll("icone") }
    func testInitialMarks() throws { try captureAll("inicial", ["-service-marks", "initial"]) }

    func testSignIn() throws {
        let app = try launch("login-responses", ["-preview-login"])
        XCTAssertTrue(app.buttons["login.google"].waitForExistence(timeout: 15))
        shot("entrada")
    }

    private func captureAll(_ look: String, _ arguments: [String] = []) throws {
        var app = try launch("mexerica-home-responses", ["-preview-home", "-page", "chats"] + arguments)
        XCTAssertTrue(app.buttons["home.dock.areas"].waitForExistence(timeout: 25))
        shot("conversas-\(look)")
        app.buttons["home.dock.areas"].tap()
        let connectors = app.buttons["areas.connectors"]
        XCTAssertTrue(connectors.waitForExistence(timeout: 10))
        shot("areas-\(look)")
        connectors.tap()
        XCTAssertTrue(app.staticTexts["GitHub"].firstMatch.waitForExistence(timeout: 15), "Connectors lists no service")
        shot("conectores-1-\(look)")
        for page in 2...4 {
            app.swipeUp()
            shot("conectores-\(page)-\(look)")
        }
        app.terminate()

        app = try launch("new-runtime-responses", ["-preview-home", "-page", "runtimes"] + arguments)
        let menu = app.buttons["actions-device:macbook"]
        XCTAssertTrue(menu.waitForExistence(timeout: 30))
        shot("computadores-\(look)")
        menu.tap()
        let add = app.buttons["new-runtime-device:macbook"]
        XCTAssertTrue(add.waitForExistence(timeout: 5))
        add.tap()
        XCTAssertTrue(app.buttons["provider-codex"].waitForExistence(timeout: 15))
        shot("nova-ia-1-\(look)")
        app.swipeUp()
        shot("nova-ia-2-\(look)")
        app.terminate()

        app = try launch("mexerica-home-responses", ["-preview-home", "-preview-logos"] + arguments)
        XCTAssertTrue(app.staticTexts["linear"].firstMatch.waitForExistence(timeout: 15))
        shot("todos-\(look)")
        app.terminate()
    }

    private func launch(_ fixture: String, _ arguments: [String]) throws -> XCUIApplication {
        let file = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures/\(fixture).json")
        var responses = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: file)) as? [String: Any])
        if fixture.hasPrefix("mexerica-home") { services(&responses) }
        let live = URL.temporaryDirectory.appending(path: "marcas-\(UUID()).json")
        try JSONSerialization.data(withJSONObject: responses).write(to: live)
        addTeardownBlock { try? FileManager.default.removeItem(at: live) }
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(pt-BR)", "-AppleLocale", "pt_BR", "-previewUserName", "Ana Souza",
                               "-preview-no-push", "-no-animations", "-mexerica.home.bar.order", "berga,bots,areas",
                               "-AppleInterfaceStyle", style == "escuro" ? "Dark" : "Light"] + arguments
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": live.path]
        app.launch()
        return app
    }

    private func services(_ responses: inout [String: Any]) {
        func ok(_ body: Any) -> [String: Any] { ["status": 200, "body": body] }
        let root = "GET /teams/\(Self.team)"
        responses["\(root)/connectors"] = ok([
            "aws": [["id": "a1", "alias": "Loja de exemplo", "accountId": "123456789012"]],
            "sentry": [["id": "s1", "label": "Loja de exemplo"]],
            "github": [["id": "g1", "accountLogin": "loja-de-exemplo"]],
            "linear": [["id": "l1", "label": "Loja de exemplo"]],
            "jira": [["id": "j1", "label": "Loja de exemplo"]],
            "notion": [["id": "n1", "label": "Loja de exemplo"]],
            "figma": [["id": "f1", "label": "Loja de exemplo"]],
        ])
        responses["\(root)/official-mcp"] = ok(["version": 1, "providers": ["trello", "monday", "confluence", "googlesheets", "mailchimp", "neon"].map {
            ["id": $0, "available": true, "broadOnly": false] as [String: Any]
        }])
        responses["GET /composio-catalog/capabilities"] = ok(["composioCatalog": true, "composioConnections": true])
        responses["\(root)/composio-connections"] = ok(["version": 1, "connections": [Any]()])
        let catalog = [("gmail", "Gmail", "messaging"), ("googlecalendar", "Google Calendar", "meetings"), ("googledrive", "Google Drive", "document"),
                       ("outlook", "Outlook", "messaging"), ("zoom", "Zoom", "meetings"), ("hubspot", "HubSpot", "sales"),
                       ("instagram", "Instagram", "social"), ("stripe", "Stripe", "finance"), ("youtube", "YouTube", "media")]
        responses["GET /composio-catalog/services"] = ok(["nextCursor": NSNull(), "items": catalog.map { slug, name, category in
            ["slug": slug, "name": name, "description": "", "authState": "composio_managed", "category": category]
        }])
    }

    private func shot(_ name: String) {
        let screenshot = XCUIScreen.main.screenshot()
        try? screenshot.pngRepresentation.write(to: folder.appending(path: "\(name)-\(style).png"))
    }
}
