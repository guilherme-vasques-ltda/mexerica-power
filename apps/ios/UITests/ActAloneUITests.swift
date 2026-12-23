import XCTest

/// What a Bot did without asking (MEP-1707), in Brazilian Portuguese on the offline home fixture: the
/// chat line and its undo, the choices in Account and the list of changes. Nothing here reaches a
/// server. `NUPHOS_SHOTS` names a folder that also receives the screenshots. `NUPHOS_SHOTS_STYLE` is
/// "claro" or "escuro", to match the Simulator's own appearance (`simctl ui appearance`): changing it
/// from here does not reach the app, so each screenshot is named for what it shows.
final class ActAloneUITests: XCTestCase {
    private let team = "/teams/64b5f1c2e4b0a1d2c3e4f5a6/berga/"
    private let contact = "0b7c1b9e-6f0a-4c1e-9d55-0f6f2f9f1a11"
    private let rename = "0b7c1b9e-6f0a-4c1e-9d55-0f6f2f9f1a12"
    private let note = "0b7c1b9e-6f0a-4c1e-9d55-0f6f2f9f1a13"
    private let style = ProcessInfo.processInfo.environment["NUPHOS_SHOTS_STYLE"] ?? "claro"
    private var app: XCUIApplication!
    private var live: URL!
    private var sent: URL!

    override func setUpWithError() throws {
        continueAfterFailure = false
        live = FileManager.default.temporaryDirectory.appending(path: "act-alone-\(UUID().uuidString).json")
        sent = FileManager.default.temporaryDirectory.appending(path: "act-alone-sent-\(UUID().uuidString).jsonl")
    }

    override func tearDown() {
        try? FileManager.default.removeItem(at: live)
        try? FileManager.default.removeItem(at: sent)
    }

    func testAnOlderServerShowsNoneOfIt() throws {
        try launch(announces: false, ["-page", "chats", "-preview-saved-account"])
        openAccount()
        let approval = app.staticTexts["Aprovação das ações"]
        for _ in 0..<16 where !approval.exists { app.swipeUp(velocity: .slow) }
        XCTAssertTrue(approval.exists)
        app.swipeUp(velocity: .slow)
        XCTAssertFalse(app.switches["alone-on"].exists, "An older server cannot undo, yet the choices are offered")
    }

    func testTheChatLineUndoes() throws {
        try launch(["-open-links", "https://web.mexerica.app/teams/64b5f1c2e4b0a1d2c3e4f5a6/agent/t3"])
        XCTAssertTrue(text("Contato atualizado: Ana Souza · Contato: (11) 90000-0001 → (11) 90000-0002").waitForExistence(timeout: 25))
        XCTAssertTrue(text("Conversa renomeada: Nova conversa → Viagem para Salvador").exists)
        let undo = app.buttons.matching(identifier: "acted-undo")
        XCTAssertTrue(undo.element(boundBy: 1).waitForExistence(timeout: 10))
        XCTAssertEqual(undo.count, 2)
        XCTAssertGreaterThanOrEqual(undo.firstMatch.frame.height, 44)
        lineStaysApart(above: undo.firstMatch)
        shot("iphone-1-conversa")
        undo.firstMatch.tap()
        let ask = app.buttons["acted-ask-first"]
        XCTAssertTrue(ask.waitForExistence(timeout: 10), "Nothing says it was undone")
        XCTAssertTrue(app.staticTexts["Desfeito"].exists)
        lineStaysApart(above: ask)
        shot("iphone-2-desfeito")
        ask.tap()
        XCTAssertTrue(app.staticTexts["A partir de agora, você será perguntado antes"].waitForExistence(timeout: 10))
        XCTAssertEqual(requests(), ["POST \(team)actions/\(contact)/undo", "PUT \(team)alone"])
    }

    func testAccountHasTheChoicesAndTheChanges() throws {
        try launch(["-page", "chats", "-preview-saved-account"])
        openAccount()
        let changes = app.descendants(matching: .any)["alone-changes"].firstMatch
        for _ in 0..<16 where !(changes.exists && changes.isHittable) { app.swipeUp(velocity: .slow) }
        XCTAssertEqual(app.switches["alone-on"].value as? String, "1")
        XCTAssertEqual(app.switches["alone-ask-person"].value as? String, "1")
        XCTAssertEqual(app.switches["alone-ask-note"].value as? String, "0")
        shot("iphone-3-ajustes")
        changes.tap()
        XCTAssertTrue(app.staticTexts["Lista de compras"].waitForExistence(timeout: 10))
        XCTAssertEqual(app.buttons.matching(identifier: "acted-undo").count, 1)
        shot("iphone-4-mudancas")
        app.buttons["acted-undo"].tap()
        XCTAssertTrue(app.buttons["acted-ask-first"].waitForExistence(timeout: 10))
        XCTAssertEqual(requests(), ["POST \(team)actions/\(note)/undo"])
    }

    /// The first line's button ends before the second line starts: the row keeps its room for it.
    private func lineStaysApart(above button: XCUIElement) {
        RunLoop.current.run(until: Date().addingTimeInterval(1))
        let next = text("Conversa renomeada: Nova conversa → Viagem para Salvador")
        XCTAssertLessThanOrEqual(button.frame.maxY, next.frame.minY, "The first line's button covers the second line")
    }

    private func openAccount() {
        let account = app.buttons.matching(NSPredicate(format: "label IN %@", ["Account", "Conta"])).firstMatch
        XCTAssertTrue(account.waitForExistence(timeout: 25), "Account is not in the home bar")
        account.tap()
        let settings = app.buttons.matching(NSPredicate(format: "label IN %@", ["Settings", "Ajustes"])).firstMatch
        if settings.waitForExistence(timeout: 3) { settings.tap() }
        XCTAssertTrue(app.buttons.matching(NSPredicate(format: "label IN %@", ["Close account", "Fechar conta"])).firstMatch.waitForExistence(timeout: 15))
    }

    private func launch(announces: Bool = true, _ arguments: [String]) throws {
        let fixture = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures/mexerica-home-responses.json")
        var responses = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: fixture)) as? [String: Any])
        func answer(_ key: String, _ body: [String: Any]) { responses[key] = ["status": 200, "body": body] }
        func change(_ field: String, _ from: String, _ to: String) -> [String: String] { ["field": field, "from": from, "to": to] }
        let phone = change("contact", "(11) 90000-0001", "(11) 90000-0002")
        let title = change("name", "Nova conversa", "Viagem para Salvador")
        answer("GET \(team)capabilities", announces ? ["berga": 1, "history": 1, "actAlone": 1] : ["berga": 1])
        answer("GET \(team)alone", ["off": false, "ask": ["person"]])
        answer("PUT \(team)alone", ["off": false, "ask": ["person"]])
        for id in [contact, rename, note] {
            responses["GET \(team)actions/\(id)"] = ["status": 200, "body": ["state": "done"], "delayMs": 1_500]
            answer("POST \(team)actions/\(id)/undo", ["state": "undone"])
        }
        let now = Date().formatted(.iso8601)
        answer("GET \(team)history", ["entries": [
            ["id": "change:1", "at": now, "kind": "change", "outcome": "done", "title": "Lista de compras", "subject": "note", "botId": "berga",
             "changes": [change("body", "Café", "Café e leite")], "undoId": note],
            ["id": "change:2", "at": now, "kind": "change", "outcome": "done", "title": "Ana Souza", "subject": "person", "botId": "b1", "botName": "Vendas",
             "changes": [phone]],
        ], "nextCursor": "next", "unavailable": [String]()])
        var chat = try XCTUnwrap(responses["GET /agent/conversations/t3"] as? [String: Any])
        var body = try XCTUnwrap(chat["body"] as? [String: Any])
        var messages = try XCTUnwrap(body["messages"] as? [[String: Any]])
        func call(_ id: String, _ tool: String, _ output: [String: Any]) -> [String: Any] {
            ["type": "dynamic-tool", "toolName": tool, "toolCallId": id, "state": "output-available", "input": [String: Any](), "output": output]
        }
        messages[3]["parts"] = [
            call("c1", "mcp__nuphos-tools__personal_person_update",
                 ["updated": ["title": "Ana Souza", "changes": [phone], "acted": ["id": contact, "teamId": "64b5f1c2e4b0a1d2c3e4f5a6"]]]),
            call("c2", "mcp__nuphos-tools__rename_conversation",
                 ["ok": true, "acted": ["id": rename, "teamId": "64b5f1c2e4b0a1d2c3e4f5a6", "kind": "rename", "title": "Viagem para Salvador", "changes": [title]]]),
            ["type": "text", "text": "Pronto: troquei o telefone da Ana e o nome da conversa."],
        ]
        body["messages"] = messages
        chat["body"] = body
        responses["GET /agent/conversations/t3"] = chat
        try JSONSerialization.data(withJSONObject: responses).write(to: live, options: .atomic)
        app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(pt-BR)", "-AppleLocale", "pt_BR", "-previewUserName", "Ana Souza",
                               "-preview-home", "-preview-no-push", "-no-animations",
                               "-AppleInterfaceStyle", style == "escuro" ? "Dark" : "Light"] + arguments
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": live.path, "NUPHOS_PREVIEW_REQUESTS": sent.path]
        app.launch()
    }

    /// The changes asked of the server, in order.
    private func requests() -> [String] {
        ((try? String(contentsOf: sent, encoding: .utf8)) ?? "").split(separator: "\n").compactMap {
            (try? JSONSerialization.jsonObject(with: Data($0.utf8)) as? [String: Any])?["request"] as? String
        }.filter { $0.contains("/berga/") }
    }

    private func text(_ label: String) -> XCUIElement { app.staticTexts[label].firstMatch }

    private func shot(_ name: String) {
        RunLoop.current.run(until: Date().addingTimeInterval(1))
        let screenshot = XCUIScreen.main.screenshot()
        let attachment = XCTAttachment(screenshot: screenshot)
        let named = "\(name)-\(isDark(screenshot.image) ? "escuro" : "claro")"
        attachment.name = named
        attachment.lifetime = .keepAlways
        add(attachment)
        guard let folder = ProcessInfo.processInfo.environment["NUPHOS_SHOTS"].map({ URL(filePath: $0) }) else { return }
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try? screenshot.pngRepresentation.write(to: folder.appending(path: "\(named).png"))
    }

    private func isDark(_ image: UIImage) -> Bool {
        var pixel = [UInt8](repeating: 0, count: 4)
        let context = CGContext(data: &pixel, width: 1, height: 1, bitsPerComponent: 8, bytesPerRow: 4,
                                space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)
        context?.interpolationQuality = .medium
        if let image = image.cgImage { context?.draw(image, in: CGRect(x: 0, y: 0, width: 1, height: 1)) }
        return pixel[0] < 128
    }
}
