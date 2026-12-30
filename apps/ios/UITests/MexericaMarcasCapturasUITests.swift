import XCTest

/// Every screen with the icon of an AI, a connector or a storage service, on the offline fixtures and made-up
/// accounts, in Brazilian Portuguese. Skipped unless `NUPHOS_SHOTS` names the folder that receives the screenshots.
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

    func testSignIn() throws {
        let app = try launch("login-responses", ["-preview-login"])
        XCTAssertTrue(app.buttons["login.google"].waitForExistence(timeout: 15))
        shot("entrada")
    }

    func testConversationsAndAreas() throws {
        let app = try launch("mexerica-home-responses", ["-preview-home", "-page", "chats"])
        XCTAssertTrue(app.staticTexts["Berga"].firstMatch.waitForExistence(timeout: 25))
        shot("conversas")
        let areas = app.buttons["home.dock.areas"]
        guard areas.exists else { return }
        areas.tap()
        XCTAssertTrue(app.buttons["areas.connectors"].waitForExistence(timeout: 10))
        shot("areas")
    }

    func testConnectors() throws {
        let app = try launch("mexerica-home-responses", ["-preview-home", "-page", "connectors"])
        XCTAssertTrue(app.staticTexts["GitHub"].firstMatch.waitForExistence(timeout: 20), "Connectors lists no service")
        shot("conectores-1")
        for page in 2...5 {
            app.swipeUp()
            shot("conectores-\(page)")
        }
    }

    func testNewAI() throws {
        let app = try launch("new-runtime-responses", ["-preview-home", "-page", "runtimes"])
        let menu = app.buttons["actions-device:macbook"]
        XCTAssertTrue(menu.waitForExistence(timeout: 30))
        shot("computadores")
        menu.tap()
        let add = app.buttons["new-runtime-device:macbook"]
        XCTAssertTrue(add.waitForExistence(timeout: 5))
        add.tap()
        XCTAssertTrue(app.buttons["provider-codex"].waitForExistence(timeout: 15))
        shot("nova-ia-1")
        app.swipeUp()
        shot("nova-ia-2")
    }

    func testEveryIcon() throws {
        let app = try launch("mexerica-home-responses", ["-preview-home", "-preview-logos"])
        XCTAssertTrue(app.staticTexts["claude"].firstMatch.waitForExistence(timeout: 15))
        shot("todos-1")
        for page in 2...5 {
            app.swipeUp(velocity: .slow)
            shot("todos-\(page)")
        }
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
                               "-mexerica.appearance", style == "escuro" ? "dark" : "light"] + arguments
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
                       ("instagram", "Instagram", "social"), ("stripe", "Stripe", "finance"), ("youtube", "YouTube", "media"),
                       ("slack", "Slack", "messaging"), ("discordbot", "Discord", "messaging"), ("canva", "Canva", "design")]
        responses["GET /composio-catalog/pages"] = ok(["nextCursor": NSNull(), "items": catalog.map { slug, name, category in
            ["slug": slug, "name": name, "description": "", "authState": "composio_managed", "category": category,
             "logoUrl": "https://api.preview.invalid/composio-catalog/logos/\(slug)?v=1"]
        }])
        // A red disc stands for the logos the app must not draw.
        let disc = "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 24 24\"><circle cx=\"12\" cy=\"12\" r=\"12\" fill=\"#ff0000\"/></svg>"
        for slug in ["slack", "discordbot", "canva"] {
            responses["GET /composio-catalog/logos/\(slug)"] = ["status": 200, "headers": ["Content-Type": "image/svg+xml"],
                                                                "bodyBase64": Data(disc.utf8).base64EncodedString()]
        }
    }

    private func shot(_ name: String) {
        let screenshot = XCUIScreen.main.screenshot()
        try? screenshot.pngRepresentation.write(to: folder.appending(path: "\(name)-\(style).png"))
    }
}
