import XCTest

/// Berga's notices in the Control Tower (MEP-322): the list, an answer that becomes a rule, undoing it, what waits for the
/// daily summary, and a server without the route. Offline, in Brazilian Portuguese, with fictional notices.
final class BergaNoticesUITests: XCTestCase {
    private let route = "/teams/64b5f1c2e4b0a1d2c3e4f5a6/berga/"
    private var app: XCUIApplication!
    private var live: URL!
    private var sent: URL!
    private var responses: [String: Any] = [:]

    override func setUpWithError() throws {
        continueAfterFailure = false
        let folder = FileManager.default.temporaryDirectory
        live = folder.appending(path: "berga-notices-\(UUID().uuidString).json")
        sent = folder.appending(path: "berga-notices-sent-\(UUID().uuidString).jsonl")
        let fixture = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures/berga-responses.json")
        responses = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: fixture)) as? [String: Any])
        responses["GET \(route)tower"] = ["status": 200, "body": ["items": [Any]()]]
    }

    override func tearDown() {
        try? FileManager.default.removeItem(at: live)
        try? FileManager.default.removeItem(at: sent)
    }

    func testNoticesLight() throws { try notices("Light") }
    func testNoticesDark() throws { try notices("Dark") }

    func testAServerWithoutTheRouteShowsNoSection() throws {
        responses["GET \(route)brief"] = ["status": 404, "body": ["error": ["code": "not_found", "message": "raw"]]]
        try openTower("Light")
        XCTAssertTrue(app.staticTexts["Tudo sob controle"].waitForExistence(timeout: 10), app.debugDescription)
        XCTAssertFalse(app.staticTexts["Não foi possível carregar seus avisos."].exists)
        XCTAssertFalse(app.staticTexts["O que o Berga aprendeu"].exists)
        shot("no-route", "Light")
    }

    func testKeepsTheSummaryDailyLight() throws { try keepDaily("Light") }
    func testKeepsTheSummaryDailyDark() throws { try keepDaily("Dark") }

    private func keepDaily(_ style: String) throws {
        responses["GET \(route)brief"] = summary(daily: false)
        try openTower(style)
        let keep = app.buttons["berga.keepDaily"]
        XCTAssertTrue(keep.waitForExistence(timeout: 15), "The summary does not offer Keep daily: \(app.debugDescription)")
        shot("slowing", style)
        responses["PUT \(route)brief"] = summary(daily: true)
        responses["GET \(route)brief"] = summary(daily: true)
        try write()
        reach(keep, "Keep daily is out of reach")
        keep.tap()
        let daily = app.switches["berga.dailySwitch"]
        XCTAssertTrue(daily.waitForExistence(timeout: 10), "The switch that undoes it is missing: \(app.debugDescription)")
        XCTAssertEqual(daily.value as? String, "1")
        XCTAssertFalse(keep.exists, "The offer stays after the choice")
        shot("daily", style)
        try daily.assertSwitchIsGreen(dark: style == "Dark")
        let writes = try String(contentsOf: sent, encoding: .utf8)
        XCTAssertTrue(writes.contains("keepDaily"), "The choice did not reach the server")
    }

    private func summary(daily: Bool) -> [String: Any] {
        var digest: [String: Any] = ["id": "digest.2026-12-20", "title": "Resumo dos Trabalhos",
                                     "detail": daily ? "Prontos: 1" : "Prontos: 1 · Se você não abrir este resumo, o próximo chega em 2 dias.",
                                     "at": "2026-12-20T12:00:00.000Z"]
        if !daily { digest["keepDaily"] = true }
        return ["status": 200, "body": ["items": [digest], "learned": [Any](), "preferences": ["digest": true, "keepDaily": daily],
                                        "cadence": ["everyDays": 1, "ignored": daily ? 0 : 1]] as [String: Any]]
    }

    private func notices(_ style: String) throws {
        responses["GET \(route)brief"] = brief(answered: false)
        try openTower(style)
        XCTAssertTrue(app.staticTexts["Contrato vence hoje"].waitForExistence(timeout: 15), "The notices are missing: \(app.debugDescription)")
        XCTAssertTrue(app.staticTexts["Boletim da semana"].exists)
        XCTAssertLessThan(app.staticTexts["Contrato vence hoje"].frame.minY, app.staticTexts["Boletim da semana"].frame.minY, "The urgent one is not first")
        shot("list", style)

        // The second equal answer makes a rule.
        responses["PUT \(route)brief"] = brief(answered: true)
        responses["GET \(route)brief"] = brief(answered: true)
        try write()
        let never = app.buttons.matching(identifier: "berga.answer.never").firstMatch
        reach(never, "The notice takes no answer")
        never.tap()
        let learned = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@", "O Berga aprendeu com as suas respostas")).firstMatch
        XCTAssertTrue(learned.waitForExistence(timeout: 10), "The new rule is not said: \(app.debugDescription)")
        XCTAssertFalse(app.staticTexts["Boletim da semana"].exists, "The answered notice stays")
        shot("rule", style)
        let writes = try String(contentsOf: sent, encoding: .utf8)
        XCTAssertTrue(writes.contains("\"never\"") && writes.contains("n-boletim"), "The answer did not reach the server")

        let kept = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", "Guardados para o resumo diário")).firstMatch
        reach(kept, "The kept notices are missing")
        kept.tap()
        XCTAssertTrue(app.staticTexts["Nota fiscal recebida"].waitForExistence(timeout: 5), "The kept notices do not open")
        shot("kept", style)

        let rules = app.staticTexts["O que o Berga aprendeu"].firstMatch
        reach(rules, "What Berga learned is missing")
        app.swipeUp(velocity: .slow)
        shot("learned", style)
        responses["PUT \(route)brief"] = brief(answered: true, undone: true)
        responses["GET \(route)brief"] = brief(answered: true, undone: true)
        try write()
        let undo = app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "Desfazer: ")).firstMatch
        reach(undo, "The rule has no Undo")
        undo.tap()
        XCTAssertTrue(app.staticTexts["Nada aprendido ainda."].waitForExistence(timeout: 10), "The rule stays after Undo")
        shot("undone", style)
    }

    private func brief(answered: Bool, undone: Bool = false) -> [String: Any] {
        let answers = ["earlier", "later", "never"]
        let urgent: [String: Any] = ["id": "n-contrato", "title": "Contrato vence hoje", "detail": "Falta a sua decisão sobre a renovação.",
                                     "at": "2026-12-20T12:00:00.000Z", "urgent": true, "sessionId": "berga-chat"]
        let mail: [String: Any] = ["id": "n-boletim", "title": "Boletim da semana", "detail": "Resumo de novidades do fornecedor.",
                                   "at": "2026-12-20T12:10:00.000Z", "answers": answers]
        var body: [String: Any] = [
            "items": answered ? [urgent] : [urgent, mail],
            "later": [["id": "n-nota", "title": "Nota fiscal recebida", "detail": "", "at": "2026-12-20T11:00:00.000Z", "answers": answers] as [String: Any]],
            "learned": answered && !undone ? [["id": "mail:1:boletim", "kind": "mail", "name": "Boletim da semana", "answer": "never", "silenced": 1] as [String: Any]] : [[String: Any]](),
        ]
        if answered && !undone { body["ruleCreated"] = "mail:1:boletim" }
        return ["status": 200, "body": body]
    }

    private func openTower(_ style: String) throws {
        try write()
        app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(pt-BR)", "-AppleLocale", "pt_BR", "-preview-home", "-preview-no-push",
                               "-AppleInterfaceStyle", style, "-page", "chats"]
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": live.path, "NUPHOS_PREVIEW_REQUESTS": sent.path]
        app.launch()
        let shortcuts = app.buttons["home.shortcuts.button"]
        XCTAssertTrue(shortcuts.waitForExistence(timeout: 20))
        shortcuts.tap()
        let tower = app.buttons["home.shortcut.tower"]
        XCTAssertTrue(tower.waitForExistence(timeout: 10))
        tower.tap()
    }

    private func reach(_ element: XCUIElement, _ message: String) {
        _ = element.waitForExistence(timeout: 5)
        // Clear of the home indicator, which takes the taps at the bottom edge.
        for _ in 0..<8 where !(element.exists && element.isHittable && element.frame.maxY < 760) { app.swipeUp(velocity: .slow) }
        XCTAssertTrue(element.exists && element.isHittable, "\(message): \(app.debugDescription)")
    }

    private func write() throws { try JSONSerialization.data(withJSONObject: responses).write(to: live, options: .atomic) }

    private func shot(_ name: String, _ style: String) {
        sleep(1)
        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.name = "berga-notices-\(name)-pt-BR-\(style == "Dark" ? "escuro" : "claro")"
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
