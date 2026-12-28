import XCTest

/// The Connectors list with an older Confluence account of Mexerica Plugins, against a made-up server: one card
/// while the official connector is offered, and the account still within reach. It needs the official Confluence
/// connector in the app, so it is skipped until then.
final class MexericaOfficialConfluenceUITests: XCTestCase {
    private static let team = "64b5f1c2e4b0a1d2c3e4f5a6"
    private static let apps = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
    private var live: URL!
    private var app: XCUIApplication!

    override func setUpWithError() throws {
        continueAfterFailure = false
        let official = try String(contentsOf: Self.apps.appending(path: "nuphos-ios/Mexerica/OfficialMcp/MexericaOfficialMcp.swift"), encoding: .utf8)
        try XCTSkipUnless(official.contains("\"confluence\""), "The app has no official Confluence connector")
        live = FileManager.default.temporaryDirectory.appending(path: "official-confluence-\(UUID().uuidString).json")
    }

    override func tearDown() { if let live { try? FileManager.default.removeItem(at: live) } }

    func testOneNativeCardLeadsToTheOlderAccountAndToTheOfficialConnector() throws {
        try openConnectors(offered: true)
        let account = element(containing: "Test account")
        XCTAssertTrue(account.waitForExistence(timeout: 15), "The official card does not show the older account")
        XCTAssertFalse(app.descendants(matching: .any)["mexericaCatalog.card.confluence"].exists, "The Plugins card is still listed")
        XCTAssertTrue(app.descendants(matching: .any)["mexericaOfficialMcp.card.confluence"].firstMatch.exists, "The official card is missing")
        shot("confluence-card")

        account.tap()
        let native = app.buttons["mexericaCatalog.native"]
        XCTAssertTrue(native.waitForExistence(timeout: 10), "The accounts sheet has no way to the official connector")
        XCTAssertTrue(app.buttons["More actions for Test account"].exists, "The older account cannot be managed")
        XCTAssertFalse(app.buttons["mexericaCatalog.addAnother"].exists, "A new Plugins connection is still offered")
        shot("confluence-accounts")

        native.tap()
        XCTAssertTrue(app.buttons["mexericaOfficialMcp.connect"].waitForExistence(timeout: 10), "The official connector did not open")
        shot("confluence-official")
    }

    func testWithoutTheOfficialOneThePluginsCardStays() throws {
        try openConnectors(offered: false)
        XCTAssertTrue(app.descendants(matching: .any)["mexericaCatalog.card.confluence"].firstMatch.waitForExistence(timeout: 15),
                      "The Plugins card is missing")
        XCTAssertFalse(app.descendants(matching: .any)["mexericaOfficialMcp.card.confluence"].exists, "An official card was listed")
        shot("confluence-plugins-only")
    }

    private func element(containing text: String) -> XCUIElement {
        app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", text)).firstMatch
    }

    /// Home → Areas → Mexerica Plugins, with only Confluence left by the search.
    private func openConnectors(offered: Bool) throws {
        let fixture = Self.apps.appending(path: "tests/fixtures/channel-responses.json")
        var responses = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: fixture)) as? [String: Any])
        responses["GET /teams/\(Self.team)/connectors"] = ["status": 200, "body": [String: Any]()]
        responses["GET /composio-catalog/capabilities"] = ["status": 200, "body": ["composioCatalog": true, "composioConnections": true, "chatConnect": 1]]
        responses["GET /teams/\(Self.team)/composio-connections"] = ["status": 200, "body": ["version": 1, "connections": [
            ["id": "c1", "toolkit": "confluence", "serviceName": "Confluence", "status": "active", "displayName": "Test account", "name": "Test account"],
        ]]]
        responses["GET /composio-catalog/services"] = ["status": 200, "body": ["nextCursor": NSNull(), "items": [
            ["slug": "confluence", "name": "Confluence", "description": "", "authState": "composio_managed", "category": "document"],
        ]]]
        let providers: [[String: Any]] = offered ? [["id": "confluence", "available": true, "broadOnly": false]] : []
        responses["GET /teams/\(Self.team)/official-mcp"] = ["status": 200, "body": ["version": 1, "providers": providers]]
        try JSONSerialization.data(withJSONObject: responses).write(to: live)

        app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(en)", "-AppleLocale", "en_US", "-preview-home", "-preview-no-push", "-page", "agent"]
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": live.path]
        app.launch()
        XCTAssertTrue(app.accountEntry.waitForExistence(timeout: 15), "The home screen has no way to the account")
        app.accountEntry.tap()
        let plugins = app.buttons["Mexerica Plugins"].firstMatch
        XCTAssertTrue(plugins.waitForExistence(timeout: 10), "Account offers no Mexerica Plugins")
        plugins.tap()
        let search = app.textFields["mexericaCatalog.search"]
        XCTAssertTrue(search.waitForExistence(timeout: 15), "Connectors shows no catalog")
        search.tap()
        search.typeText("Confluence\n")
    }

    private func shot(_ name: String) {
        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
