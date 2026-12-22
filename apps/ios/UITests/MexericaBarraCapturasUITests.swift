import XCTest

/// The iPhone's bottom bar and the Areas tab, in Brazilian Portuguese, on the offline fixture
/// `mexerica-home-responses.json`. Nothing here reaches a server.
/// Skipped unless `NUPHOS_SHOTS` names the folder that receives the screenshots.
final class MexericaBarraCapturasUITests: XCTestCase {
    private var app: XCUIApplication!
    private var folder: URL!
    private var style = "claro"

    override func setUpWithError() throws {
        continueAfterFailure = true
        guard let shots = ProcessInfo.processInfo.environment["NUPHOS_SHOTS"] else {
            throw XCTSkip("Set NUPHOS_SHOTS to the folder that receives the screenshots")
        }
        try XCTSkipIf(UIDevice.current.userInterfaceIdiom == .pad, "The bar is the iPhone's")
        folder = URL(filePath: shots)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        style = ProcessInfo.processInfo.environment["NUPHOS_SHOTS_STYLE"] ?? "claro"
        let fixture = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures/mexerica-home-responses.json")
        app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(pt-BR)", "-AppleLocale", "pt_BR", "-previewUserName", "Ana Souza",
                               "-preview-home", "-preview-no-push", "-no-animations", "-preview-saved-account", "-page", "chats"]
        let live = URL.temporaryDirectory.appending(path: "barra-\(UUID()).json")
        try team(from: fixture).write(to: live)
        addTeardownBlock { try? FileManager.default.removeItem(at: live) }
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": live.path]
        app.launch()
    }

    func testEveryItemOpensItsPage() {
        let items = [("bots", "Bots"), ("inbox", "Caixa de entrada"), ("tasks", "Trabalhos"), ("search", "Pesquisar"), ("areas", "Áreas")]
        XCTAssertTrue(item("bots").waitForExistence(timeout: 25), "The bar is not on screen")
        for (id, label) in items {
            let button = item(id)
            XCTAssertEqual(button.label, label)
            XCTAssertGreaterThanOrEqual(button.frame.height, 44)
            XCTAssertGreaterThanOrEqual(button.frame.width, 44)
            if id != "bots" { button.tap() }
            XCTAssertTrue(button.wait(for: \.isSelected, toEqual: true, timeout: 5), "\(id) is not selected after a tap")
            // Search covers the page it was called from, title included.
            if id != "bots" { XCTAssertTrue(app.navigationBars[label].waitForExistence(timeout: 5), "The title is not \(label)") }
            shot("\(id)-\(style)")
        }
        // Search closes when another item opens, and Areas reaches Settings.
        item("search").tap()
        item("areas").tap()
        XCTAssertFalse(item("search").isSelected)
        let settings = app.buttons["Ajustes"].firstMatch
        XCTAssertTrue(settings.waitForExistence(timeout: 5), "Settings is not in Areas")
        XCTAssertLessThanOrEqual(settings.frame.maxY, item("areas").frame.minY, "The bar covers Settings")
        settings.tap()
        XCTAssertTrue(app.buttons["Fechar conta"].waitForExistence(timeout: 15), "Settings did not open")
        shot("ajustes-\(style)")
    }

    func testTheBotsPageGroupsPinsAndFolds() {
        let berga = app.buttons["berga.toggle"]
        XCTAssertTrue(berga.waitForExistence(timeout: 25), "Berga is not on the Bots page")
        berga.tap()
        XCTAssertTrue(app.buttons["berga.row"].exists, "Folded, Berga can no longer be asked")
        shot("bots-recolhido-\(style)")
        berga.tap()
        app.buttons["bots.grouping"].tap()
        app.buttons["Por status"].tap()
        for state in ["Trabalhando agora", "Prontos para ver", "Sem novidade"] {
            XCTAssertTrue(app.staticTexts[state].waitForExistence(timeout: 5), "No group for \(state)")
        }
        XCTAssertTrue(app.staticTexts["CFO"].exists || app.staticTexts["Compras e fornecedores"].exists, "No Bot shows its function")
        shot("bots-status-\(style)")
        app.buttons["bots.grouping"].tap()
        app.buttons["Por seção"].tap()
        XCTAssertTrue(app.staticTexts["Loja"].firstMatch.waitForExistence(timeout: 5), "The sections did not come back")
    }

    /// The fixture with a function on each Bot's face, two pins, one Bot at work and one with news.
    private func team(from fixture: URL) throws -> Data {
        var all = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: fixture)) as? [String: Any])
        let roles = ["bling": "feirinha", "titatinos": "amazoja", "estoque": "feirante", "redatora": "lancafruta",
                     "financeiro": "tesourango", "suporte": "gentileza"]
        func edit(_ key: String, _ change: (inout [String: Any]) -> Void) throws {
            var response = try XCTUnwrap(all[key] as? [String: Any])
            var body = try XCTUnwrap(response["body"] as? [String: Any])
            var rows = try XCTUnwrap(body["conversations"] as? [[String: Any]])
            for i in rows.indices { change(&rows[i]) }
            body["conversations"] = rows
            response["body"] = body
            all[key] = response
        }
        try edit("GET /agent/conversations") { row in
            guard let id = row["sessionId"] as? String, let role = roles[id] else { return }
            row["avatar"] = role
            if id == "estoque" {
                row["runtimeState"] = ["schemaVersion": 2, "epoch": "test", "revision": 1, "state": "active", "phase": "working",
                                       "channelIds": ["chat-estoque"]]
            }
        }
        try edit("GET /agent/conversations?kind=channel") { row in
            if row["sessionId"] as? String == "chat-suporte" { row["readSeq"] = 9 }
        }
        let favorites = try XCTUnwrap(all.keys.first { $0.hasPrefix("GET /teams/") && $0.hasSuffix("/favorites") })
        let path = favorites.dropFirst(4).dropLast("/favorites".count)
        let pinned: [String: Any] = ["status": 200, "body": ["revision": 1, "entries": [
            ["label": "Bling Pedidos", "href": "\(path)/agent/chat-bling"], ["label": "Estoque", "href": "\(path)/agent/chat-estoque"]]]]
        all[favorites] = pinned
        all["PUT" + favorites.dropFirst(3)] = pinned
        return try JSONSerialization.data(withJSONObject: all)
    }

    private func item(_ id: String) -> XCUIElement { app.buttons["home.dock.\(id)"] }

    private func shot(_ name: String) {
        RunLoop.current.run(until: Date().addingTimeInterval(1.5))
        try? XCUIScreen.main.screenshot().pngRepresentation.write(to: folder.appending(path: "\(name).png"))
    }
}
