import XCTest

/// Areas → Automations in Brazilian Portuguese, light and dark, on the offline fixture with made-up places
/// (`-places-preview`): the list, one automation, a new one by place and the permission it needs (MEP-1912).
/// Nothing reaches a server. Skipped unless `NUPHOS_SHOTS` names the folder that receives the screenshots.
final class MexericaAutomacoesCapturasUITests: XCTestCase {
    private var folder: URL!
    private var style = "claro"
    private let sent = URL.temporaryDirectory.appending(path: "automacoes-\(UUID()).jsonl")

    override func setUpWithError() throws {
        continueAfterFailure = false
        guard let shots = ProcessInfo.processInfo.environment["NUPHOS_SHOTS"] else {
            throw XCTSkip("Set NUPHOS_SHOTS to the folder that receives the screenshots")
        }
        folder = URL(filePath: shots)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        style = ProcessInfo.processInfo.environment["NUPHOS_SHOTS_STYLE"] ?? "claro"
    }

    func testTheListAndOneAutomation() throws {
        let app = try open(places: true)
        let arriving = app.buttons["automation.place-in"].firstMatch
        XCTAssertTrue(arriving.waitForExistence(timeout: 20), "The automation by place is not listed")
        XCTAssertTrue(arriving.label.contains("Quando eu chegar") && arriving.label.contains("Office"), arriving.label)
        let leaving = app.buttons["automation.place-out"].firstMatch
        XCTAssertTrue(leaving.label.contains("Escolha o lugar neste iPhone"), "Made on another iPhone, it asks for the place: \(leaving.label)")
        XCTAssertTrue(app.buttons["places.allow"].exists, "Without the permission the list says what is missing")
        shot("automacoes-lista")

        arriving.tap()
        let task = app.staticTexts["automation.task"].firstMatch
        XCTAssertTrue(task.waitForExistence(timeout: 10), "The automation did not open")
        shot("automacoes-detalhe")

        // Just above the home indicator, where the answer under the button starts out of sight.
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.6))
            .press(forDuration: 0.1, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.52)))
        let run = app.buttons["automation.run"].firstMatch
        reach(run, in: app)
        run.tap()
        let question = app.alerts.firstMatch
        XCTAssertTrue(question.waitForExistence(timeout: 5), "Run now does not ask first")
        XCTAssertFalse(question.staticTexts.allElementsBoundByIndex.contains { $0.label.contains("próximo horário") }, "One by place has no next time")
        question.buttons["Rodar agora"].tap()
        let answer = app.staticTexts["automation.run.result"].firstMatch
        XCTAssertTrue(answer.waitForExistence(timeout: 20) && answer.wait(for: \.isHittable, toEqual: true, timeout: 5), "What came of Run now is out of sight")
        shot("automacoes-rodar-agora")

        app.swipeUp()
        XCTAssertTrue(app.staticTexts["Não rodou: sem internet"].firstMatch.waitForExistence(timeout: 5), "An arrival without internet is not told")
        shot("automacoes-detalhe-vezes")
    }

    func testANewOneByPlaceTellsTheServerNoPlace() throws {
        let app = try open(places: true)
        newAutomation(app)
        let save = app.buttons["automation.save"].firstMatch
        XCTAssertFalse(save.isEnabled, "An empty form can be saved")
        app.buttons["automation.start.arrive"].firstMatch.tap()
        let office = app.buttons["automation.place.office"].firstMatch
        XCTAssertTrue(office.waitForExistence(timeout: 5), "The saved places are not offered")
        office.tap()
        let bot = app.buttons["automation.bot"].firstMatch
        reach(bot, in: app)
        bot.tap()
        app.buttons["Financeiro"].firstMatch.tap()
        let task = app.textFields["automation.task"].firstMatch
        reach(task, in: app)
        task.tap()
        task.typeText("Me passe os recados que chegaram")
        XCTAssertTrue(save.wait(for: \.isEnabled, toEqual: true, timeout: 5), "A whole form cannot be saved")
        shot("automacoes-nova")
        save.tap()

        XCTAssertTrue(app.buttons["places.allow"].firstMatch.waitForExistence(timeout: 10), "The permission is not explained after saving")
        shot("automacoes-permissao")
        let body = try XCTUnwrap(try String(contentsOf: sent, encoding: .utf8).split(separator: "\n").first { $0.contains("POST /agent/triggers\"") || $0.contains("POST \\/agent\\/triggers\"") })
        XCTAssertTrue(body.contains("\"event\":\"arrive\""), String(body))
        for secret in ["Office", "latitude", "-23.56"] { XCTAssertFalse(body.contains(secret), "The server was told of the place: \(body)") }
        app.buttons["automation.permission.later"].firstMatch.tap()
        XCTAssertTrue(app.buttons["automations.new"].waitForExistence(timeout: 5), "Not now does not go back to the list")
    }

    func testAnOlderServerOffersNoPlace() throws {
        let app = try open(places: false)
        newAutomation(app)
        XCTAssertTrue(app.buttons["automation.start.time"].firstMatch.exists)
        XCTAssertFalse(app.buttons["automation.start.arrive"].exists, "An older server cannot start one by place")
        app.buttons["automation.start.time"].firstMatch.tap()
        shot("automacoes-nova-horario")
    }

    func testTheFirstOneIsOffered() throws {
        let app = try open(places: true, none: true)
        let empty = app.descendants(matching: .any)["page.empty"].firstMatch
        XCTAssertTrue(empty.waitForExistence(timeout: 20), "An empty list does not say what to do")
        shot("automacoes-vazia")
    }

    private func newAutomation(_ app: XCUIApplication) {
        let new = app.buttons["automations.new"].firstMatch
        XCTAssertTrue(new.waitForExistence(timeout: 20), "Automations did not open")
        new.tap()
        XCTAssertTrue(app.buttons["automation.save"].waitForExistence(timeout: 10), "The form did not open")
    }

    private func reach(_ element: XCUIElement, in app: XCUIApplication) {
        for _ in 0..<4 {
            if element.exists && element.isHittable { return }
            app.swipeUp(velocity: .slow)
        }
        XCTAssertTrue(element.exists && element.isHittable, "\(element) is out of reach")
    }

    private func open(places: Bool, none: Bool = false) throws -> XCUIApplication {
        let fixture = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures/mexerica-home-responses.json")
        var responses = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: fixture)) as? [String: Any])
        let team = "64b5f1c2e4b0a1d2c3e4f5a6"
        var offered: [String: Any] = ["botSections": 1, "automationCalendar": 1]
        if places { offered["placeAutomations"] = 1 }
        responses["GET /teams/\(team)/mexerica-home/capabilities"] = ["status": 200, "body": offered]
        responses["GET /agent/triggers"] = ["status": 200, "body": none ? [] : places ? byPlace + others : others]
        responses["POST /agent/triggers"] = ["status": 201, "body": ["id": "place-new"]]
        let live = URL.temporaryDirectory.appending(path: "automacoes-\(UUID()).json")
        try JSONSerialization.data(withJSONObject: responses).write(to: live)
        addTeardownBlock { [sent] in
            try? FileManager.default.removeItem(at: live)
            try? FileManager.default.removeItem(at: sent)
        }
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(pt-BR)", "-AppleLocale", "pt_BR", "-previewUserName", "Ana Souza", "-preview-home",
                               "-preview-saved-account", "-preview-no-push", "-no-animations", "-page", "chats", "-places-preview",
                               "-AppleInterfaceStyle", style == "escuro" ? "Dark" : "Light"]
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": live.path, "NUPHOS_PREVIEW_REQUESTS": sent.path]
        app.launch()
        XCTAssertTrue(app.accountEntry.waitForExistence(timeout: 25), "No way to Areas")
        app.accountEntry.tap()
        let row = app.buttons["areas.automations"].firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 10), "Automations is not in Areas")
        row.tap()
        return app
    }

    private func automation(_ id: String, _ name: String, _ type: String, bot: String, task: String, _ more: [String: Any]) -> [String: Any] {
        ["id": id, "name": name, "enabled": true, "triggerType": type, "targetSessionId": bot, "messageTemplate": task,
         "canManage": true, "canDelete": true, "canRunNow": true].merging(more) { _, new in new }
    }

    private var byPlace: [[String: Any]] {
        [automation("place-in", "Recados ao chegar", "place", bot: "financeiro", task: "Me passe os recados que chegaram desde ontem.",
                    ["place": ["event": "arrive"]]),
         automation("place-out", "Fechar o dia", "place", bot: "bling", task: "Resuma os pedidos que ficaram para amanhã.",
                    ["place": ["event": "leave"]])]
    }

    private var others: [[String: Any]] {
        let next = ISO8601DateFormatter().string(from: .now.addingTimeInterval(15 * 3600))
        return [automation("digest", "Resumo do dia", "cron", bot: "titatinos", task: "Resuma o que ficou para hoje.",
                           ["cronExpression": "0 8 * * *", "timeZone": "America/Sao_Paulo", "nextRunAt": next]),
                automation("mail", "Triar e-mails", "composio", bot: "suporte", task: "Separe o que é urgente.",
                           ["composio": ["event": "gmail.new_message"], "enabled": false])]
    }

    private func shot(_ name: String) {
        RunLoop.current.run(until: Date().addingTimeInterval(1.5))
        try? XCUIScreen.main.screenshot().pngRepresentation.write(to: folder.appending(path: "\(name)-\(style).png"))
    }
}
