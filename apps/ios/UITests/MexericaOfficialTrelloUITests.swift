import XCTest

/// The Connectors list with older Trello accounts of Mexerica Plugins, the team's and the person's own, against a
/// made-up server: one card while the official connector is offered, and both still within reach. It needs the
/// official Trello connector in the app, so it is skipped until then.
final class MexericaOfficialTrelloUITests: XCTestCase {
    private static let team = "64b5f1c2e4b0a1d2c3e4f5a6"
    private static let apps = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
    private var live: URL!
    private var app: XCUIApplication!

    override func setUpWithError() throws {
        continueAfterFailure = false
        let official = try String(contentsOf: Self.apps.appending(path: "nuphos-ios/Mexerica/OfficialMcp/MexericaOfficialMcp.swift"), encoding: .utf8)
        try XCTSkipUnless(official.contains("Known(id: \"trello\""), "The app has no official Trello connector")
        live = FileManager.default.temporaryDirectory.appending(path: "official-trello-\(UUID().uuidString).json")
    }

    override func tearDown() { if let live { try? FileManager.default.removeItem(at: live) } }

    func testOneNativeCardLeadsToTheOlderAccountAndTheTeamBinding() throws {
        try openConnectors(offered: true)
        let card = app.descendants(matching: .any)["mexericaOfficialMcp.card.trello"].firstMatch
        XCTAssertTrue(card.waitForExistence(timeout: 15), "The official card is missing")
        let summary = element(containing: "2 connections")
        XCTAssertTrue(summary.waitForExistence(timeout: 15), "The official card does not count the older accounts")
        XCTAssertFalse(app.descendants(matching: .any)["mexericaCatalog.card.trello"].exists, "The Plugins card is still listed")
        XCTAssertFalse(element(containing: "Test board").exists, "The team row is still listed beside the official card")
        shot("trello-card")

        summary.tap()
        let native = app.buttons["mexericaCatalog.native"]
        XCTAssertTrue(native.waitForExistence(timeout: 10), "The accounts sheet has no way to the official connector")
        XCTAssertTrue(element(containing: "Test board").exists, "The team binding cannot be reached")
        XCTAssertTrue(app.buttons["More actions for Test account"].exists, "The older account cannot be managed")
        XCTAssertFalse(app.buttons["mexericaCatalog.addAnother"].exists, "A new Plugins connection is still offered")
        shot("trello-accounts")

        native.tap()
        XCTAssertTrue(app.buttons["mexericaOfficialMcp.connect"].waitForExistence(timeout: 10), "The official connector did not open")
    }

    func testWithoutTheOfficialOneThePluginsCardAndTheTeamRowStay() throws {
        try openConnectors(offered: false)
        XCTAssertTrue(app.descendants(matching: .any)["mexericaCatalog.card.trello"].firstMatch.waitForExistence(timeout: 15),
                      "The Plugins card is missing")
        XCTAssertTrue(element(containing: "Test board").waitForExistence(timeout: 10), "The team row is missing")
        XCTAssertFalse(app.descendants(matching: .any)["mexericaOfficialMcp.card.trello"].exists, "An official card was listed")
        shot("trello-plugins-only")
        XCTAssertTrue(element(containing: "run by Composio").exists, "Nothing says who runs the connections")
        XCTAssertTrue(app.descendants(matching: .any)["mexericaPlugins.providers"].firstMatch.exists, "The list of providers is not offered")
    }

    func testOneNativeCardLeadsToTheOlderMailchimpAndMondayAccounts() throws {
        for (id, name) in [("mailchimp", "Mailchimp"), ("monday", "Monday")] {
            try openConnectors(offered: true, id: id, name: name)
            let summary = element(containing: "Only me · Test account")
            XCTAssertTrue(summary.waitForExistence(timeout: 15), "The official \(name) card does not show the older account")
            XCTAssertFalse(app.descendants(matching: .any)["mexericaCatalog.card.\(id)"].exists, "The \(name) Plugins card is still listed")
            shot("\(id)-card")

            summary.tap()
            XCTAssertTrue(app.buttons["mexericaCatalog.native"].waitForExistence(timeout: 10), "No way to the official \(name) connector")
            app.buttons["More actions for Test account"].tap()
            XCTAssertTrue(app.buttons["Remove"].waitForExistence(timeout: 10), "The older \(name) account cannot be removed")
            shot("\(id)-accounts")
            app.terminate()
        }
    }

    private func element(containing text: String) -> XCUIElement {
        app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", text)).firstMatch
    }

    /// Home → Areas → Mexerica Plugins, with only one service left by the search.
    private func openConnectors(offered: Bool, id: String = "trello", name: String = "Trello") throws {
        let fixture = Self.apps.appending(path: "tests/fixtures/channel-responses.json")
        var responses = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: fixture)) as? [String: Any])
        responses["GET /teams/\(Self.team)/connectors"] = ["status": 200, "body": ["trello": [["id": "b1", "label": "Test board"]]]]
        responses["GET /composio-catalog/capabilities"] = ["status": 200, "body": ["composioCatalog": true, "composioConnections": true, "chatConnect": 1]]
        responses["GET /teams/\(Self.team)/composio-connections"] = ["status": 200, "body": ["version": 1, "connections": [
            ["id": "c1", "toolkit": id, "serviceName": name, "status": "active", "displayName": "Test account", "name": "Test account"],
        ]]]
        responses["GET /composio-catalog/services"] = ["status": 200, "body": ["nextCursor": NSNull(), "items": [
            ["slug": id, "name": name, "description": "", "authState": "composio_managed", "category": "project-management"],
        ]]]
        let providers: [[String: Any]] = offered ? [["id": id, "available": true, "broadOnly": false]] : []
        responses["GET /teams/\(Self.team)/official-mcp"] = ["status": 200, "body": ["version": 1, "providers": providers]]
        try JSONSerialization.data(withJSONObject: responses).write(to: live)

        app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(en)", "-AppleLocale", "en_US", "-preview-home", "-preview-no-push", "-page", "agent"]
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": live.path]
        app.launch()
        app.openPlugins()
        let search = app.textFields["mexericaCatalog.search"]
        XCTAssertTrue(search.waitForExistence(timeout: 15), "Connectors shows no catalog")
        search.tap()
        search.typeText("\(name)\n")
    }

    private func shot(_ name: String) {
        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
